# Distributed Agent Execution & Durable Workflows

The minimal orchestrator in [Multi-Agent Orchestration](../tutorials/multi-agent-orchestration.md) uses `asyncio.gather` (running concurrent tasks inside one Python process). That works for a 5-second research fan-out, and breaks the moment an agent runs for 20 minutes, waits three hours for human approval, hits a server deploy, or fires a **non-idempotent API** (an external service where repeating the same request causes a duplicate side effect, like charging a card twice) after a timeout.

Long-running production agents are **distributed workflows**. They need five building blocks:

- **Durable state** — saving progress in external storage (like a database) rather than temporary memory, so restarts don't erase work.
- **Worker queues** — shared waiting lines that hand pending tasks to whichever background server is free.
- **Idempotency** — ensuring that repeating the same operation produces the exact same result as running it once.
- **Backpressure** — slowing down or rejecting new incoming jobs when workers fall behind, before memory fills up.
- **Dead-letter queue (DLQ)** — a quarantine queue where tasks that fail repeatedly are parked for human inspection instead of looping forever.

```callout
**In one sentence:** treat every agent step—LLM calls, tool invocations, and human approvals—as a checkpointed, idempotent task dispatched over durable queues so a worker crash never loses progress or repeats side effects.
```

## Why in-process loops fail in production

An in-memory `while not done:` loop couples **agent state** to **one OS process** (a single running program whose memory vanishes the instant it restarts or crashes):

- **Deployments and crashes wipe progress.** A container restart at step 14 throws away 13 paid LLM turns and restarts from zero.
- **Idle waiting wastes compute.** Blocking a web worker while waiting 4 hours for a human refund approval ties up memory and connections.
- **Concurrency melts downstream limits.** Ten users each fanning out 8 subagents trigger 80 parallel LLM and database calls unless a shared queue enforces global limits.
- **Partial failures corrupt side effects.** If step 6 charged a card or posted a Slack message and the worker died before saving step 6's result, a naive retry executes the side effect twice.

## Durable execution: state outside the process

Durable workflow engines (LangGraph **checkpointers**, Temporal, Inngest, DBOS) separate the **orchestrator state** from **stateless workers** (interchangeable background servers that hold no long-lived progress in RAM):

```mermaid
graph TD
    API[/"Trigger<br/>request"/] --> Q[("Task<br/>queue")]
    Q --> W("Stateless<br/>worker")
    W --> CP[("Checkpoint<br/>store")]
    W --> LLM(("LLM<br/>API"))
    W --> T("Idempotent<br/>tool")
    W -.->|wait for human| H[/"Approval<br/>pause"/]
    H -.->|resume event| Q
    W -->|poison task| DLQ[("Dead-letter<br/>queue")]
```

Every turn executes as a **deterministic** (repeatable and predictable) sequence of **activities (steps)**:

1. **Load checkpoint** (the saved state snapshot) for `run_id` from durable storage (Postgres/Redis/S3).
2. **Execute next step** (one LLM call or one tool call) with an explicit timeout.
3. **Persist result + step index** atomically before advancing.
4. **Release the worker** whenever the run pauses (waiting for a **webhook** — an automated HTTP callback from an external service — rate-limit backoff, or human approval). When the resume signal arrives, any healthy worker picks up from step `N+1`.

## Idempotent tools and side-effect boundaries

In a distributed system, **at-least-once delivery** is the norm: a queue guarantees a task runs until acknowledged, which means a worker can execute a tool, crash before recording the checkpoint, and get retried by another worker.

Protect every external write with two rules:

- **Pass an `idempotency_key` derived from `(run_id, step_id, tool_call_id)`.** Downstream APIs (Stripe, ticketing systems, internal databases) return the cached original response instead of creating a duplicate charge or ticket.
- **Separate read/compute steps from write/commit steps.** Let the LLM generate a structured draft in step `N`, run deterministic validation in step `N+1`, and execute the write (or human approval gate) in step `N+2` as its own isolated activity.

Never combine an LLM call and an irreversible database mutation inside the same uncheckpointed retry block.

## Queues, backpressure, and circuit breakers

When **subagents** (isolated helper agents) or background agents execute concurrently across workers, you need four safety valves (including a **circuit breaker** — a safety switch, modeled after an electrical breaker, that stops sending traffic to a broken service until it recovers):

| Mechanism | What problem it solves | How to configure for agents |
| --- | --- | --- |
| **Bounded worker queues** | Unbounded fan-out exhausting memory or **RPM/TPM quotas** (Requests Per Minute and Tokens Per Minute limits) | Cap active workers per tenant and global concurrency per model provider |
| **Backpressure** | Producers enqueuing jobs faster than LLMs/tools drain them | Reject or defer low-priority runs (`429` "Too Many Requests" / queue depth cap) before latency balloons |
| **Circuit breakers** | Retrying a dead tool or provider outage across thousands of tasks | Open the breaker after `N` consecutive failures; fail fast or route to fallback model |
| **Dead-letter queue (DLQ)** | Poison tasks looping forever and burning tokens | After `max_attempts`, move `run_id` + trace state to DLQ for inspection |

Notice how **circuit breakers** differ from retries: retries help transient blips on one call; a circuit breaker stops *every* worker from hammering an already-down CRM or LLM endpoint and burning your retry budget.

## Distributed subagent fan-out vs. single-worker orchestration

When a lead agent spawns parallel subagents across a worker fleet:

1. **Parent checkpoints the plan** (`[task_1, task_2, task_3]`) and emits child jobs onto the queue with a shared `parent_run_id` and `trace_id`.
2. **Each child runs independently** with its own token cap, retry limit, and deadline—returning a small structured artifact (or writing a large output to **Object Storage** such as Amazon S3 and returning only its **URI**, a storage address, plus a summary).
3. **Barrier / fan-in:** Once all child jobs reach a terminal state (`ok` or `failed`)—or the parent's wall-clock deadline fires—a resume event triggers the synthesis step with partial-result handling.

Passing 100 KB transcripts through message queues bloats **broker memory** (the RAM of the queue server itself); pass **references (URIs)** in queue messages and keep the payload lean.

## Trade-offs: when to use durable execution (and when to skip it)

| Architecture | Best for | Trade-off |
| --- | --- | --- |
| **In-process `asyncio`** | Interactive requests under ~30 seconds with read-only tools | Simplest to build and debug, but loses progress on any restart |
| **Work queue + idempotent steps** | Background document processing or batch jobs | Survives worker crashes; requires queue infra and idempotency keys |
| **Durable workflow engine** | Multi-hour runs, human approvals, multi-step financial mutations | Highest operational complexity, but prevents lost state and duplicate side effects |

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Duplicate emails or refunds after worker restart | Retrying non-idempotent tool calls | Key every write on `(run_id, step_id, tool_call_id)` |
| Container deploy kills 30-minute agent runs | State held only in process RAM | Persist per-step checkpoints to Postgres/workflow engine |
| Queue depth grows until everything times out | No admission control or tenant concurrency cap | Apply backpressure and per-tenant queue limits |
| Outage triggers 10,000 paid retries per minute | No circuit breaker on provider/tool errors | Trip circuit breaker on sustained **5xx** (server error) timeouts; route or pause |
| One malformed payload crashes workers repeatedly | No retry cap or dead-letter routing | Cap attempts and quarantine poison runs in a DLQ |
| Child subagent outputs overflow broker limit | Returning raw multi-page logs in queue messages | Store large artifacts in Object Storage; return summary + URI |

## A checklist

- Can any agent run survive a worker crash or deploy and resume from the last completed step?
- Do long waits (human approval, rate-limit cooldowns) release the worker instead of sleeping in memory?
- Does every mutating tool carry a deterministic `idempotency_key`?
- Are global provider RPM/TPM limits and per-tenant concurrency enforced at the queue/worker layer?
- Is there a circuit breaker for external tools and a DLQ for runs that exhaust retries?
- Do distributed trace IDs (`parent_run_id`, `trace_id`) propagate across queue boundaries?

## Worked example

````worked
title: Recovering a crashed multi-step support agent without double-refunding

### Problem
A distributed support agent runs a 3-step workflow: (1) inspect order in CRM, (2) issue a `$45` refund via `payments_api`, (3) send confirmation email. During step 2, the worker sends the refund request, the payment succeeds, and the worker container is killed by an autoscaler scale-in before writing the checkpoint. What happens when another worker picks up the job?

### Given
`run_id = "run_918"`, `step = 2` (`issue_refund`), `max_attempts = 3`, payment API supports `Idempotency-Key` headers.

### Find
How durable checkpointing + idempotency prevents double charges and completes step 3 cleanly.

### Step: Worker 1 dies after payment, before checkpoint
`run_918` remains at `last_completed_step = 1` in the checkpoint store. After the queue **visibility timeout** (the window a queue waits before assuming a silent worker crashed and reassigning the job) expires, Worker 2 claims `run_918` and replays/resumes from step 2.

### Step: Worker 2 invokes `issue_refund` with deterministic key
Worker 2 computes `idempotency_key = "run_918:step_2:issue_refund"` and calls `payments_api`. Because `payments_api` already recorded that key, it does **not** charge/refund again—it returns the original `200 OK` receipt (`refund_id = "re_772"`).

### Step: Persist step 2 and advance to step 3
Worker 2 checkpoints `step_2 = {"refund_id": "re_772"}`, then executes step 3 (`send_confirmation_email` with key `"run_918:step_3:send_email"`) and marks `run_918` complete.

### Answer
Zero duplicate refunds, zero lost workflows, and seamless recovery across worker restarts.

### Takeaway
At-least-once queue delivery is only safe for agents when **every** mutating tool step carries a deterministic idempotency key derived from `run_id` and `step_id`.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why should a distributed agent release its worker during a 2-hour human approval wait instead of keeping an `await` open in memory?",
      "options": ["Python asyncio cannot await longer than 60 seconds", "Holding an open process ties up worker slots and loses state on any restart or deploy; checkpointing lets any worker resume when the approval event arrives", "Human approvals require GPU VRAM", "Queues forbid timestamps"],
      "answer": 1,
      "why": "Checkpointing state to a durable store frees compute during idle waits and survives container restarts cleanly."
    },
    {
      "q": "If a worker crashes right after a payment tool succeeds—but before saving the step checkpoint—what prevents a duplicate refund on retry?",
      "options": ["Increasing the LLM temperature", "Passing a deterministic `idempotency_key` (e.g., `run_id:step_id`) to the payment API", "Using WebSockets instead of HTTP", "Disabling retries completely"],
      "answer": 1,
      "why": "Under at-least-once execution, deterministic idempotency keys let downstream services return the original receipt instead of repeating the mutation."
    },
    {
      "q": "When a downstream CRM API goes completely down for 10 minutes, why is a circuit breaker better than blind exponential retries across 500 queued agents?",
      "options": ["Circuit breakers rewrite CRM SQL schemas", "Retrying every queued job hammers the failing service and wastes worker capacity/budgets; an open circuit breaker fails fast or defers work until health recovers", "Circuit breakers guarantee 100% cache hits", "DLQs delete the CRM"],
      "answer": 1,
      "why": "Circuit breakers protect both downstream services and your own worker/token budgets during sustained outages."
    }
  ]
}
```

## Glossary

- **Durable execution** — persisting step-level workflow state externally so interrupted runs resume cleanly on any worker.
- **Checkpoint** — a saved snapshot of `run_id` state after each completed step.
- **At-least-once delivery** — queue guarantee that a task will run until acknowledged, meaning crashes can trigger duplicate attempts.
- **Idempotency key** — a deterministic request identifier ensuring repeated retries produce the exact same side effect once.
- **Backpressure** — throttling or rejecting incoming tasks when downstream queues or workers saturate.
- **Circuit breaker** — a failure detector that temporarily trips requests to an unhealthy dependency to fail fast.
- **Dead-letter queue (DLQ)** — a quarantine queue for tasks that exceed retry limits without succeeding.

## Wrapping up

Moving agents from scripts to production means decoupling the **logical run** from any **physical worker**. Checkpoint every step, make every mutation idempotent, enforce concurrency and backpressure at the queue layer, and quarantine poison runs in a DLQ. Combine this with [Agent Memory](../tutorials/agent-memory.md), [Multi-Agent Orchestration](../tutorials/multi-agent-orchestration.md), and [LLM Observability](../tutorials/llm-observability.md).

## Sources

- LangGraph Documentation, [Persistence & Checkpointers](https://langchain-ai.github.io/langgraph/concepts/persistence/) — thread checkpoints, human-in-the-loop interrupts, and durable resume.
- Temporal Documentation, [Core Concepts: Workflows, Activities & Task Queues](https://docs.temporal.io/workflows) — deterministic replay, activity heartbeats, and retry policies.
- Stripe Engineering, [Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency) — idempotency keys and atomic recovery under retries.
- Nygard, M. T., *Release It!* (2nd ed.), Pragmatic Bookshelf — circuit breakers, timeouts, and backpressure patterns.
