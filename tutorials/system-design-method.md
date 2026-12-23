# Designing an AI System

A prompt is a demo. A product is a system built around it: identity checks, document search, tools, queues, caches, retries, automated evaluation, and a clear plan for when the model is wrong.

Most AI incidents are not model failures. They are design failures—the wrong workload shape, an unbounded cost, a missing fallback, or no baseline to compare against.

This tutorial teaches the design method. The case studies that follow apply it to an interactive support assistant, a batch enrichment pipeline, a personal coding agent, and a multi-tenant enterprise search platform.

```callout
**In one sentence:** design the workload before the model — who waits, how often, how wrong is acceptable, and what happens on failure — then choose the simplest architecture that meets those numbers.
```

## Fundamentals: from prompt to production system

Before drawing boxes and arrows, it helps to ground the building blocks of any production AI application:

- **LLM (Large Language Model):** A neural network trained to predict and generate text, accessed via an **API (Application Programming Interface)**—a structured network endpoint your code calls.
- **Gateway:** A single network front door that handles **authentication** (checking who the caller is) and **rate limits** (capping how much traffic a caller can send).
- **Retrieval:** Fetching relevant facts or documents from your own data store and pasting them into the prompt before the model answers.
- **Cache:** Fast temporary storage that remembers recent work—such as **prompt caching** (reusing processed static instructions so the model does not re-read them from scratch).
- **Queue:** A waiting line for background tasks that do not need an immediate reply, processed by worker servers at a steady pace.

Understanding these five pieces explains why the model itself is only a small part of the engineering work.

## The model is the smallest box

A classic 2015 paper on machine learning technical debt made this point years before LLMs: the model is a tiny fraction of a real system. Data pipelines, configuration, serving infrastructure, and monitoring are where most complexity lives.

A production LLM feature is mostly plumbing around the model:

- a gateway that authenticates, rate-limits, and routes requests
- retrieval and prompt assembly
- tool calls (actions the model requests, such as reading a database) with their own permissions
- validation of what comes back (checking that outputs match expected formats and rules)
- caching, retries, and fallbacks
- traces, **evals** (automated quality tests), and a human escalation path

If your design discussion starts with "which model should we pick?", you are optimizing the smallest box first.

```mermaid
graph TD
    C[/"Request"/] --> G("Gateway")
    G --> T("Task<br/>router")
    T --> K{{"Retrieval"}}
    T --> M(("Model"))
    T --> X("Tool<br/>call")
    K --> M
    X --> M
    M --> V("Validate")
    V --> O[/"Response"/]
```

## Four questions before architecture

Write down answers to these four questions before drawing any diagram. They eliminate most mismatched architectures immediately.

| Question | Why it decides the design |
| --- | --- |
| **Who is waiting?** A person, a batch job, or nobody | Sets the **latency budget** (maximum wait time) and whether **streaming** (sending text word-by-word as it generates) matters |
| **What is the volume shape?** Steady, spiky, or nightly | Decides queueing, **concurrency** (requests running at once), and whether batch pricing applies |
| **How wrong can it be?** Cost of a **false positive** (wrongly acting) vs. a **false negative** (missing a needed action) | Sets the quality bar and where humans must review |
| **What happens when it fails?** Retry, degrade, queue, or refuse | Determines the failure path you must build on day one |

The answers cluster into five common **workload archetypes**:

| Archetype | Latency budget | Cost model | Failure strategy |
| --- | --- | --- | --- |
| Interactive assistant | First token under ~2s | Per request | Hand off to human or fallback answer |
| Inline completion | Under ~300ms | Cached, small model | Silently show nothing |
| Batch enrichment | Hours | Per record, batch discount | Move to **dead-letter queue** (quarantine) and retry |
| Long-running agent | Minutes to hours | Token budget per run | Save checkpoint and ask approval |
| Embedded classifier | Under ~100ms | Per call, tiny model | Fall back to a deterministic code rule |

A live support assistant and a nightly enrichment job are completely different products even if they call the same model. Designing them identically is how teams accidentally bolt a chat UI onto a batch job—or promise a 24-hour **SLA (Service Level Agreement)** (contractual uptime guarantee) on a screen a user is actively watching.

## Four budgets, one architecture

Every design choice spends one budget to buy another. Name all four budgets explicitly:

- **Latency** — **TTFT (Time to First Token)**, how fast the first word appears, and total time to completion.
- **Cost** — cost per request, cost per business outcome, and cost per **tenant** (an isolated customer organization).
- **Quality** — accuracy, **faithfulness** (sticking strictly to retrieved facts without inventing details), and coverage.
- **Risk** — what happens when the system is wrong, and who is exposed to the mistake.

Every architectural lever moves more than one budget at once:

| Lever | Buys | Costs |
| --- | --- | --- |
| Bigger model | Higher quality | Higher latency and cost |
| Retrieval | Fresh data and grounded facts | Extra latency, plus a new search failure mode |
| Prompt caching | Lower cost and faster TTFT | Cache invalidation work if instructions change |
| **Batch API** (asynchronous bulk endpoint) | Up to 50% lower cost | No interactive speed (up to 24h turnaround) |
| Human review | Lower risk | Higher labor cost and lower throughput |
| Routing to a small model | Lower cost and latency | Lower quality on rare, hard cases |
| **Guardrails** (automated input/output safety checks) | Lower risk | False refusals and extra latency |

If a proposal claims to improve every budget at once, ask what it is spending. Usually it is spending engineering time, which is a real budget too.

## Choose the simplest shape

Anthropic's engineering guidance (*Building effective agents*) gives the right default: use the simplest architecture that solves the problem, and add complexity only when measurements prove it helps.

They draw a clear line between **workflows**—where code controls the exact sequence of steps—and **agents**, where the model chooses its own next steps and tools in a loop. Workflows are predictable and cheap to test; agents are flexible but slower and harder to bound.

| Shape | What it is | Use when | Main cost |
| --- | --- | --- | --- |
| Single call | One prompt, optionally with retrieval | The task fits inside one context | Quality ceiling on complex logic |
| Chain | Fixed steps, each feeding the next | The task splits cleanly into known stages | Added end-to-end latency |
| Router | Classify input, then send to a specialist path | Traffic splits into distinct query types | Misclassification errors |
| Parallel | Independent calls run together, then combined | Speed or multiple independent checks matter | Multiplied **token** (text chunk) usage |
| Orchestrator | A lead model plans and delegates subtasks | Subtasks are unknown before seeing the input | Coordination overhead |
| Agent | Model loops with tools until done | Path cannot be hardcoded ahead of time | Unpredictable latency and cost |

**When to skip agents:** Most products need a router and a fixed chain, not an autonomous agent. Earn the extra cost of an agent only when the number of steps genuinely cannot be predicted up front—such as open-ended coding or deep research.

## Budget the request path

End-to-end latency is the sum of every step, not a vague guess. Write down a millisecond budget for each hop along the path:

| Hop | Typical budget | Notes |
| --- | --- | --- |
| Authentication and rate limit | 10–30ms | Keep off the slow model path |
| Retrieval (embedding + search) | 50–150ms | Cache frequent embeddings; cap `top_k` results |
| Model TTFT | 300–800ms | The responsiveness number users actually feel |
| Tool call | 100ms–2s | Often the hidden source of tail slowdowns |
| Validation | Under 10ms | Never call an LLM just to validate **JSON (JavaScript Object Notation)** |
| Streaming to completion | 1–10s | Depends on output token length |

If the sum exceeds your latency target, remove or parallelize a hop before swapping to a weaker model. For example, a **reranker** (a second-stage model that re-orders search results) adding `200ms` for a tiny accuracy gain is a bad trade in live autocomplete, yet a great trade in an offline batch job.

## Design the failure path first

Every external model call can time out, hit a rate limit, refuse to answer, return malformed data, or return a confident wrong answer. Decide the exact response for every failure before writing prompts:

| Failure | How to detect | Response |
| --- | --- | --- |
| Timeout | Deadline exceeded | Retry once with **jitter** (random delay), then fall back |
| Rate limit | HTTP `429` ("Too Many Requests") | Queue with exponential backoff, or route to a backup provider |
| Refusal | Explicit refusal field in response | Hand off to human or show a safe canned reply |
| Invalid output | **Schema validation** (checking required JSON fields/types) | Attempt one deterministic repair, then **fail closed** |
| Wrong but valid | Offline evals or user thumbs-down | Route to human review; never auto-retry blindly |
| Provider outage | Health check or error spike | Serve a cached answer or enter degraded mode |

The critical design decision is **fail open vs. fail closed**. A help-center search widget can **fail open** to plain keyword search results, whereas a customer refund tool must **fail closed**—blocking execution and escalating to a human rather than guessing. Write this boundary per tool, not once for the whole system.

## Do the cost arithmetic before you build

A back-of-the-envelope calculation prevents surprise invoices. For a chat-shaped feature, model total monthly spend with one formula:

```text
monthly_cost =
  requests
  × calls_per_request
  × (1 + retry_rate)
  × (input_tokens × input_price + output_tokens × output_price)
  + retrieval_cost
  + eval_cost
```

Suppose a product handles `30,000` support tickets a month, averaging `1.2` model calls per ticket with `5%` retries, `2,000` input tokens, and `300` output tokens per call. That equals `37,800` total model calls (`30,000 × 1.2 × 1.05`). Plug in your provider's token prices, then add embedding and evaluation costs; calls per request and tokens per call are the two levers you control directly.

Watch out for three hidden costs teams often overlook:

- **Reasoning tokens:** Internal "thinking" tokens generated by reasoning models are billed as output tokens even when hidden from users.
- **Cache reads vs. fresh input:** Cached prompt prefixes cost a fraction of fresh input tokens, but only when the leading prompt text stays byte-for-byte identical.
- **Retries and evaluations:** Automated retries and continuous eval sweeps are real billed traffic; a `10%` retry rate raises your token bill by `10%`.

Convert the final bill into **unit economics**—cost per resolved ticket, per `1,000` records, or per active user. Token prices drop every year, but cost per business outcome is the durable metric.

## Define quality before you build

"The demo feels pretty good" is not a quality bar. Write down three concrete definitions before writing code:

1. **What good looks like:** A clear grading rubric or concrete labeled examples.
2. **What unacceptable looks like:** Specific failures you refuse to ship (e.g., leaking tenant data or inventing refund rules).
3. **How you will measure it:** A **golden set** (a fixed benchmark of curated inputs and expected outputs), live production metrics, and periodic human audits.

Split measurement into **offline** (running your golden set before every prompt or model change) and **online** (tracking live resolution rate, escalation rate, thumbs-down rate, and user edits). See [Evaluating with Golden Datasets](../tutorials/eval-golden-datasets.md) and [CI Evaluation Harnesses](../tutorials/eval-harness-ci.md) for the mechanics.

Set your **ship gate** (minimum passing score) before the first build, or the first prototype inevitably becomes the bar.

## Roll out in stages

Never flip `100%` of users onto a new AI workflow at once. Progress through five gates:

| Stage | What you learn | What must be true |
| --- | --- | --- |
| **Shadow mode** | Does it agree with humans on real traffic? | No end user sees the output |
| **Internal** | Is it useful to staff who will report bugs? | Dedicated feedback channel exists |
| **Canary** | Does it hold up on `5%` of live traffic? | Working **kill switch** (instant off toggle) and dashboards |
| **Ramp** | Does quality survive rare edge cases? | Cost per outcome stays within budget |
| **Default** | Is it strictly better than the old flow? | Ongoing evals and support escalation are staffed |

Always version prompts and model IDs together, and log both on every request. "Quality dropped last Tuesday" is impossible to debug if you cannot tell whether the prompt or the model changed.

## The one-page design doc

A clear AI system design should fit comfortably on one page:

```markdown
## Problem
Who has it, how often, and what they do today.

## Workload
Who waits, volume shape, latency budget, cost ceiling.

## Architecture
One diagram: client, gateway, retrieval, model, tools, stores, human.

## Budgets
Latency per hop, cost per outcome, quality bar, risk boundary.

## Failure paths
Per failure: detect, retry, fallback, fail open or closed.

## Evaluation
Golden set, online metrics, human review sample, ship gate.

## Rollout
Shadow → canary → ramp, with kill switch and owners.

## Open questions
The three things that could invalidate the design.
```

If the plan cannot fit on a single page, the scope or architecture is not clear yet.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Great demo, unreliable product | Only the happy path was designed | Add explicit failure paths and a numeric quality bar |
| **p95** (95th-percentile) latency is unacceptable | No per-hop latency budget | Measure each hop separately; cut or cache the slowest |
| Profit margin disappears at scale | Budgeted per token instead of per outcome | Model unit economics; route easy queries and cache prefixes |
| Agent loops and burns budget | Autonomous loop used where a fixed workflow fits | Replace the loop with a router or deterministic chain |
| Provider outage breaks the whole app | No fallback or degraded mode | Cache common answers, add a backup provider, or fail gracefully |
| Cannot tell whether a change helped | No baseline dataset or version logging | Run a golden set and log prompt + model versions together |
| One tenant sees another's data | Tenant scope written in prompt text instead of code | Enforce tenant ID filters inside database and index queries |
| Rare long inputs dominate costs | Designed only for average request size | Cap context length and route complex inputs separately |

## A checklist

- Can you state exactly who waits and for how long (`TTFT` and total latency)?
- Is there an explicit cost ceiling per request and per business outcome?
- Did you choose the simplest shape (single call, chain, or router) that meets the bar?
- Is there a latency budget per hop rather than just end-to-end?
- Do you have defined responses for timeouts, refusals, invalid JSON, and provider outages?
- Have you documented which tools fail closed and which may fail open?
- Is the quality bar written down and backed by a golden set before launch?
- Are prompt versions and model names logged together on every call?
- Is there a tested kill switch?

## Worked example

````worked
title: Sizing an inline email-reply suggestion feature from the four questions

### Problem
A product engineer wants to add AI-powered inline email-reply suggestions (like gray ghost text as you type). Before drawing an architecture or picking a large reasoning model, they apply the four workload questions.

### Given
`50,000` daily active users × `8` suggestions each = `400,000` calls/day; **p95** (95th percentile) **TTFT** budget = `300ms`; users must press `Tab` to accept a suggestion (nothing auto-sends).

### Find
The workload archetype, simplest architecture shape, failure policy, and whether to include retrieval.

### Step: Classify the workload from who waits
A human user is waiting on every keystroke (`300ms` p95 TTFT budget), placing the feature squarely in the **inline completion** archetype—not a `2s` interactive chat assistant or a multi-step agent loop.

### Step: Spend budgets deliberately (cut retrieval)
Adding vector retrieval takes `~120ms` at p95 and pushes total latency past `300ms`. Dropping retrieval and using one small model with a cached static system prefix keeps p95 TTFT at `~240ms` and costs roughly `$40/day`.

### Step: Pick the failure posture
Because suggestions require an explicit `Tab` keystroke to accept (low blast radius), the feature can **fail open**: on timeout, low confidence, or rate limit, silently display nothing instead of blocking typing. (If replies were auto-sent, it would have to **fail closed**.)

### Answer
Ship a **single cached small-model call** with no retrieval and no agent loop (`~240ms` p95 TTFT, `$40/day`), failing open by hiding low-confidence or timed-out suggestions.

### Takeaway
Answering the four workload questions eliminated retrieval and agent loops before a single box was drawn—the archetype dictated the architecture.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why should AI system design begin with workload questions (who waits, volume shape, failure cost) before picking a model?",
      "options": ["All models have identical latency", "Workload constraints eliminate mismatched architectures immediately (e.g., inline autocomplete needs &lt;300ms TTFT, not a multi-step agent loop)", "Prompts cannot work without a queue", "Eval costs depend only on model name"],
      "answer": 1,
      "why": "Latency budget, traffic shape, and error risk dictate whether you need a tiny cached call, a workflow router, a batch pipeline, or an agent."
    },
    {
      "q": "When should you choose an autonomous tool-looping **agent** over a deterministic **workflow** (chain or router)?",
      "options": ["Whenever you want a more impressive demo", "Only when the number and sequence of steps cannot be predicted ahead of time (such as open-ended coding or research)", "For fixed two-step classification and formatting", "To lower token cost on high-volume autocomplete"],
      "answer": 1,
      "why": "Workflows are predictable, testable, and cheaper; autonomous loops only earn their latency and cost when paths are genuinely dynamic."
    },
    {
      "q": "What is the key operational difference between **fail open** (search suggestions) and **fail closed** (a customer refund tool)?",
      "options": ["Fail open retries 100 times; fail closed caches forever", "Fail open degrades gracefully to a permissive fallback; fail closed refuses execution and escalates rather than risk an unsafe or incorrect write", "Fail closed skips schema checks", "Both always require human approval"],
      "answer": 1,
      "why": "High-blast-radius actions (money movement, writes) must fail closed on uncertainty or invalid validation instead of guessing."
    },
    {
      "q": "In the monthly cost equation, why do hidden reasoning tokens and a 10% retry rate matter even if user-visible replies look short?",
      "options": ["Retried and reasoning tokens are still billed at API rates and multiply total calls/tokens", "Providers refund retry tokens automatically", "Cached reads cost more than fresh input", "Evaluations run offline for free"],
      "answer": 0,
      "why": "Reasoning tokens bill as output tokens, and every retry re-pays input + output costs across production traffic."
    }
  ]
}
```

## Glossary

- **Workload archetype** — the traffic, latency, and risk profile of an AI feature.
- **TTFT (Time to First Token)** — elapsed time from sending a request until the first streamed token arrives.
- **p95 (95th percentile)** — the threshold that 95% of requests beat (only the slowest 5% exceed it).
- **Workflow vs. agent** — fixed code-orchestrated LLM steps (workflow) vs. a model choosing its own tools in a loop (agent).
- **Fail open / fail closed** — gracefully showing a fallback when uncertain (fail open) vs. blocking execution and escalating safely (fail closed).
- **Unit economics** — total AI cost measured per business outcome (resolved ticket, processed record, active user).
- **Ship gate** — the minimum evaluation score a change must pass before reaching users.
- **Shadow mode** — running a new system on real production traffic without showing its output to users.

## Wrapping up

Design the workload first, balance the four budgets, choose the simplest execution shape, and define failure paths before writing prompts. Models upgrade every few months, while the shape of your problem stays stable—get the system shape right and swapping models becomes an afternoon edit instead of a full rewrite.

Next, apply this method to an [interactive support assistant](../tutorials/design-support-agent.md), a [batch enrichment pipeline](../tutorials/design-batch-pipeline.md), a [personal coding agent](../tutorials/design-coding-agent.md), or a [multi-tenant enterprise RAG platform](../tutorials/design-enterprise-rag.md). For the underlying infrastructure layers, continue to [API Gateways, Load Balancing & Streaming Protocols](../tutorials/ai-gateways-load-balancing.md), [Storage, Replication & Consistency](../tutorials/storage-consistency-ai-apps.md), [Resilience, Rate Limiting, Queues & Backpressure](../tutorials/resilience-queues-backpressure.md), and [SLOs, Capacity Planning & Multi-Tenant Reliability](../tutorials/slos-capacity-multi-tenant.md).

## Sources

- Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents), December 2024 — workflows vs agents, prompt chaining, routing, parallelisation, orchestrator-workers, and "simplest solution first."
- Sculley et al., [Hidden Technical Debt in Machine Learning Systems](https://papers.nips.cc/paper/2015/hash/86df7dcfd896fcaf2674f757a2463eba-Abstract.html), NeurIPS 2015 — the model as a small part of a larger system, glue code, configuration debt, and changing-anything-changes-everything.
- OpenAI, [Batch API](https://platform.openai.com/docs/guides/batch) — asynchronous workloads, 50% cost discount, separate rate limits, 24-hour completion window.
- Anthropic, [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) — cache reads at a fraction of input cost, prefix stability, and cache invalidation.
