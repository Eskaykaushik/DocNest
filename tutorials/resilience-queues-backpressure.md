# Resilience, Rate Limiting, Queues & Backpressure

An AI backend sits in front of fragile, expensive, slow dependencies: external model providers with strict **RPM (Requests Per Minute)** and **TPM (Tokens Per Minute)** caps, internal GPU pools with finite **VRAM (Video RAM—GPU memory)**, and external **SaaS (Software as a Service)** APIs that time out or return HTTP `503` (*Service Unavailable*).

Without queues, backpressure, rate limits, and circuit breakers, a single traffic burst or provider slowdown cascades into exhausted workers, retry storms, and blown budgets. This tutorial connects the rate-limiting basics in [Serving LLM Applications](../tutorials/serving-llm-apps.md) to asynchronous messaging and resilience engineering.

```callout
**In one sentence:** decouple slow work with queues, enforce backpressure before queues overflow, smooth traffic with token-aware rate limits, and isolate failing dependencies with jittered retries and circuit breakers.
```

## Fundamentals: why AI dependencies fail in cascades

In normal web apps, a failed database query finishes in milliseconds. In AI apps, a single slow call holds a worker open for `10–30` seconds—and if `100` callers blindly retry at once while an upstream provider is struggling, they amplify traffic `5×` and turn a 10-second hiccup into a full outage (**retry storm**).

Resilient AI backends prevent cascades with four complementary ideas:

- **Queues:** Buffers that hold background tasks safely in line so worker servers pull work only as fast as they have capacity.
- **Backpressure:** Saying "slow down" (`429` or `503`) early at the front door when queues fill up, rather than letting latency grow to infinity.
- **Rate limiting:** Enforcing explicit request and token caps per minute so one user or background job cannot starve everyone else.
- **Circuit breakers:** Automatic trip-switches that stop calling a broken dependency temporarily instead of wasting time waiting for guaranteed timeouts.

## Synchronous vs. asynchronous communication

Not every user action deserves a **synchronous** wait (where the caller blocks until the work finishes):

- **Synchronous (request–reply / SSE streaming):** Best when a human is actively watching—chat replies, inline autocomplete, or live status. Enforce strict timeouts and fail fast if capacity is gone.
- **Asynchronous (queue-backed):** Best for document ingestion, nightly enrichment, eval sweeps, and multi-minute agent runs. Return HTTP `202 Accepted` (*"received and queued"*) with a `job_id` immediately and process off the request thread.

Moving slow work off the HTTP request thread turns a `30`-second timeout hazard into a smooth, retryable pipeline.

## Message queues, Pub/Sub, and Kafka-style logs

Three messaging patterns appear repeatedly in production AI stacks, each with clear trade-offs:

| Pattern | Delivery model | Best fit in AI systems | Trade-off / when to skip |
| --- | --- | --- | --- |
| **Work queue** (`SQS` [Simple Queue Service], Redis/BullMQ, RabbitMQ) | Competing workers pull jobs; each processed **at-least-once** (duplicates possible) and deleted on **ACK** (acknowledgement) | Document chunking, batch enrichment, background agent steps | Skip if multiple independent teams need copies of the same event or historical replay |
| **Pub/Sub** (`SNS`, Redis Pub/Sub, GCP Pub/Sub) | **Publish-Subscribe** topics fan out a copy of each event to every subscriber group | Broadcasting `doc.uploaded` to both a search indexer and an audit logger | Not built for durable multi-day event replay |
| **Event log** (`Kafka`, `Redpanda`) | Append-only partitioned log tracking **consumer offsets** (read bookmarks) with full **replay** | High-volume traces, eval streams, re-running last week's events after a guardrail fix | Overkill operational weight for simple background job queues |

**Rule of thumb:** Start with a **work queue** for background AI jobs; adopt **Kafka/event logs** only when you need high-throughput event streaming plus historical replay.

## Backpressure: failing early beats drowning slowly

When producers push jobs faster than LLM workers can drain them, an **unbounded queue** hides overload until worker memory crashes (**OOM [Out of Memory]**) or queued jobs wait `45` minutes and expire uselessly.

**Backpressure** rejects or sheds excess load at the edge before internal queues collapse:

```mermaid
graph TD
    REQ[/"Incoming<br/>requests"/] --> RL("Rate limiter<br/>RPM + TPM")
    RL -->|"over quota"| R429[/"429 Retry-After"/]
    RL -->|"allowed"| AC("Admission<br/>queue cap")
    AC -->|"queue full"| SHED[/"Shed low-priority<br/>traffic"/]
    AC -->|"slot free"| W("Worker +<br/>circuit breaker")
    W -->|"success"| OK[/"Completed"/]
    W -->|"max retries"| DLQ[("Dead-letter<br/>queue")]
```

Three practical backpressure controls:

1. **Bounded queue depth:** Cap waiting jobs and return HTTP `429` or `503 Retry-After` (telling clients how long to wait) once estimated queue wait exceeds your **SLO (Service Level Objective)**—your internal latency target.
2. **Priority lanes and load shedding:** Separate live chat from background re-indexing. Under pressure, pause or shed background ingestion first so interactive users keep their latency budget.
3. **Consumer pull limits (`prefetch = 1`):** Configure workers to **prefetch** (pull ahead into local memory) only one job when idle rather than hoarding `50` queued jobs inside one worker process.

## Rate limiting, retries, and circuit breakers

AI gateways must enforce **two-dimensional rate limits**: **RPM** and **TPM**. A single `30,000`-token RAG query consumes `100×` more TPM quota than a `300`-token classifier call, so gateways reserve estimated input + max output tokens up front and reconcile actual `usage` once the stream finishes.

When downstream calls fail, combine three resilience primitives:

| Primitive | Purpose | Rule for AI workloads |
| --- | --- | --- |
| **Exponential backoff + full jitter** | Add **jitter** (random delay) to growing wait times so `1,000` clients do not retry at the exact same millisecond (**thundering herd**) | `sleep = random(0, min(cap, base * 2**attempt))`; retry `429`, `5xx`, and timeouts only—**never** `400`/`401` client errors |
| **Circuit breaker** | State machine (`Closed` = normal → `Open` = fail fast → `Half-Open` = test probe) that stops calling a dead dependency | Trip on high `5xx`/timeout rates; immediately route to a fallback model or degraded reply instead of burning latency |
| **Dead-letter queue (DLQ)** | Quarantine queue for **poison messages** (corrupt PDF, bad UTF-8, permanent refusal) after `max_attempts` | Never infinitely requeue failing jobs; alert on DLQ depth and fix/replay later |

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Provider outage freezes every app worker | Retries running without per-call timeouts or a circuit breaker | Set strict call deadlines and trip a circuit breaker to fallback/degrade |
| Traffic spikes right after a brief blip | Fixed-interval retries creating a synchronized thundering herd | Add **exponential backoff + full jitter** |
| Background PDF uploads take down interactive chat | Shared provider quota and a single unprioritized queue | Split interactive vs. batch queues with dedicated TPM budgets |
| One corrupt PDF crashes workers in an endless loop | Infinite queue redelivery with no retry cap | Cap `max_receive_count` (e.g., `3–5`) and move failures to a **DLQ** |
| Workers crash with Out of Memory during bursts | Unbounded in-memory task queue | Bound queue depth, return `429`/`503` at admission, and shed low-priority jobs |

## A checklist

- Are slow tasks (ingestion, batch enrichment, multi-minute agents) offloaded to async work queues?
- Does your rate limiter enforce **both** RPM and TPM (with per-tenant caps)?
- Are queues bounded with explicit load shedding (`429`/`503 Retry-After`) and priority lanes?
- Do retries use exponential backoff + full jitter and exclude permanent `4xx` errors (`400`/`401`/`403`)?
- Is there a circuit breaker around flaky external tools and primary LLM providers?
- Do failed async jobs land in a monitored, replayable dead-letter queue?

## Worked example

````worked
title: Stopping a retry storm and protecting interactive chat during an outage

### Problem
An AI platform runs both **interactive support chat** (`SLO < 2s TTFT`) and **background document indexing** against one provider account (`1,000 RPM` / `2M TPM`). At 10:00 AM, a large customer uploads `5,000` PDFs while the provider suffers a `45`-second partial outage (`50%` `503` errors). Within 2 minutes, interactive chat fails for every customer even after the provider recovers. Why, and how do you fix it?

### Given
Shared `1,000 RPM` cap; `50` indexing workers retrying immediately (`sleep=0`) up to `10` times; no circuit breaker; single shared queue.

### Find
Root causes of the cascade and the three architectural changes to prevent it.

### Step: Diagnose the cascade
The `5,000` PDFs flooded the shared queue. When `50%` of provider calls returned `503`, `50` workers retried immediately in tight loops (`0ms` delay × `10` retries), multiplying outbound RPM by `5×–10×`. Even after the provider recovered, the backlog of retries plus queued PDFs saturated `1,000 RPM` and starved interactive chat.

### Step: Isolate quotas and add backpressure
Split into two priority queues and reserve **70% of RPM/TPM (`700 RPM` / `1.4M TPM`)** exclusively for interactive chat, capping background indexing at `300 RPM`. Add bounded queue admission so upload bursts wait safely without touching chat tokens.

### Step: Add jittered backoff, a circuit breaker, and a DLQ
Replace immediate retries with **exponential backoff + full jitter** (max `3` attempts for background, `1` fast retry or model fallback for chat). Add a **circuit breaker** that trips to `Open` when `5xx` errors exceed `40%` over `20` calls—pausing indexing workers for `30s` and routing chat to a backup provider—plus a **DLQ** for documents failing `3` attempts.

### Answer
Quota isolation (interactive priority lane), exponential backoff with full jitter, a circuit breaker with fallback, and a DLQ stop background bursts and blips from taking down live chat.

### Takeaway
Without isolation, jitter, and circuit breakers, blind retries turn a minor hiccup into a self-inflicted denial-of-service attack.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does exponential backoff need **jitter** (randomness) when retrying failed LLM calls?",
      "options": ["Jitter compresses prompt tokens", "Without jitter, thousands of failed requests wait the exact same intervals (1s, 2s, 4s) and slam the provider simultaneously in synchronized waves", "Providers reject requests without a random header", "Jitter turns HTTP into gRPC"],
      "answer": 1,
      "why": "Adding random jitter spreads retries smoothly over time, eliminating synchronized thundering-herd spikes."
    },
    {
      "q": "Why is an **unbounded queue** dangerous when downstream GPU workers are slower than incoming traffic?",
      "options": ["Unbounded queues delete messages automatically", "Wait times and memory grow without limit until requests time out long before they ever reach a worker", "Queues disable JSON validation", "GPUs cannot read from queues"],
      "answer": 1,
      "why": "Backpressure—bounding queue depth and shedding/throttling excess traffic early—keeps latency healthy for accepted requests."
    },
    {
      "q": "What is the role of a dead-letter queue (DLQ) in a document ingestion or batch LLM pipeline?",
      "options": ["To speed up token generation", "To isolate poison messages that exhausted retries so they stop blocking healthy jobs and can be debugged or replayed later", "To store model weights", "To replace TLS"],
      "answer": 1,
      "why": "Without a DLQ, a single malformed file or permanent failure loops forever and wastes worker capacity and tokens."
    }
  ]
}
```

## Glossary

- **Work queue** — broker delivering each task to one competing worker for asynchronous background execution.
- **Pub/Sub** — publish-subscribe messaging broadcasting an event copy to multiple independent subscriber groups.
- **Event log** — durable partitioned stream (e.g., Kafka) supporting high-throughput ingestion and offset replay.
- **Backpressure** — rejecting, delaying, or shedding upstream work when downstream queues or workers saturate.
- **Jitter** — randomized delay added to exponential backoff to desynchronize client retries.
- **Circuit breaker** — state machine (`Closed/Open/Half-Open`) that fails fast during sustained downstream outages.
- **Dead-letter queue (DLQ)** — quarantine queue for tasks that fail beyond the maximum retry limit.

## Wrapping up

Resilient AI systems treat downstream slowdowns and failures as normal: keep interactive paths separate from batch queues, enforce RPM and TPM limits with bounded backpressure at the edge, add jitter to retries, trip circuit breakers during outages, and isolate poison jobs in a DLQ. Next, tie these guarantees to measurable targets and capacity math in [SLOs, Capacity Planning & Multi-Tenant Reliability](../tutorials/slos-capacity-multi-tenant.md).

## Sources

- Brooker, M., [Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/), Amazon Builders' Library — full jitter, retry budgets, and avoiding thundering herds.
- Fowler, M., [CircuitBreaker](https://martinfowler.com/bliki/CircuitBreaker.html) — `Closed / Open / Half-Open` state transitions.
- Kleppmann, M., *Designing Data-Intensive Applications*, Ch. 11 — stream processing, event logs, and backpressure.
