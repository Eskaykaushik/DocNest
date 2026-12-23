# Serving LLM Applications in Production

Getting an app powered by a **Large Language Model (LLM)** to work in a notebook is one thing; keeping it fast, cheap, and reliable for real users is another. This tutorial covers the production engineering layers that do not show up on your laptop: latency budgets, streaming, rate limits, caching, retries, logging, and graceful fallbacks.

```callout
**In one sentence:** wrap your LLM calls with streaming (SSE), an exact prompt cache, a token-bucket rate limiter, structured request logs, and clean fallbacks so traffic spikes stay fast and affordable.
```

## Start here: how an LLM web request differs from a database query

When a browser sends an **HTTP (Hypertext Transfer Protocol)** request to a normal web server—asking for a JSON (JavaScript Object Notation) record from a database—the server responds in ~10–50 milliseconds. An LLM **API (Application Programming Interface)** works differently: it reads your input (**prefill**) and generates output one **token** (a small word piece, roughly 3/4 of an English word) at a time.

Because generating 300 tokens can take several seconds, a production serving layer puts fast local checks in front of the model and streams words out as soon as they are ready:

```mermaid
graph LR
    U[/"User<br/>request"/] --> C{"Exact<br/>cache hit?"}
    C -->|yes| R[/"Instant<br/>reply"/]
    C -->|no| L("Token bucket<br/>rate limiter")
    L -->|over cap| E[/"HTTP 429<br/>Too Many Requests"/]
    L -->|allowed| M(("LLM API<br/>prefill + stream"))
    M --> S[/"SSE stream<br/>+ usage log"/]
```

Everything below applies whether you run FastAPI, Flask, or a managed backend on a single server.

## The latency reality check

An LLM call is *slow* compared to any normal database query—**time to first token (TTFT)**, meaning how long a user waits before the very first word appears, is often 300ms–1s, and complete answers take seconds. Two architectural habits follow immediately:

- **Never block a request on work you can defer.** Run analytics, summarization, or enrichment *after* the user gets their answer, not before.
- **Stream every response that can stream.** Waiting for a complete answer before showing anything turns a 4-second wait into what looks like a frozen screen.

Measure both **p50** (the median latency—half of requests are faster) and **p95** (the 95th percentile—the slowest 5% of requests) in your real deployment environment. Design your user experience around **p95**, because those slow tail requests are what users remember.

## Streaming: to the user and to yourself

**Streaming** sends tokens as they are generated over **SSE (Server-Sent Events**—a standard HTTP mechanism using `text/event-stream` to push live text frames from server to browser) instead of holding the browser on a blank spinner for 5 seconds.

```mermaid
sequenceDiagram
    participant U as Browser (fetch/SSE)
    participant S as API Server (FastAPI)
    participant L as LLM Provider
    U->>S: POST /chat
    S->>L: messages + stream=True
    Note over L: Prefill ~350ms (TTFT)
    L-->>S: chunk 1 ("The")
    S-->>U: data: {"delta":"The"}\n\n
    L-->>S: chunk 2 (" fix")
    S-->>U: data: {"delta":" fix"}\n\n
    L-->>S: finish_reason="stop" + usage
    S-->>U: data: [DONE]\n\n
```

Two directions solve different problems:

- **Stream to the user** via **SSE** (flushing `data: ...\n\n` frames) so perceived wait time drops from total generation time down to **TTFT (~300ms–1s)**.
- **Stream to yourself** means handling **deltas** (tiny incremental text pieces) cleanly on the server: flush readable prose right away while buffering partial JSON tool-call fragments until `finish_reason` arrives, and check for client disconnects (`await request.is_disconnected()`) so closed browser tabs stop burning paid tokens.

```python tabs
# Backend: FastAPI + OpenAI SSE StreamingResponse
from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse
from openai import AsyncOpenAI
import json

app = FastAPI()
client = AsyncOpenAI()

@app.post("/chat")
async def chat(prompt: str, request: Request):
    async def event_stream():
        stream = await client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[{"role": "user", "content": prompt}],
            stream=True,
            stream_options={"include_usage": True},
        )
        try:
            async for chunk in stream:
                if await request.is_disconnected():
                    break
                delta = chunk.choices[0].delta.content if chunk.choices else None
                if delta:
                    yield f"data: {json.dumps({'delta': delta})}\n\n"
            else:
                yield "data: [DONE]\n\n"
        finally:
            await stream.aclose()  # release connection & stop paying on disconnect

    return StreamingResponse(event_stream(), media_type="text/event-stream")
```

```javascript tabs
// Frontend: consume POST SSE stream via fetch ReadableStream (EventSource only supports GET)
const res = await fetch("/chat?prompt=Explain+KV+cache", { method: "POST" });
const reader = res.body.getReader();
const decoder = new TextDecoder();
let buffer = "";

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  for (const frame of buffer.split("\n\n").slice(0, -1)) {
    const line = frame.replace(/^data:\s*/, "");
    if (line !== "[DONE]") {
      outputEl.textContent += JSON.parse(line).delta;
    }
  }
  buffer = buffer.split("\n\n").pop() || "";
}
```

The classic mistake: buffering chunks inside an `await llm.stream()` list on the backend and returning JSON—or forgetting `stream_options={"include_usage": True}` and wondering why token cost logs are `None`. For the GPU-level mechanics of why TTFT behaves differently from token-per-second throughput, see [LLM Inference Internals](../tutorials/llm-inference-internals.md).

## Rate limits: the resource you'll actually hit

Two independent limits will bite you: **your provider's limits** (requests per minute, tokens per minute) and **your own budget** (what one user should be allowed to trigger, since every call costs money).

A simple way to enforce limits locally is a **token bucket** limiter. Picture a bucket that holds up to `capacity` tokens and refills at a steady rate; each incoming request takes one token, and if the bucket is empty, the request is rejected immediately:

```python
import time

class TokenBucket:
    """Simple rate limiter: allows `capacity` calls per `refill` seconds."""
    def __init__(self, capacity: int, refill_per_second: float):
        self.capacity = capacity
        self.rate = refill_per_second
        self.tokens = capacity
        self.updated = time.monotonic()

    def allow(self) -> bool:
        now = time.monotonic()
        self.tokens = min(self.capacity, self.tokens + (now - self.updated) * self.rate)
        self.updated = now
        if self.tokens >= 1:
            self.tokens -= 1
            return True
        return False
```

In your route, if `not limiter.allow()`, return **HTTP `429` (`Too Many Requests`)** *before* making the paid API call. Throttling inside your own server is far cheaper than getting blocked by your provider at 2 AM.

When the provider does throttle or fail transiently, retry with **exponential backoff and jitter**—waiting progressively longer (`1s`, `2s`, `4s`...) plus a small random offset (**jitter**) so many clients do not retry at the exact same instant. Only retry **transient errors** (`429` rate limits and **`5xx`** provider server errors like `502`/`503`), never **`4xx` client errors** (such as `401` invalid API key or `400` malformed JSON) that will fail identically every time.

## Caching: the biggest win per line of code

LLM outputs for identical inputs are expensive and largely deterministic (especially at `temperature=0`). A simple cache keyed on the exact prompt returns the answer for free.

```python
import hashlib

cache: dict[str, str] = {}

def cached_answer(messages: list[dict]) -> str:
    key = hashlib.sha256(repr(messages).encode()).hexdigest()
    if key in cache:
        return cache[key]
    result = llm.invoke(messages)
    cache[key] = result
    return result
```

The production upgrades, in order of effort:

1. **Shared cache** (Redis, or your database) instead of an in-process dictionary—survives restarts and shares hits across multiple servers.
2. **Semantic cache** for **RAG (Retrieval-Augmented Generation)** apps: cache on the *retrieved chunks* rather than the raw question, so slightly reworded questions using the exact same evidence hit the cache.
3. **Cache only at `temperature=0`**—caching high-randomness creative output locks in one lucky or unlucky sample forever.

| Caching choice | Best use case | Trade-off |
|---|---|---|
| **Exact prompt hash** | Repeated system checks, FAQs, identical tool prompts | Zero false hits, misses slight rewording |
| **Semantic / chunk-keyed cache** | RAG endpoints where users phrase the same question differently | Higher hit rate, risks returning stale wording if chunks shift |
| **No cache** | Creative writing (`temperature > 0`) or user-private live state | Always fresh, pays full token cost every turn |

Caching even 20% of traffic on a busy endpoint often pays for the entire deployment.

## Logging and observability: what to record on every call

You can't debug what you didn't record. For every LLM call, log at minimum:

- **The prompt** (or a hash of it) and the model name/version
- **Input/output token counts** — your cost line item
- **Latency**, split into time-to-first-token and total
- **Retry count and final status**
- **A trace ID** (a unique request tracking number linking this LLM call to the user turn that triggered it)

```python
def logged_call(messages, model):
    import time
    t0 = time.monotonic()
    try:
        resp = llm.invoke(messages, model=model)
        status = "ok"
    except Exception as exc:
        status = f"error: {exc}"
        raise
    finally:
        elapsed_ms = (time.monotonic() - t0) * 1000
        # write {model, status, elapsed_ms, prompt, response} to your log store
    return resp
```

Logging prompts containing user data has privacy implications—scrub **PII (Personally Identifiable Information** like emails, phone numbers, or account IDs) or log hashes in production. But logging *something* on every call is non-negotiable, because the alternative is debugging with guesswork.

## Graceful degradation

LLMs fail in ways regular services don't: they go slow, return empty, or produce malformed JSON. Production apps need a response plan:

- **Retry with backoff** for transient failures (limited attempts).
- **Fall back** to a simpler model or a static answer when the primary path fails.
- **Cap response time** with a timeout so a hung call doesn't hang the request forever.
- **Validate structure** (e.g., the JSON you asked for) before using the output — and request a repair from the model rather than crashing.

The goal is a system where an LLM failure degrades the experience instead of breaking it.

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| Users see a blank screen for seconds | Non-streaming response | Stream tokens to the client as they arrive |
| Random 429s from the provider | No upstream throttling / no backoff | Rate-limit in your app; retry with exponential backoff + jitter |
| Costs spiral with traffic | No caching on repeated prompts | Cache on prompt (or retrieved chunks) at temperature 0 |
| "It worked in dev, broke in prod" | No logging on calls | Log model, tokens, latency, status, trace id on every call |
| One slow user blocks everyone | Synchronous wait inside request handling | Make calls async or background them; set timeouts |
| Malformed JSON crashes the app | Unvalidated model output | Validate/repair the output before using it |

## Worked example

````worked
title: Fronting a 1,200-calls/min peak with cache + token bucket

### Problem
A docs assistant gets `20` requests/sec (`1,200/min`) at 9 a.m. peak, exceeding the provider's `900`-calls/min cap. How do a prompt cache and token-bucket rate limiter work together?

### Given
`1,200` peak calls/min; `40%` exact repeat prompts; `TokenBucket(capacity=15, refill_per_second=15)`; `$0.006` average request cost.

### Find
Provider call volume, `429` risk, and cost per `1,000` requests.

### Step: Serve the 40% cache hits BEFORE checking the limiter
Because cached responses make `0` external calls, checking the cache first drops outbound calls from `1,200/min` to `720/min` — safely under the `900/min` cap.

### Step: Let TokenBucket smooth remaining bursts cleanly
If a sudden burst exceeds `15` outbound calls/sec, returning HTTP `429` immediately protects provider quota and keeps p95 latency healthy.

```python
limiter = TokenBucket(capacity=15, refill_per_second=15)
cache: dict[str, str] = {}

def serve(messages):
    key = hashlib.sha256(repr(messages).encode()).hexdigest()
    if key in cache:
        return cache[key]
    if not limiter.allow():
        raise RuntimeError("rate_limit")
    cache[key] = llm.invoke(messages)
    return cache[key]
```

### Answer
Provider calls drop **40%** (`1,200 -> 720/min`), provider `429`s fall to zero, and cost drops from **$6.00** to **$3.60 per 1,000 requests**.

### Takeaway
Always put free local checks (validation, auth, exact prompt cache) **before** external rate limiters and paid API calls.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why should you design UX around p95 time-to-first-token (TTFT) and stream responses instead of buffering the full reply?",
      "options": ["Streaming reduces model weight size", "Buffering hides progress behind a blank screen for seconds, whereas streaming shows first tokens in ~300ms–1s", "Provider APIs forbid non-streaming responses in production", "Streaming disables `429` rate limits"],
      "answer": 1,
      "why": "Users remember tail latency (p95); streaming via SSE/WebSockets makes multi-second completions feel responsive immediately."
    },
    {
      "q": "Which failure types should you **NOT** retry automatically with exponential backoff?",
      "options": ["Transient `5xx` server errors", "`429` rate-limit errors", "Permanent `4xx` errors like invalid auth keys or malformed requests", "Temporary connection resets"],
      "answer": 2,
      "why": "Retrying `401`/`400` malformed or unauthorized calls wastes time and quota without ever succeeding."
    },
    {
      "q": "Why is keying an exact prompt cache on a `temperature=0.9` endpoint usually a mistake?",
      "options": ["High-temperature prompts cannot be hashed", "Caching locks in one random/creative sample as the permanent canonical answer", "SHA-256 fails on dicts", "Semantic caches require `temperature &gt; 0.8`"],
      "answer": 1,
      "why": "Caches work best on deterministic (`temperature=0`) or near-deterministic responses where reusing a prior answer is safe and desired."
    },
    {
      "q": "Why does the `serve()` worked example check the prompt cache **before** calling `limiter.allow()`?",
      "options": ["Cache hits do not consume provider quota or cost money", "`TokenBucket` only works after hashing", "Cache misses raise `429` automatically", "Because Python dicts must run before classes"],
      "answer": 0,
      "why": "Serving a cached reply hits zero external APIs, so rate-limiting cache hits would needlessly throttle free responses."
    }
  ]
}
```

## Glossary (for quick reference)

- **Time-to-first-token (TTFT)** — the latency before the first output token arrives; what users actually perceive.
- **Streaming** — delivering tokens as they're generated, instead of after the full response.
- **Rate limit** — a cap on requests or tokens per unit of time, either your own or your provider's.
- **Exponential backoff** — retrying with increasing delays after transient failures.
- **Semantic cache** — caching keyed on retrieved content rather than exact prompt text.
- **SSE** — Server-Sent Events, the simplest way to stream text responses over HTTP.
- **Graceful degradation** — continuing to serve (worse, but working) when the LLM backend fails.

## Wrapping up

Production LLM serving is three disciplines: **stream** so latency is tolerable, **limit and cache** so cost is bounded, and **log everything** so failures are debuggable. Start with the token-bucket limiter and a one-line prompt cache — they're small, and they prevent the two most common production incidents. A good next step: add request logging to the agent API you built earlier, then run a load test with 50 concurrent users and watch where latency and errors first appear. When you move to self-hosting or multi-service scaling, continue with [GPU Serving, Scheduling & AI Workload Scaling](../tutorials/gpu-serving-and-scaling.md), [API Gateways, Load Balancing & Streaming Protocols](../tutorials/ai-gateways-load-balancing.md), and [Resilience, Rate Limiting, Queues & Backpressure](../tutorials/resilience-queues-backpressure.md).
