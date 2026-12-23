# Hallucinations & Reliability: Grounding, Abstention & Verification

A model tells your customer, with total poise and clean **JSON** (structured data) grammar, that your refund window is 60 days when your policy says 14. Nobody tripped a syntax error. **Latency** (wait time) was 400ms. That quiet confidence is why **hallucination**—producing statements that sound statistically plausible while contradicting truth or provided sources—is the central reliability bug of LLM systems.

```callout
**In one sentence:** next-token predictors optimize fluency over truth, so stopping hallucinations requires engineering **three layers**—grounded inputs, explicit abstention contracts, and deterministic/model verification before the user sees the answer.
```

## Fundamentals: why models invent things & key terms

Before picking defenses, five plain-English concepts define how reliability controls work:

- **Next-token predictor & pretraining weights:** an LLM is trained to predict the next sub-word chunk (**token**) from billions of training examples baked into its **pretraining weights** (frozen parameter memory). It optimizes for plausible phrasing, not database factuality.
- **Grounding & RAG:** **grounding** anchors answers in verified source documents or live tool results passed directly into the prompt—typically via **RAG (Retrieval-Augmented Generation)**, fetching the **`top-k`** (`k` closest) passages instead of trusting memory.
- **Abstention:** designing your prompt and output format so the model explicitly reports *"I don't know"* or `null` when evidence is missing.
- **Temperature ($T$):** a decoding knob (`0` to `1+`) controlling sampling randomness; higher values flatten word probabilities (**logits**), increasing factual errors.
- **NLI (Natural Language Inference):** checking whether a source passage logically proves (**entails**), contradicts, or ignores a specific claim.

## Two fundamentally different kinds of hallucination

Most teams lump every wrong answer under "hallucination," then pick the wrong fix. Separate the two failure modes cleanly first:

| Type | What happened | Typical cause | Primary fix |
|---|---|---|---|
| **Extrinsic (Parametric confabulation)** | Model guessed from frozen/blurry pretraining weights ("Ticket count was 42", fake URLs, nonexistent library APIs) | Prompt asked for private, post-cutoff, or ultra-rare facts without retrieval/tools | **RAG**, tool lookups, pinning library versions |
| **Intrinsic (Context unfaithfulness)** | Source document *was* in context ("14 days"), yet answer changed it, fused two passages wrongly, or missed `"not"` | Overstuffed context ("lost in the middle"), ambiguous prompt, or pressure to be helpful | Smaller top-$k$ chunks, **verbatim quote citations**, lower $T$, NLI/faithfulness gate |

```callout pitfall
**Why "Don't hallucinate!" in a system prompt barely works:** The model doesn't know *when* it is guessing—confident errors and true statements both have smooth, high-probability token continuations. You must change what information is present and how claims are checked, not scold the model harder.
```

---

## Why next-token predictors hallucinate even when tuned

Three structural forces push an LLM toward inventing details:

1. **Pretraining rewards fluency, not epistemic humility.** On the internet, incomplete answers like `"I don't know which paper you mean"` are rarer than fluent completions.
2. **RLHF / helpfulness bias penalizes saying "I don't know."** During **RLHF (Reinforcement Learning from Human Feedback)**, human raters reward polite, complete replies—accidentally teaching models to stretch partial hints into confident guesses unless explicitly trained to abstain.
3. **Decoding commitment cannot backtrack.** During **decoding** (picking output tokens one at a time, as seen in [LLM Inference Internals](../tutorials/llm-inference-internals.md)), once a token like `" 1998"` is sampled early in a sentence, every subsequent token conditions on `" 1998"` being true and invents supporting details around it.

---

## The four engineering defenses that actually cut hallucinations

```mermaid
graph TD
    Q[/"User Query"/] --> R("1. Grounding:<br/>RAG + Tools")
    R --> A{"2. Evidence<br/>sufficient?"}
    A -->|"no"| AB[/"Abstain cleanly:<br/>'Not in docs'"/]
    A -->|"yes"| G("3. Generate with<br/>Verbatim Quote IDs")
    G --> V{"4. Verify:<br/>Deterministic + Claim NLI"}
    V -->|"supported"| O[/"Deliver Answer"/]
    V -->|"unsupported claim"| F["Strip, Regenerate,<br/>or Escalate"]
```

### Defense 1: Grounded Inputs (RAG + Tool Calls)
Never rely on weights for volatile, private, or exact-number facts. Pass authoritative records into context via [RAG](../tutorials/rag.md) or [Function Calling](../tutorials/function-calling.md), and keep chunks focused (`top-k = 3–5`) so evidence isn't drowned out by noisy distractors.

### Defense 2: Quote-First Generation + Verified Citations
Instead of asking *"Answer the question from the docs"*, force the model to **extract verbatim evidence strings and chunk IDs *before* writing the final claim**. Checking whether an exact substring `quote` exists in `chunks[chunk_id]` is **deterministic, free (`0` LLM cost), and instantaneous**!

### Defense 3: Calibrated Abstention ("Allow `I don't know`")
Give the model an explicit escape hatch in your prompt and schema (`"answerable": bool`, `"missing_info": str | None`) alongside 1–2 **negative few-shot examples** demonstrating abstention when context doesn't match. Measure this in evals via **unanswerable recall**—the fraction of unanswerable test questions on which the bot properly abstains instead of guessing (see [Evaluating RAG Systems](../tutorials/evaluating-rag.md)).

### Defense 4: Independent Post-Generation Verification
Verify high-stakes answers before returning them:
- **Deterministic checks:** verify URLs, **SQL** (database query) syntax/tables, **regex** (exact pattern) IDs, arithmetic (`sum == total`), and exact quoted substrings in Python.
- **Claim-level NLI / LLM-Judge:** use a dedicated verification pass (**LLM-as-Judge** or an NLI classifier) to decompose the draft into atomic claims and check whether the retrieved context **entails** every claim (the **Faithfulness** metric).

### Quote-verified grounded extraction in code

```python tabs
# OpenAI: force chunk_id + verbatim quote + deterministic substring verification
from pydantic import BaseModel
from openai import OpenAI

class GroundedClaim(BaseModel):
    chunk_id: str
    verbatim_quote: str
    claim: str

class GroundedAnswer(BaseModel):
    answerable: bool
    claims: list[GroundedClaim]
    final_answer: str | None

def verify_answer(ans: GroundedAnswer, chunk_map: dict[str, str]) -> tuple[bool, list[str]]:
    if not ans.answerable:
        return True, []
    errors = []
    for item in ans.claims:
        source = chunk_map.get(item.chunk_id, "")
        if item.verbatim_quote not in source:
            errors.append(f"Unverified quote for {item.chunk_id}: {item.verbatim_quote!r}")
    return len(errors) == 0, errors

# Every quote is checked cleanly in O(1) Python without trusting the model's self-report.
```

```python tabs
# Anthropic / Generic NLI prompt: claim decomposition + entailment verification
VERIFY_PROMPT = """Given SOURCE and ANSWER, list every factual claim in ANSWER.
Label each strictly as SUPPORTED (explicitly stated in SOURCE) or UNSUPPORTED (added, extrapolated, or contradicted).
If any claim is UNSUPPORTED, output {"faithful": false, "bad_claims": [...]}; else {"faithful": true, "bad_claims": []}."""

# Route failures to fallback ("I couldn't confirm that from our documentation.") or regenerate.
```

````worked
title: Debugging a confident hallucination despite good retrieval

### Problem
A customer asks: *"Does the Pro plan include HIPAA BAA coverage and 24/7 phone support?"* Retrieval finds the exact pricing chunk: *"Pro plan ($49/mo) includes SAML SSO and email support. HIPAA BAA and 24/7 phone support require Enterprise."* Yet the model replies: *"Yes, Pro includes HIPAA BAA and priority phone support."* Why, and what fixes it?

### Given
Correct chunk was retrieved (`Context Recall = 1.0`), `temperature = 0.7`, system prompt only says `"Be helpful and answer concisely."`

### Find
Why intrinsic context distortion occurred and the minimal fix.

### Step: Helpful bias + temperature overrode "require Enterprise"
With `temperature = 0.7` and a generic `"Be helpful"` instruction, `"Yes, Pro includes..."` matched the positive phrasing of the user's question and blended adjacent tier nouns (`Pro`, `HIPAA`, `phone support`).

### Step: Add verbatim quote extraction + deterministic substring verification
Require `{"answerable": true, "claims": [{"verbatim_quote": "HIPAA BAA and 24/7 phone support require Enterprise", "claim": "Pro does not include HIPAA BAA or 24/7 phone support"}], ...}` at `temperature = 0`.

### Answer
Lower `temperature` to `0`, require **verbatim quote + chunk ID per claim**, and verify the quote literally exists in the retrieved chunk.

### Takeaway
High retrieval recall alone does not guarantee faithful answers—separate retrieval failure from grounding failure and enforce quote verification.
````

````challenge
title: Audit this "anti-hallucination" prompt
kind: Find the flaws

### Prompt
A developer adds these three rules to stop their medical FAQ bot from hallucinating:
1. `"IMPORTANT: Never ever hallucinate or make things up! Your life depends on accuracy!"`
2. `"Always give the user a complete, helpful answer so they don't leave confused."`
3. Sets `temperature = 0.8` so replies sound natural and empathetic.

Spot the two contradictions that actually **increase** hallucinations.

### Hint
Look at rule #2 when a question goes outside the retrieved medical docs, and check what `temperature = 0.8` does to factual edge tokens.

### Solution
1. **Rule #2 directly creates hallucinations:** Ordering the model to *always* provide a complete answer punishes abstention—when the retrieved context lacks the answer, the model invents filler to obey "always answer." Replace it with an explicit instruction + few-shot example showing how to reply *"I don't have verified information on that."*
2. **`temperature = 0.8` adds unnecessary sampling noise** on factual claims, flattening logits between true numbers/entities and plausible alternatives. Drop to `temperature = 0` (`0–0.2`) and rely on system style prompts for warmth rather than high sampling variance.
3. **Bonus fix:** Rule #1 ("never hallucinate") has zero verification teeth—pair it with quote-IDs or a post-check.
````

## Choosing your reliability stack (trade-offs)

Every verification layer trades latency and token spend against hallucination risk:

- **Always enable (zero extra cost):** low temperature (`0–0.2`), tight `top-k` grounding, explicit abstention schemas, and deterministic Python quote/regex/arithmetic checks.
- **Add selectively (extra latency & cost):** synchronous NLI or LLM-Judge gating before returning a reply is worth the `+300–800ms` wait only in high-stakes domains (medical, legal, financial actions); for general support bots, run NLI/Faithfulness asynchronously on sampled traffic and offline evals.

## Common pitfalls

| Symptom | Root cause | Fix |
|---|---|---|
| Fake URLs, case numbers, or package names | Model predicting likely-looking strings from pretraining patterns | Verify IDs/URLs against real index or force `quote in source` check |
| Model answers questions completely absent from retrieved docs | No negative/abstention training examples + `"always be helpful"` prompt | Add `"answerable": bool` contract + unanswerable test cases to evals |
| Answer contradicts a chunk sitting at position 4 of 10 | Long/noisy context causing intrinsic distortion | Reduce `top_k`, add reranking, put top evidence first & last |
| Citations `[1]` look real but point to unrelated text | Unchecked numeric citations | Require verbatim quotes and assert substring match in code |
| Metrics claim 95% accuracy while hallucinations slip into prod | Measuring only answer relevance instead of claim faithfulness | Track `Faithfulness` (`supported_claims / total_claims`) separately |

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "What distinguishes an **intrinsic** hallucination from an **extrinsic** hallucination in a RAG app?",
      "options": ["Intrinsic happens at `temperature=0`; extrinsic happens at `temperature=1`", "Intrinsic contradicts or distorts evidence already inside the prompt context, while extrinsic invents claims missing from the context altogether", "Intrinsic only affects Python code", "They are different words for JSON syntax errors"],
      "answer": 1,
      "why": "Extrinsic hallucinations occur when retrieval misses or the model falls back to parametric memory; intrinsic hallucinations happen when the right text *is* in context yet the model misreads or alters it."
    },
    {
      "q": "Why does simply appending `'CRITICAL: Do not hallucinate!'` to a system prompt fail as a sole safeguard?",
      "options": ["The model cannot internally run an independent fact-check on its own generated probabilities, especially if forced to always answer", "System prompts cannot contain exclamation marks", "It increases token pricing by `10×`", "Prompt caching strips warnings automatically"],
      "answer": 0,
      "why": "Language models predict probable continuations rather than verifying truth; effective defense requires grounded inputs, explicit abstention rules, and external/deterministic checks."
    },
    {
      "q": "Why is forcing the model to output `{chunk_id, verbatim_quote}` alongside each claim one of the highest-ROI grounding checks?",
      "options": ["It increases temperature dynamically", "Your application code can verify `verbatim_quote in chunks[chunk_id]` deterministically in microseconds for free", "It trains a LoRA adapter automatically", "It removes the need for retrieval"],
      "answer": 1,
      "why": "Checking exact substring presence in the cited source chunk catches fabricated citations deterministically with zero extra LLM judge calls."
    },
    {
      "q": "What should you measure separately alongside standard positive Q&A pairs in your golden eval to catch hallucination risk?",
      "options": ["Negative / unanswerable queries verifying the system cleanly abstains (`should_answer = false`)", "Average sentence character count", "Total number of system prompt lines", "GPU fan speed"],
      "answer": 0,
      "why": "Testing unanswerable queries directly exposes whether helpfulness bias forces the system to confabulate instead of saying 'I don't know.'"
    }
  ]
}
```

## Wrapping up

You cannot wish hallucinations away with stricter adjectives—you engineer them down: **ground** claims in tight retrieved chunks or tools, enforce **explicit abstention**, verify **verbatim quotes** deterministically in code, and gate releases on **faithfulness + unanswerable evals**.

Next: build the evaluation pipeline that catches grounding regressions automatically in [Evaluating RAG Systems](../tutorials/evaluating-rag.md) and [LLM-as-Judge, Done Right](../tutorials/eval-llm-judge.md).
