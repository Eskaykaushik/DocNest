# Case Study: Batch Enrichment

Not every AI workload has a user watching a spinner. Some of the highest-ROI jobs run overnight across millions of rows with a deadline measured in hours rather than milliseconds. Here the constraints flip upside down: speed per single call barely matters, cost per correct record dominates, and the worst failure is silent bad data rather than a slow chat reply.

This case study applies [Designing an AI System](../tutorials/system-design-method.md) to a nightly catalog enrichment pipeline.

```callout
**In one sentence:** when nobody is waiting, optimize for cost per correct record — batch the calls, lock the output schema, make every step idempotent, and measure quality on a stratified sample every run.
```

## Fundamentals: why batch pipelines differ from live chat

Before designing the stages, ground three concepts that make large-scale offline AI work reliably:

- **Idempotency:** Designing every job so running it twice (after a crash or retry) produces the exact same database state without duplicate rows or double charges.
- **Strict schema:** A rigid **JSON (JavaScript Object Notation)** template defining exact field names, allowed values (**enums**), and types so downstream databases never receive surprise formats.
- **Stratified sample:** Drawing a small review set proportionally from every category (apparel, electronics, beauty) rather than taking the first 300 rows, so rare categories still get audited.

When no human is waiting in real time, calling synchronous chat endpoints wastes `50%` of your budget and collides with live customer rate limits.

## The situation

An e-commerce marketplace holds `2 million` product listings. Sellers write messy free-text descriptions, while the catalog team needs five clean attributes per item: `category`, `material`, `colour`, `size_class`, and a `restricted` compliance flag.

Eight human annotators currently label `40,000` records a month, leaving a growing backlog. The goal is to enrich all `2 million` items monthly, route the uncertain `5%` to humans, and stay under a fixed cost per `1,000` records.

The constraints:

- **Deadline:** finish within `24` hours of each nightly export.
- **Cost:** fixed budget per `1,000` records, audited monthly.
- **Quality:** field-level accuracy verified against human labels, with zero silent regressions.
- **Auditability:** every enriched field must trace back to the exact model version, prompt version, and source record.
- **Safety:** product text is seller-written and therefore untrusted input.

Because nobody is waiting interactively, we gladly trade `12–24` hours of latency for a `50%` API discount and higher accuracy checks.

## The architecture

```mermaid
graph TD
    S[("Product<br/>table")] --> E("Exporter")
    E --> J[/"JSONL<br/>shards"/]
    J --> Q("Submitter")
    Q --> B("Batch<br/>API")
    B --> R("Result<br/>reader")
    R --> V("Validator")
    V --> A[("Accepted<br/>table")]
    V --> D[("Dead<br/>letter")]
    A --> M("Sample<br/>eval")
    M --> H[/"Human<br/>review"/]
```

Each box runs as an independent stage writing **JSONL (JSON Lines—one JSON object per line)** files split into manageable **shards** (smaller partitions of the full dataset):

| Stage | Responsibility | Failure behavior |
| --- | --- | --- |
| **Exporter** | Select unenriched records and write JSONL shards | Safe to re-run; produces identical IDs |
| **Submitter** | Upload shards and launch batch jobs | **Idempotent** via **content hash** (input + schema fingerprint) |
| **Result reader** | Match completed outputs back by `custom_id` | Safe to re-read anytime |
| **Validator** | Check JSON schema plus business rules | Invalid records route to **dead letter** (quarantine) |
| **Sample eval** | Stratified human review of outputs | Blocks table promotion if accuracy drops |

Because every stage can be re-run safely without duplicating outputs, a mid-night crash becomes a routine resume rather than a data cleanup emergency.

## Why Batch API (and when to skip it)

Model providers offer a **Batch API**—an asynchronous bulk endpoint—built specifically for offline workloads. OpenAI's Batch API provides a `50%` cost discount over live calls, a separate pool of higher rate limits, and a `24`-hour completion window.

Three operational rules follow from choosing batch:

- **Zero impact on interactive traffic:** Batch uses a separate rate-limit pool, so a 2-million-row job never throttles live user chat.
- **Partial completion happens:** A batch ends in `expired` if items remain unfinished after `24` hours; your reader must collect completed items and resubmit only the missing IDs.
- **You pay for completed items:** Completed requests are billed even if the batch expires partway through, so never resubmit an entire shard blindly.

**Trade-off (when to skip Batch API):** If a seller expects attributes extracted the instant they click "Save listing," batch is the wrong tool—use a synchronous queue worker or small real-time model instead.

## The record contract

Every line inside a JSONL input shard carries a caller-supplied `custom_id` and a strict JSON schema:

```json
{"custom_id":"prod_88412:v3","method":"POST","url":"/v1/responses","body":{"model":"your-model","input":[{"role":"system","content":"..."},{"role":"user","content":"..."}],"text":{"format":{"type":"json_schema","name":"attributes","strict":true,"schema":{"type":"object","properties":{"category":{"type":"string","enum":["apparel","electronics","home","beauty","other"]},"material":{"type":["string","null"]},"colour":{"type":["string","null"]},"size_class":{"type":["string","null"]},"restricted":{"type":"boolean"},"confidence":{"type":"number"}},"required":["category","material","colour","size_class","restricted","confidence"],"additionalProperties":false}}}}}
```

Three details protect data integrity:

- **`custom_id` encodes record + schema version:** Batch outputs do not guarantee the same line order as inputs, so always join results by `custom_id`, never by line number.
- **Closed schema:** Fixed `enum` lists for categories, explicit `null` unions for optional fields, and `additionalProperties: false` (blocking unexpected extra keys).
- **`confidence` score for triage:** Not a calibrated probability out of the box, yet useful for ranking uncertain records into the human review queue once you **calibrate** it (verify that higher confidence buckets truly correlate with higher human-verified accuracy).

## Idempotency is the design

At `2 million` records, accidentally running a job twice costs real money. Three mechanisms prevent duplicate spend:

1. **Deterministic keys:** `custom_id = record_id + ":" + schema_version`.
2. **Content hashing:** Store a cryptographic fingerprint of `(description + prompt_version + schema_version)` per record; skip any record whose hash already succeeded.
3. **Upsert, not insert:** Write accepted rows via **upsert** (*update if the primary key exists, insert if new*) keyed by `record_id` so retries never create duplicate product rows.

Also store a **manifest** (a tracking ledger) per batch recording `batch_id`, input shard path, record count, `prompt_version`, `model`, and status—otherwise you can never trace which records came from a buggy prompt.

## Sharding and limits

Batch APIs enforce per-batch caps (for example, OpenAI caps each batch at `50,000` requests and `200 MB` file size). Two million records therefore require at least `40` batches.

Shard by a meaningful key such as `product_category` rather than arbitrary row order. Grouping similar items keeps shared context coherent for caching and isolates failures to one category at a time.

## The cost model

Model total monthly spend including retries:

```text
2,000,000 records
× 1.15 (retries and dead-letter reprocessing)
= 2,300,000 calls

per call: ~900 input tokens, ~120 output tokens
batch discount: 50%
```

Three optimizations keep unit cost low:

- **Cache the static prompt prefix:** Put the system prompt, category definitions, and **few-shot examples** (sample input-output demonstrations) *before* the variable product description. Keeping that leading prefix identical converts most input tokens into cheap **cache reads**.
- **Do not re-embed unchanged text:** If generating **embeddings** (numeric vectors for similarity search or deduplication), compute them only when the product text hash changes.
- **Escalate sparingly:** Send only the `5%` lowest-confidence records to a larger model instead of running 100% on the flagship tier.

Express the final budget as **cost per `1,000` enriched records** and compare directly to manual annotation cost.

## Validation is the quality gate

Valid JSON can still contain wrong answers. Run three validation layers before promoting results into the live catalog:

| Layer | Checks | On failure |
| --- | --- | --- |
| **Schema** | Types, enums, required keys | Attempt one repair, then dead letter |
| **Business rules** | Allowed `category` + `material` pairs, restricted flags | Move to dead letter with failure reason |
| **Distribution** | Null rate and category mix vs. previous run | Alert and block promotion if shifted |

Distribution checks catch silent failures—such as `material` suddenly becoming `null` on `40%` of apparel items—that pass JSON Schema cleanly. Pair that with a nightly stratified sample of `300` human-reviewed records stored beside the run manifest.

## Failure paths

| Failure | Detection | Response |
| --- | --- | --- |
| Batch expires at `24h` | Status `expired` | Collect completed rows; resubmit only unfinished `custom_id`s |
| Single item errors | Error file entry | Retry once, then route to dead letter |
| Out-of-order output | Join by `custom_id` | Already safe by design |
| Invalid JSON output | Schema validator | Repair once, then dead letter |
| Duplicate submission | Content hash matches | Skip record before upload |
| Quality drift | Sample eval drops below bar | Block promotion; keep yesterday's good labels |
| Cost spike | Per-run spend alert | Cap batch submission and inspect retry rate |

## Rollout

1. **Pilot** on `10,000` items in one category and score against human annotators.
2. **Shadow table** for one full category in production.
3. **All categories** with `5%` human review and eval-gated table promotion.
4. **Automated promotion** only after several consecutive runs clear the quality bar.

Repurpose human annotators from bulk labeling to building golden eval sets and adjudicating the `5%` uncertain tail—far higher leverage per hour.

## What changes at 10× volume

At `20 million` records a month, the architecture holds while three operational practices mature:

- **Warehouse orchestration:** Move shard export and lineage tracking into your data warehouse scheduler instead of ad-hoc Python scripts.
- **Model distillation:** Train a tiny open model on verified batch labels (**model distillation**—teaching a small student model from a large teacher's outputs) to process easy records cheaply, reserving big APIs for edge cases.
- **Statistical sampling:** Size review samples per category with explicit confidence intervals rather than a flat `300`-row check.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Duplicate enrichments or double billing | Re-runs without content hashing | Deterministic `custom_id` + content hash + upsert |
| Half a batch lost on expiration | Resubmitted all `50,000` rows instead of missing ones | Subtract completed `custom_id`s and resubmit only unfinished rows |
| Valid JSON, wrong product labels | Relying solely on schema validation | Add distribution drift checks and stratified human audits |
| Bill is `2×` higher than estimate | Unnoticed retries, cache misses, or sync calls | Track retries per manifest and verify prefix ordering for cache hits |
| Results attached to wrong products | Joining output lines by position | Join strictly by `custom_id` |
| Silent accuracy drop after prompt tweak | Unversioned prompt or model edits | Log both versions in every manifest and gate promotion on evals |
| Seller text produces weird outputs | Untrusted text interpreted as instructions | Zero tools, strict closed schema, and business-rule checks |

## A checklist

- Is the workload genuinely asynchronous (`24h` tolerance)?
- Does every request carry a deterministic `custom_id` (`record_id:schema_version`)?
- Can every stage re-run twice without duplicating rows or spend?
- Is the JSON schema closed with `enums`, explicit nulls, and `additionalProperties: false`?
- Are shared instructions placed *before* per-record descriptions to maximize cache hits?
- Do you validate business rules and distribution drift—not just JSON syntax?
- Are prompt and model versions recorded in a batch manifest?
- Does an expired batch resume only the unfinished `custom_id`s?

## Worked example

````worked
title: Resuming a partially expired 50,000-record batch without double billing

### Problem
The `beauty` category shard submits `50,000` product records at `21:00`. After `24` hours, the Batch API marks the job `expired` with `47,800` records completed and `2,200` unfinished. Resubmitting the entire `50,000`-row shard would pay twice for `47,800` completed items. How do you recover cleanly?

### Given
Manifest `beauty-v3`, `50,000` submitted `custom_id`s, `47,800` results in `beauty-v3.jsonl`, `2,200` uncompleted IDs.

### Find
The idempotent set-difference query that retries only unfinished records.

### Step: Subtract completed `custom_id`s from the shard manifest
Load the completed keys from the output file and subtract them from the original shard ID list:

```python
completed = {row["custom_id"] for row in read_results("beauty-v3.jsonl")}
requested = load_ids("beauty-v3.ids")
unfinished = requested - completed
submit_batch("beauty-v3-retry", [build_request(cid) for cid in sorted(unfinished)])
```

### Step: Upsert completed rows safely
Upsert the `47,800` completed records into the accepted table immediately by `record_id`, then upsert the remaining `2,200` once `beauty-v3-retry` completes.

### Answer
Only `2,200` unfinished requests are resubmitted and re-billed, while the accepted table stays clean at `50,000` unique rows with zero duplicates.

### Takeaway
Completed batch items are already billed when a job expires—deterministic `custom_id`s plus set-subtraction make partial failure recovery cheap and exact.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why do you join Batch API responses back to product records using `custom_id` instead of output file line position?",
      "options": ["Batch files strip JSON newlines", "Batch responses are not guaranteed to return in the same order they were submitted", "`custom_id` compresses output tokens", "Line numbers only work for under 1,000 rows"],
      "answer": 1,
      "why": "Because batch completions finish asynchronously out of order, matching strictly on a deterministic `record_id:schema_version` key prevents silent record mixups."
    },
    {
      "q": "Of 50,000 batch requests, 47,800 complete before the 24-hour window marks the batch `expired`. What should the pipeline resubmit?",
      "options": ["All 50,000 records to ensure consistency", "Only the 2,200 unfinished `custom_id`s missing from completed results", "Zero records — drop failed shards", "Only the first 1,000 records"],
      "answer": 1,
      "why": "Completed batch requests are already billed and valid; set-subtracting completed IDs avoids paying twice and keeps stages idempotent."
    },
    {
      "q": "Why does placing the shared system prompt and enums **before** the product description improve unit economics?",
      "options": ["Smaller prompts always disable dead-letter queues", "An identical leading prefix enables high prompt-cache hit rates across shards", "JSON Schema works only at the start", "Retries become free"],
      "answer": 1,
      "why": "Prompt caches match exact token prefixes; keeping static instructions first lets millions of batch requests reuse cached prefix tokens."
    },
    {
      "q": "After `Validator` passes strict JSON Schema on every row, what catches the failure where `material` silently starts returning `null` for 40% of apparel?",
      "options": ["`additionalProperties: false`", "A per-run distribution check comparing null/label mixes against baseline runs plus a stratified human sample", "Switching from JSONL to CSV", "Increasing batch shard size"],
      "answer": 1,
      "why": "Schema validity allows valid `null`s; distribution monitoring and stratified sampling catch semantic drift before promoting bad enrichments."
    }
  ]
}
```

## Glossary

- **Batch API** — asynchronous bulk endpoint offering ~50% lower cost and separate rate limits with up to 24-hour turnaround.
- **`custom_id`** — caller-supplied deterministic key (`record_id:schema_version`) used to match out-of-order results.
- **Idempotent** — safe to run repeatedly without creating duplicate records or extra charges.
- **Dead letter** — quarantine table or queue holding items that failed validation or exhausted retries.
- **Stratified sample** — review subset drawn proportionally across categories so rare groups are represented.
- **Distribution drift** — unexpected shift in output field mixes or null rates between pipeline runs.
- **Cache read** — reused static prompt prefix billed at a steep discount compared to fresh input tokens.
- **Manifest** — run ledger recording batch IDs, input shards, prompt version, and model version.

## Wrapping up

Batch enrichment is where AI engineering mirrors solid data engineering: idempotent stages, manifests, dead letters, and stratified quality checks. Choose batch pricing when nobody is waiting, enforce closed schemas as your data contract, and verify field accuracy against human labels because valid JSON can still be wrong. A good nightly pipeline should be boring enough to run reliably all year.

Next: apply the design method to an open-ended local workflow—[Case Study: Build Your Own Personal Coding Agent](../tutorials/design-coding-agent.md).

## Sources

- OpenAI, [Batch API](https://platform.openai.com/docs/guides/batch) — 50% discount, separate rate limits, 24-hour window, 50,000 requests and 200 MB per batch, `custom_id` joins, expiration and billing behaviour.
- OpenAI, [Structured model outputs](https://platform.openai.com/docs/guides/structured-outputs) — JSON Schema constraints, required fields, refusals, and validation boundaries.
- Anthropic, [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) — cache reads at a fraction of input cost, prefix ordering, and invalidation rules.
- Sculley et al., [Hidden Technical Debt in Machine Learning Systems](https://papers.nips.cc/paper/2015/hash/86df7dcfd896fcaf2674f757a2463eba-Abstract.html), NeurIPS 2015 — pipeline jungles, configuration debt, and undeclared consumers.
