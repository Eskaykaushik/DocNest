# LLM Observability

A user reports that your assistant powered by a **Large Language Model (LLM)** "gave a weird answer yesterday, around lunch." You open the server logs and find an HTTP `200`, a request ID, and `4.2` seconds of latency. No prompt, no retrieved documents, no tool calls, and no model version—you cannot reproduce the bug because you cannot see what happened inside the request.

That gap is what **observability** closes. For an LLM application, the unit of debugging is not a single log line. It is a **trace**: the full nested tree of what went in, what the model did, what documents it retrieved, which tools it called, and what came out.

```callout
**In one sentence:** instrument every request as a trace with nested spans for retrieval, model calls, and tools — because "the model was bad" is almost never the whole story, and without a trace you cannot find the part that was.
```

## Start here: why normal server logs fall short

In a traditional web server, one HTTP request maps to one database query and one status code (`200 OK`). An AI request runs a multi-step chain: it fetches passages from a search index (**retrieval**), combines them into a prompt, calls an LLM, possibly executes **tools** (like a refund lookup), and passes the reply through safety filters (**guardrails**). If any single step fails silently—for example, search returns zero documents so the model falls back on **parametric memory** (facts baked into its weights during training) and guesses—normal server logs still report `200 OK`.

## What a trace contains

A **trace** is the complete record of one end-to-end request. Inside it, each meaningful step is a **span**—one timed operation with a start time, end time, and key-value **attributes** (metadata tags). For an LLM app, the useful shape is usually:

- **Request span** — the user turn, session, and application version.
- **Retrieval span** — query, filters, number of chunks, scores, which documents came back.
- **Model span** — provider, model, prompt, response, token counts, finish reason.
- **Tool span** — tool name, arguments, result, error, duration.
- **Guardrail span** — checks run, verdicts, and whether they changed the output.

The point is not to log everything. It is to answer: which step produced the bad output, and what did it see?

```mermaid
graph TD
    R[/"User<br/>request"/] --> T("Trace")
    T --> P("Retrieval<br/>span")
    T --> M("Model<br/>span")
    T --> X("Tool<br/>span")
    M --> G("Guardrail<br/>span")
    P --> A[/"Assembled<br/>context"/]
    A --> M
```

Nesting matters. If retrieval and the model call are logged as unrelated events with no shared parent trace, you cannot tell which retrieved chunks fed the prompt that produced a bad answer.

## Use the standard, not a private format

**OpenTelemetry** is an open-source, vendor-neutral standard for collecting traces, metrics, and logs across software systems. Its **GenAI semantic conventions** define standard names for model calls, agents, tools, retrieval, and **MCP (Model Context Protocol**—an open protocol for connecting AI models to external tools and data). They are still in **Development** status, and names have moved—older code may emit `gen_ai.system` where the current name is `gen_ai.provider.name`. Expect minor churn, but adopt the standard shape anyway: your traces survive a vendor switch.

Attributes worth setting on a model span:

| Attribute | Meaning |
| --- | --- |
| `gen_ai.operation.name` | The operation, such as `chat` |
| `gen_ai.provider.name` | The provider |
| `gen_ai.request.model` | The requested model |
| `gen_ai.response.model` | The model that actually served it |
| `gen_ai.usage.input_tokens` | Prompt tokens |
| `gen_ai.usage.output_tokens` | Completion tokens, including reasoning |
| `gen_ai.conversation.id` | Groups turns into a session |
| `gen_ai.input.messages` / `gen_ai.output.messages` | Content, subject to your redaction policy |

That last row is the one to think about before enabling it. Message content is the most useful data and the most sensitive.

```python
from opentelemetry import trace

tracer = trace.get_tracer("support-agent")

with tracer.start_as_current_span("chat") as span:
    span.set_attribute("gen_ai.operation.name", "chat")
    span.set_attribute("gen_ai.provider.name", "openai")
    span.set_attribute("gen_ai.request.model", MODEL)
    span.set_attribute("gen_ai.conversation.id", conversation_id)

    response = client.responses.create(model=MODEL, input=messages)

    span.set_attribute("gen_ai.usage.input_tokens", response.usage.input_tokens)
    span.set_attribute("gen_ai.usage.output_tokens", response.usage.output_tokens)
```

Instrument the framework you use if it already emits these spans — most agent frameworks and gateways do — and add manual spans only for the steps they miss, usually retrieval and business logic.

## Sample traces, not spans

**Head sampling** decides randomly at the start of a request whether to keep it—often dropping rare errors. **Tail sampling** waits until the entire request finishes, then decides whether to keep the whole trace so you never miss an error, slow outlier, or safety block.

Sampling individual spans destroys traces: if retrieval is dropped while the model call is kept, the trace proves nothing. Always sample at the whole-trace level:

| Sampling / capture choice | Best use case | Trade-off |
|---|---|---|
| **Head sampling (e.g., random 10%)** | Lightweight baseline volume control | Drops 90% of rare production failures |
| **Tail sampling (keep 100% errors + slow)** | Production debugging without exploding storage | Requires buffering spans briefly until trace finishes |
| **Full content vs. redacted metadata** | Reproducing bad answers vs. strict **PII (Personally Identifiable Information)** compliance | Full text helps debug; must scrub emails/keys before export |

A workable starting policy:

- Keep 100% of errors, refusals, and guardrail trips.
- Keep 100% of requests above a latency or cost threshold.
- Sample the rest at 5–20%.
- Always keep the full trace, never a random subset of its spans.

For high-volume systems, store full content only for kept traces and aggregate metrics for everything else. Metrics tell you that something is wrong; traces tell you what.

## Metrics that actually get used

| Metric | Why it matters |
| --- | --- |
| **p50 / p95 latency** | **p50** (median) hides the slowest 5% (**p95**) that users complain about |
| **TTFT (Time to First Token)** | How long users wait for the first word—decides whether streaming feels fast |
| Tokens per request | Cost driver and context-pressure signal |
| Cost per request | Attribute it by feature and tenant |
| Error and timeout rate | Provider health and your own retry logic |
| Refusal rate | Prompt or safety changes show up here first |
| Tool error rate | Distinguishes a bad model from a broken tool |
| Cache hit rate | Prompt caching is either working or silently not |
| Retrieval hit rate | Empty or irrelevant retrieval looks like a model failure |

Break these down by model version, prompt version, and feature. A single aggregate latency number will hide the one endpoint that regressed.

## Privacy is part of the design

Prompts contain user data, and traces multiply it. Decide before you turn on content capture:

- **Redact at the boundary.** Strip emails, phone numbers, tokens, and account identifiers before export.
- **Hash identifiers.** Keep a stable hash for correlation, not the raw value.
- **Set retention.** Thirty days is a common default; some data needs hours.
- **Control access.** Traces are production data and should be treated like it.
- **Self-host when required.** Open-source options such as Langfuse can run in your own infrastructure, which is often the deciding factor for regulated workloads.

A trace store is a new copy of your users' data. Treat it as one.

## Close the loop with evaluation

Observability tells you what happened; evaluation tells you whether it was good. The useful bridge is turning production traces into test cases.

- Attach user feedback as a score on the trace.
- Promote failing traces into a dataset.
- Replay the dataset against a new prompt or model.
- Compare pass rates before shipping.

Langfuse's docs frame this directly: observability gives your evaluations "real production traces to run on," so you are measuring against real failures instead of invented ones. The [golden datasets](../tutorials/eval-golden-datasets.md) and [LLM-as-judge](../tutorials/eval-llm-judge.md) tutorials cover the evaluation side.

## Debugging with a trace

| Symptom | Span to inspect first |
| --- | --- |
| Answer ignores a document | Retrieval: was the chunk there, and what score? |
| Answer cites the wrong source | Retrieval and prompt assembly |
| Tool never runs | Model span: was the tool offered and chosen? |
| Tool runs with bad arguments | Tool span arguments and the model's reasoning |
| Slow but tokens are low | Queueing, provider latency, or a slow tool |
| Cost spike with flat traffic | Reasoning tokens, retries, or a longer prompt |
| Output blocked unexpectedly | Guardrail span and its verdict |
| Different answers for the same input | Model version, temperature, or changed retrieval |

This table is the practical payoff. Without spans, every row collapses into "the model was weird."

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Traces missing steps | Framework not instrumented, or spans sampled independently | Add manual spans; sample at trace level |
| Prompts absent from traces | Content capture disabled for privacy | Capture redacted content for kept traces |
| Cannot reproduce a bad answer | Model version or prompt version not recorded | Attach both as attributes |
| Cost reports disagree with the bill | Cached and reasoning tokens not counted | Use provider usage fields, not estimates |
| Trace volume explodes | Logging every token of every request | Tail sampling plus metrics |
| Sensitive data in the trace store | No redaction at export | Redact before the exporter runs |
| Sessions impossible to follow | No conversation or user identifier | Propagate a session ID across turns |

## A checklist

- Does one user request produce one trace with nested spans?
- Are retrieval, model, tool, and guardrail steps all represented?
- Do model spans record provider, requested model, and served model?
- Are input, output, cached, and reasoning tokens captured separately?
- Is sampling done per trace, with errors and slow requests always kept?
- Is content redacted before it leaves the process?
- Is there a retention policy and access control on the trace store?
- Can a failing trace be promoted into an evaluation dataset?
- Are latency and cost broken down by prompt and model version?

## Worked example

````worked
title: Isolating a silent retrieval bug inside trace `4bf92f10`

### Problem
A support lead investigates a `"weird answer"` complaint from `12:14` on `2026-11-18` using the nested spans exported by the support agent. Was the model broken, or did another step fail?

### Given
Trace `4bf92f10` for `"Where is my refund?"` — model span shows `gen_ai.response.model=gpt-4o-2026-03-01`, `output_tokens=142`; retrieval span shows `chunks=0` with filter `tenant=acme-corp`.

### Find
Root cause in the trace and exact fix.

### Step: Inspect spans using deterministic triage rules
- **IF** the retrieval span reports `chunks = 0` **THEN** inspect filters before blaming the model — empty retrieval forced the model to answer from parametric memory.
- **IF** `gen_ai.request.model` differs from `gen_ai.response.model` **THEN** blame routing or a silent version bump, not the prompt.
- **IF** the `get_refund_status` tool span is absent **THEN** inspect the model span's input messages to verify whether the tool was offered.
- **IF** `gen_ai.usage.output_tokens` exceeds `1,000` with flat traffic **THEN** check reasoning tokens, not visible response length.

### Answer
Only the first condition fired: normalizing the tenant filter from `acme-corp` to `acme` restores `chunks=3`, the answer cites the refund policy accurately, and trace `4bf92f10` is promoted into the golden evaluation dataset.

### Takeaway
Nested spans turn `"the model was weird"` into a 30-second root-cause fix—and every resolved trace feeds straight back into regression tests.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why must retrieval and model spans be nested inside a single parent trace rather than logged as unrelated independent events?",
      "options": ["Nested spans automatically redact PII", "Without a shared parent trace, you cannot see which retrieved chunks and scores actually fed the model call that produced a bad answer", "OpenTelemetry drops un-nested spans", "Nesting cuts token billing in half"],
      "answer": 1,
      "why": "A parent trace ties input prompt, retrieved documents, model version, and tool calls together so root-cause debugging works end to end."
    },
    {
      "q": "In the debugging worked example, `gen_ai.response.model` was healthy (`output_tokens=142`) while retrieval reported `chunks=0` for `tenant=acme-corp`. What happened?",
      "options": ["The model ignored the prompt", "The tenant filter returned zero chunks, forcing the model to answer from parametric weights", "Tail sampling dropped the response", "Latency timed out"],
      "answer": 1,
      "why": "When retrieval returns 0 chunks, the model has no grounded context and hallucinates; inspecting the retrieval span immediately isolates the filter bug."
    },
    {
      "q": "When sampling high-volume production telemetry, why should you use trace-level tail sampling instead of sampling individual spans?",
      "options": ["Per-span sampling deletes half the steps of a request, leaving broken traces that cannot diagnose failures", "Tail sampling guarantees 0ms latency", "Span sampling logs secrets by default", "OpenTelemetry forbids span-level sampling"],
      "answer": 0,
      "why": "If you drop a retrieval span while keeping the model span, the trace becomes unusable; tail sampling decides once a full trace completes (keeping 100% of errors and slow/expensive requests)."
    },
    {
      "q": "How do observability traces feed back into offline evaluation?",
      "options": ["By training a new tokenizer nightly", "Failing or low-scored production traces are redacted and promoted directly into golden evaluation datasets", "By deleting prompt versions", "By turning `temperature=0` off"],
      "answer": 1,
      "why": "Promoting real failed production traces turns live edge cases into regression tests."
    }
  ]
}
```

## Glossary

- **Trace** — the full record of one request, made of nested spans.
- **Span** — one timed operation with attributes, such as a model call.
- **Session / conversation ID** — groups traces into a multi-turn interaction.
- **TTFT** — time to first token, the latency users notice with streaming.
- **Tail sampling** — deciding whether to keep a trace after it completes.
- **GenAI semantic conventions** — OpenTelemetry's standard attribute names for model, tool, and agent spans.
- **Score** — an evaluation or feedback value attached to a trace.
- **Redaction** — removing sensitive values before storage or export.

## Wrapping up

Observability is how an LLM feature becomes debuggable. Instrument the whole request as a trace, use the GenAI conventions so the data outlives your vendor, sample traces rather than spans, and keep content capture behind a redaction policy. Then feed the failures back into your evals. The model will still surprise you; at least you will be able to see why.

## Sources

- OpenTelemetry, [GenAI semantic conventions](https://github.com/open-telemetry/semantic-conventions-genai) — spans, metrics, events, and attribute names for inference, tools, agents, and MCP.
- OpenTelemetry, [Generative AI semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/) — the older docs location and its move notice.
- Langfuse, [AI observability and application tracing](https://langfuse.com/docs/observability/overview) — traces, nested observations, sessions, cost, and using production traces for evaluation.
- Langfuse, [Tracing concepts](https://langfuse.com/docs/tracing) — trace and observation structure, scores, and datasets.
