# Resilience, Rate Limiting, Queues & Backpressure

An AI backend sits in front of fragile, expensive, slow dependencies: external LLM providers with strict RPM/TPM caps, internal GPU pools with finite VRAM, and external SaaS tools that time out or return `503`. Without queues, backpressure, rate limits, and circuit breakers, a single traffic burst or provider slowdown cascades into exhausted workers, retry storms, and blown budgets.

This tutorial connects the token-bucket and retry basics in [Serving LLM Applications](../tutorials/serving-llm-apps.md) to asynchronous messaging and resilience engineering.

```callout
**In one sentence:** decouple slow work with queues, enforce backpressure before queues overflow, smooth traffic with token-aware rate limits, and isolate failing dependencies with jittered retries and circuit breakers.
```

## Synchronous vs. asynchronous communication

Not every user action deserves a synchronous HTTP wait:

- **Synchronous (request–reply / SSE):** User waits for chat replies, inline autocomplete, or live tool status. Bound the request with strict timeouts and fail fast if capacity is gone.
- **Asynchronous (queue-backed):** Document ingestion, nightly enrichment, eval sweeps, background memory consolidation, and multi-minute agent tasks. Return `202 Accepted` + `job_id` immediately and process off-thread.

Moving slow work off the request thread turns a `30s` HTTP timeout hazard into a smooth, retryable pipeline.

## Message queues, Pub/Sub, and Kafka-style logs

Three messaging shapes appear repeatedly in production AI stacks:

| Pattern | Delivery model | Best fit in AI systems | Example |
| --- | --- | --- | --- |
| **Work queue** (SQS, Redis/BullMQ, RabbitMQ) | Competing consumers; each message processed once (at-least-once) and deleted on `ACK` | Document chunking, batch jobs, distributed agent tasks | 10 workers pulling `embed_doc` tasks |
| **Pub/Sub** (SNS, Redis Pub/Sub, GCP Pub/Sub) | Fan-out topics; each subscriber group gets its own copy | Broadcasting events to multiple independent consumers | `doc.uploaded` → triggers both search indexer + audit logger |
| **Event log** (Kafka, Redpanda) | Append-only partitioned log with consumer offsets and **replay** | High-volume telemetry, eval trace streams, replaying pipelines after a bug fix | Re-running last 7 days of trace events through a new guardrail |

Rule of thumb: reach for a **work queue** first for background AI jobs; reach for **Kafka/event logs** when you need high-throughput streaming plus the ability to rewind and replay historical events.

## Backpressure: failing early beats drowning slowly

When producers enqueue tasks faster than LLM workers or GPU pools can drain them, an **unbounded queue** hides the overload until memory fills up or tasks sit for 45 minutes and expire uselessly.

**Backpressure** pushes load back to the caller before the system collapses:

```mermaid
graph TD
    REQ[/Incoming<br/>requests/] --> RL(Rate limiter<br/>RPM + TPM)
    RL -->|over quota| R429[/429 Retry-After/]
    RL -->|allowed| AC(Admission<br/>queue cap)
    AC -->|queue full| SHED[/Shed low-priority<br/>traffic/]
    AC -->|slot free| W(Worker +<br/>circuit breaker)
    W -->|success| OK[/Completed/]
    W -->|max retries| DLQ[(Dead-letter<br/>queue)]
```

Three concrete backpressure controls:

1. **Bounded queue depth:** Cap waiting jobs (e.g., reject new non-critical jobs with `429` or `503 Retry-After` once queue wait time exceeds your SLO).
2. **Priority lanes & load shedding:** Separate interactive chat from background re-indexing. Under load, shed or pause background ingestion first so interactive users keep their latency budget.
3. **Consumer pull limits (prefetch = 1):** Let GPU/LLM workers pull one job only when ready, rather than buffering 50 jobs inside each worker's memory.

## Rate limiting, retries, and circuit breakers

AI systems face **two-dimensional rate limits**: Requests Per Minute (**RPM**) and Tokens Per Minute (**TPM**). A single 30,000-token RAG call consumes 100× more TPM quota than a 300-token classifier call, so rate limiters for LLM gateways must reserve estimated input + max output tokens up front and reconcile actual `usage` afterward.

When downstream calls fail, pair three resilience primitives:

| Primitive | Purpose | Rule for AI workloads |
| --- | --- | --- |
| **Exponential backoff + full jitter** | Space out retries so 1,000 clients don't retry at the exact same millisecond (thundering herd) | `sleep = random(0, min(cap, base * 2**attempt))`; retry `429` / `5xx` / timeouts only, **never** `400`/`401` |
| **Circuit breaker** | Stop calling a dead provider or tool after `N` consecutive failures (`Closed → Open → Half-Open`) | Trip on high `5xx`/timeout rates; immediately route to fallback model or degraded response instead of burning latency and retry budget |
| **Dead-letter queue (DLQ)** | Quarantine messages that fail after `max_attempts` (bad UTF-8, oversized PDF, schema refusal) | Never infinitely requeue poison messages; alert on DLQ depth and support manual/scripted replay |

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Provider outage freezes every app worker | Retries without timeouts or circuit breaker | Set per-call deadlines + open circuit breaker to fallback/degrade |
| All clients fail together right after a brief blip | Fixed-interval retries creating a thundering herd | Add **exponential backoff + full jitter** |
| Background PDF uploads take down interactive chat | Shared provider quota and single unprioritized queue | Separate interactive vs. batch queues and enforce TPM budgets |
| Single corrupt document crashes workers in an endless loop | Infinite queue redelivery with no retry cap | Set `max_receive_count` (e.g., `3–5`) and route failures to a **DLQ** |
| Memory OOMs during traffic spike | Unbounded in-memory task queue | Bound queue depth, apply admission control (`429`), and shed load |

## A checklist

- Are slow tasks (ingestion, batch enrichment, multi-minute agents) offloaded to async work queues?
- Does your rate limiter enforce **both** RPM and TPM (with per-tenant caps)?
- Are queues bounded with explicit load shedding (`429`/`503 Retry-After`) and priority lanes?
- Do retries use exponential backoff + jitter and exclude permanent `4xx` errors?
- Is there a circuit breaker around flaky external tools and primary LLM providers?
- Do failed async jobs land in an inspected, replayable dead-letter queue?

## Worked example

````worked
title: Stopping a retry storm and protecting interactive chat during an outage

### Problem
An AI platform runs both **interactive support chat** (`SLO < 2s TTFT`) and **background document indexing** against one provider account (`1,000 RPM` / `2M TPM`). At 10:00 AM, a large customer uploads `5,000` PDFs while the provider suffers a `45`-second partial outage (`50%` `503` errors). Within 2 minutes, interactive chat fails for all customers even after the provider recovers. Why, and how do you fix it?

### Given
Shared `1,000 RPM` cap; `50` indexing workers retrying immediately (`sleep=0`) up to `10` times; no circuit breaker; single shared queue.

### Find
Root causes of the cascade and the three architectural changes to prevent it.

### Step: Diagnose the cascade
`5,000` PDFs flooded the shared queue. When `50%` of provider calls returned `503`, `50` workers retried immediately in tight loops (`0ms` delay × `10` retries), multiplying outbound RPM by `5×–10×`. Even after the provider recovered, the backlog of retries + queued PDFs saturated the `1,000 RPM` limit and starved interactive chat.

### Step: Isolate quotas and add backpressure
Split into two queues and reserve **70% of RPM/TPM (`700 RPM` / `1.4M TPM`)** exclusively for interactive chat, capping background indexing at `300 RPM`. Add bounded queue admission so bursts enqueue smoothly without touching chat tokens.

### Step: Add jittered backoff, a circuit breaker, and a DLQ
Replace immediate retries with **exponential backoff + full jitter** (max `3` attempts for background, `1` fast retry or model fallback for chat). Add a **circuit breaker** that opens when `5xx` error rate exceeds `40%` over `20` requests—pausing indexing workers for `30s` and routing interactive chat to a secondary provider—plus a **DLQ** for documents that fail `3` attempts.

### Answer
Quota isolation (interactive priority lane), exponential backoff with jitter, a circuit breaker with fallback, and a DLQ prevent background spikes or blips from taking down interactive chat.

### Takeaway
Without isolation, jitter, and circuit breakers, retries turn a temporary hiccup into a self-inflicted denial-of-service attack.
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
- **Pub/Sub** — publish-subscribe messaging broadcasting an event to multiple independent subscriber groups.
- **Event log** — durable partitioned stream (e.g., Kafka) supporting high-throughput ingestion and offset replay.
- **Backpressure** — rejecting, delaying, or throttling upstream work when downstream queues or workers saturate.
- **Jitter** — randomized delay added to exponential backoff to desynchronize client retries.
- **Circuit breaker** — state machine (`Closed/Open/Half-Open`) that fails fast during sustained downstream outages.
- **Dead-letter queue (DLQ)** — holding queue for tasks that fail beyond the maximum retry limit.

## Wrapping up

Resilient AI systems expect downstream slowdowns and failures: keep interactive paths separate from batch queues, enforce TPM/RPM limits and bounded backpressure at the edge, add jitter to every retry, trip circuit breakers during outages, and isolate poison jobs in a DLQ. Next, tie these guarantees to measurable targets and capacity math in [SLOs, Capacity Planning & Multi-Tenant Reliability](../tutorials/slos-capacity-multi-tenant.md).

## Sources

- Brooker, M., [Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/), Amazon Builders' Library — full jitter, retry budgets, and avoiding thundering herds.
- Fowler, M., [CircuitBreaker](https://martinfowler.com/bliki/CircuitBreaker.html) — `Closed / Open / Half-Open` state transitions.
- Kleppmann, M., *Designing Data-Intensive Applications*, Ch. 11 — stream processing, event logs, and backpressure.
