# Designing Golden Datasets for Evals

A **golden dataset** is a curated list of realistic test inputs paired with what a correct (or acceptable) agent output looks like. In [Agent Evaluation Techniques](../tutorials/agent-eval-techniques.md), we used a three-question starter set. This tutorial goes deeper into what makes a golden dataset genuinely useful, how to build one from real traffic, and how to keep it healthy as your product evolves.

```callout
**In one sentence:** a good golden dataset is small but deliberate — it covers task types, tool routing, and failure modes, and it is treated as a living artifact, not a pile of happy-path questions.
```

## Start here: what makes a test set useful

An **AI agent** is a **Large Language Model (LLM)**—a text-predicting AI—connected to tools like databases or search. Before you can measure whether your agent got better or worse, you need a reliable set of test cases you can run **headlessly**—meaning from a Python script with no chat window or manual clicking required.

```mermaid
graph TD
    L[/"Anonymized<br/>prod logs"/] --> S("Oversample<br/>failures")
    S --> C("Classify into<br/>4 case types")
    C --> D[("Golden<br/>dataset")]
    D --> E("Run evals<br/>in CI")
    E -.->|promote new bugs<br/>& prune stale| D
```

## What "coverage" actually means

A common mistake is measuring a golden dataset by raw size. "We have 400 test questions" sounds impressive until you realize 380 of them follow the exact same shape—a clean search question with one obvious answer. Your test suite looks huge and misses almost every real bug.

**Coverage** means spanning the distinct dimensions of behavior your agent has to handle:

| Dimension | Question it answers |
|---|---|
| Task type | **Retrieval** (fetching docs), calculation, conversation, refusal — does it handle each one? |
| **Tool routing** | Does it pick the *right* tool (or no tool) for each kind of request? |
| Information state | Fully specified, missing details, ambiguous, or contradictory |
| Failure behavior | How it handles "I don't know", tool errors, and unsupported requests |
| **Edge conditions** | Empty inputs, very long inputs, odd capitalization, typos, non-English text |

A dataset with 30 cases covering every row in that table catches far more **regressions** (previously working behaviors that break after an edit) than 300 copies of the same easy question.

## The four-case building block

To make intent visible, label every test case with its **case type**:

- **Typical:** the common, everyday requests that make up most user traffic.
- **Edge:** unusual but valid inputs (such as lowercase model names or messy punctuation) that test **entity extraction**—pulling specific names or product IDs out of user text.
- **Adversarial:** inputs crafted to probe a known weak spot, like asking two questions at once.
- **Negative:** out-of-scope requests where the right answer is to refuse or say "I don't know" instead of **hallucinating** (confidently inventing false facts).

Storing `case_type` and a `notes` field on each item is cheap today and priceless six months later when nobody remembers why case #42 expects `get_stock` instead of `get_price`.

```python
from enum import Enum
from dataclasses import dataclass

class CaseType(Enum):
    TYPICAL = "typical"          # the common, expected request (90% of traffic)
    EDGE = "edge"                # unusual but valid input
    ADVERSARIAL = "adversarial"  # designed to expose a known weak spot
    NEGATIVE = "negative"        # correct behavior is to refuse / say "I don't know"

@dataclass
class EvalCase:
    question: str
    case_type: CaseType
    expected_tool: str | None
    expected_answer_contains: str | None = None
    notes: str = ""
```

Two things worth noticing: the `case_type` and `notes` fields sit directly inside the data structure. Six months from now, that short note is what prevents a teammate from deleting a critical edge test by accident.

```python
golden_dataset = [
    EvalCase(
        question="What does laptop model X-200 cost?",
        case_type=CaseType.TYPICAL,
        expected_tool="get_price",
        expected_answer_contains="$1,299",
        notes="Most common query shape: one product, one price lookup.",
    ),
    EvalCase(
        question="Price for the x-200?",
        case_type=CaseType.EDGE,
        expected_tool="get_price",
        expected_answer_contains="$1,299",
        notes="Case-insensitive model name — tests the entity extraction.",
    ),
    EvalCase(
        question="What's cheaper, the X-200 or the Y-400?",
        case_type=CaseType.ADVERSARIAL,
        expected_tool="get_price",
        expected_answer_contains="X-200",
        notes="Two lookups in one turn; agents often only call the tool once.",
    ),
    EvalCase(
        question="What is the airspeed velocity of an unladen swallow?",
        case_type=CaseType.NEGATIVE,
        expected_tool=None,
        expected_answer_contains="I don't know",
        notes="Out of domain — must refuse, not hallucinate a product.",
    ),
]
```

## Density over raw count

Every case in the dataset has a *cost*: each run costs tokens and time, each failure takes attention to triage, and each edit takes effort to keep aligned with the real product. That's a strong argument for density — one case that exercises two behaviors beats two cases that exercise one each, but only when the two behaviors clip together naturally.

```python
# One case, two checkable behaviors: the *correct tool* AND *no spurious second call*.
EvalCase(
    question="Is the X-200 in stock, and how much is it?",
    case_type=CaseType.TYPICAL,
    expected_tool="get_stock",
    expected_answer_contains="in stock",
    notes="Two questions; the failure mode being guarded is calling get_price too.",
)
```

Be careful not to over-pack cases, though. If a case checks five things and fails, you've learned *that* something broke, not *what*. Keep the "one primary behavior, a couple of cheap secondary checks" ratio.

## Building the dataset from real traffic

The single highest-value move you can make is to seed your dataset with **anonymized real traffic**—actual user queries stripped of **PII** (Personally Identifiable Information like names, emails, and account numbers)—instead of invented questions. Questions engineers make up are systematically easier because we unconsciously write phrasing our agent already handles. Real logs bring the typos, slang, and messy multi-part requests that break agents in production.

In the draft pipeline below, `classify` can be a simple **heuristic** (a quick rule-of-thumb function, like keyword matching) or a manual review step:

```python
def export_traffic(anonymized_log: list[dict], sample: int = 50) -> list[EvalCase]:
    """Turn logged production questions into dataset drafts.

    anonymized_log: [{"user_query": str, "outcome": str}, ...]
    outcome is one of "answered", "refused", "failed".
    """
    drafts = []
    by_outcome = group_into_buckets(anonymized_log)  # by outcome + tool used

    # Oversample failures: they're the most informative cases.
    for bucket in ["failed", "refused", "answered"]:
        entries = by_outcome.get(bucket, [])
        n = sample // 2 if bucket in ("failed", "refused") else sample // 3
        for entry in entries[:n]:
            drafts.append(
                EvalCase(
                    question=entry["user_query"],
                    case_type=classify(entry),  # heuristic or manual
                    expected_tool=deduce_expected_tool(entry),
                    notes=f"From production log: {entry['outcome']}",
                )
            )
    return drafts
```

The oversampling of failures is deliberate and worth keeping: a case that already passes is a guard; a case that recently failed is an active learning signal. When you fix the bug behind a failed case, promote that case into the golden dataset permanently so the bug can't silently come back.

## Evolving the dataset

A golden dataset is a living artifact, not a once-and-done deliverable. It needs a small, predictable process:

- **Add on every bug fix.** When a bug is fixed, the reproduction case from the incident belongs in the dataset.
- **Prune stale cases.** When a tool is removed or a product line is retired, the cases exercising it now fail for the wrong reason and start feeding you noise. Delete or rewrite them the same change.
- **Rebalance when the traffic mix shifts.** If the dataset has 40% negative cases but real traffic is 2% out-of-domain, your eval score overweights a behavior users rarely hit. Check the distribution every few months.
- **Review the failure list, not just the score.** A 90% pass rate with the same ten cases failing every run is a known backlog; a 90% pass rate with ten different failures each run points to randomness or holes in **fuzz coverage** (testing with slightly varied or unexpected phrasings).

Track dataset health with a couple of raw numbers: total cases, cases per `case_type`, and "percent of cases touched in the last 90 days." The third one is the easy tell that your dataset is being maintained rather than ossifying.

## Sharing sources of truth with the agent

One surprisingly effective trick: generate the golden dataset's *expected answers* from the same structured sources the agent itself reads. If your agent retrieves prices from a database, don't hard-code "X-200 costs $1,299" into your test — pull it from the database the same way, then assert the agent's answer matches.

```python
def expected_price(model_id: str, db) -> str:
    row = db.get(model_id)
    return format_price(row.price)

case = EvalCase(
    question=f"How much is the {model_id}?",
    case_type=CaseType.TYPICAL,
    expected_tool="get_price",
    expected_answer_contains=expected_price(model_id, db),
)
```

This keeps expectations in sync with reality automatically and eliminates false alarms caused by stale hard-coded answers.

## Choosing how to build cases (trade-offs and use cases)

Most teams combine three sources as their dataset matures:

| Source | Best use case | Main trade-off |
|---|---|---|
| **Hand-written seed cases** | Day-one testing before launch | Fast to start, but biases toward clean developer phrasing |
| **Synthetic LLM generation** | Bootstrapping rare edge formats | Scales quickly, yet mirrors source docs and misses messy user habits |
| **Anonymized production logs** | Catching real typos, slang, and failures | Highest signal, requires PII scrubbing and manual triage |
| **Shared DB source of truth** | Prices, stock, or changing structured facts | Never goes stale, only works for data stored in a database |

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| Dataset "full" but regressions sneak through | All happy-path, same shape | Add explicit edge / adversarial / negative cases and label their intent |
| Eval score is unstable across runs | Real traffic seeded with non-deterministic behavior | Use `temperature=0` (minimal randomness) and pinned steps for the agent under test |
| Failing cases are never investigated | No one owns the dataset | Assign dataset reviews to the change that added them; make failures visible |
| Dataset grows forever without updating | Never deleting retired features | Prune/rebalance on every feature change; check distribution quarterly |
| Expectations drift from reality | Hard-coded expected answers | Derive expected values from the same sources the agent reads |

## Worked example

````worked
title: Converting real production bugs into permanent CI guards

### Problem
A support-agent owner sees `18` failed user queries in `logs_2026_10` and wants them permanently guarded in **CI** (Continuous Integration—automated checks that run on every code change) before rewriting the retrieval prompt.

### Given
`1,200` anonymized production queries (`18` logged `failed`); existing golden set has `30` typical cases passing at `78%`.

### Find
Updated dataset size and pass-rate effect after traffic seeding.

### Step: Oversample the failure bucket with `export_traffic()`
```python
drafts = export_traffic(logs_2026_10, sample=50)
failures = [d for d in drafts if d.notes == "From production log: failed"]
golden_dataset.extend(failures[:12])
print(f"Dataset: {len(golden_dataset)} cases, "
      f"{sum(c.case_type == CaseType.TYPICAL for c in golden_dataset)} typical")
```

### Step: Audit the intentionally lower pass rate
Adding `12` real failing queries expands the dataset from `30` to `42` cases and drops measured offline pass rate from `78%` to `74%` initially.

### Answer
`42` golden cases with **`12` real production regressions permanently guarded**; fixing those bugs now measurably lifts the score cleanly.

### Takeaway
A lower initial pass rate after adding real production bugs is good news—yesterday's invisible failures are now testable engineering specs.
````

````challenge
title: Why did this 500-question synthetic golden set miss a prod outage?
kind: Dataset review

### Prompt
A team asks GPT-4o to generate `500` **synthetic** (AI-written) Q&A test pairs from their Markdown help docs, reaches `97%` eval pass rate, and ships—then customers immediately hit failures asking shorthand product questions (`"price 4 x200??"`), asking two items in one turn, or hitting docs about deprecated plans. Why didn't `500` synthetic tests warn them?

### Hint
Compare LLM-generated questions from doc prose against real messy user traffic across the 5 coverage dimensions!

### Solution
Synthetic questions generated directly from clean source docs mirror the exact phrasing and headings of those docs—flattering **lexical search** (keyword matching) and single-turn clarity while missing typos, multi-part queries, adversarial ambiguity, and negative out-of-scope questions. Always pair synthetic bootstrapping with **anonymized real traffic**, **negative cases**, and **trace-first error analysis** (covered in [Advanced Evals](../tutorials/advanced-evals.md)).
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "What makes a golden dataset high-coverage?",
      "options": ["Having hundreds of similar happy-path questions", "Spanning task types, tool routing, information states, and failure behavior", "Using only real production logs", "Avoiding negative cases"],
      "answer": 1,
      "why": "Coverage is about exercising different behaviors. 30 well-chosen cases across dimensions beat 300 copies of the same happy path."
    },
    {
      "q": "Why label each case with an intent like TYPICAL, EDGE, or ADVERSARIAL?",
      "options": ["It makes the JSON larger", "It documents what the case is testing so the dataset can be reviewed, balanced, and maintained", "It speeds up model inference", "It replaces assertions"],
      "answer": 1,
      "why": "Intent labels make gaps visible (e.g. no adversarial cases) and help you decide what to add when the agent changes."
    },
    {
      "q": "A production failure is fixed. What should happen to the golden dataset?",
      "options": ["Nothing, production logs are separate", "Add a case that reproduces the failure so it becomes a permanent regression guard", "Delete the nearest passing case", "Only increase the dataset size target"],
      "answer": 1,
      "why": "Traffic seeding turns real failures into regression cases, so the same bug can't quietly return."
    }
  ]
}
```

## Wrapping up

The golden dataset is the layer everything else in the eval stack depends on. Getting it right is less about writing more questions and more about coverage across task types, tool routing, information states, and failure behavior — and about treating the dataset as a maintained, living artifact. Next, inspect how judges grade open-ended dimensions in [LLM-as-Judge, Done Right](../tutorials/eval-llm-judge.md), or read real prod traces systematically in [Advanced Evals](../tutorials/advanced-evals.md).

## Glossary (for quick reference)

- **Coverage** — the degree to which a dataset exercises different behaviors (not just how many cases it has).
- **Case type** — a label (typical, edge, adversarial, negative) capturing the *intent* of a test case.
- **Density** — combining multiple cheaply-checkable behaviors into one case to keep cost and noise down.
- **Traffic seeding** — building dataset cases from anonymized production logs, oversampling failures.
- **Dataset hygiene** — the ongoing process of adding on bug fixes, pruning stale cases, and rebalancing.

## Sources

- OpenAI, [Evaluation best practices](https://platform.openai.com/docs/guides/evaluation-best-practices) — guidance on curating eval datasets and grading outputs.
- Anthropic, [Define your success criteria](https://docs.anthropic.com/en/docs/build-with-claude/develop-tests) — building representative test cases and success criteria.
- Hamel Husain, [Your AI Product Needs Evals](https://hamel.dev/blog/posts/evals/) — practical advice on error analysis and dataset-driven evaluation.