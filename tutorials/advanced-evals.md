# Advanced Evals: Error Analysis, Pairwise Judging & Production Loops

Once you have a golden dataset, an LLM judge, and a CI script, two subtler problems show up: your eval says Model B beat Model A by `+3%` on `40` cases (was that real or luck?), and your offline `92%` pass rate feels disconnected from the bizarre failures real users report on Slack. Closing that gap requires **trace-first error analysis**, **de-biased pairwise judging**, **statistical rigor**, and **live production feedback loops**.

```callout
**In one sentence:** inspect real failure traces to discover what to measure before writing metrics, swap A/B positions when comparing models, check confidence intervals on `pass@k` and `pass^k`, and continuously convert production misses into permanent eval cases.
```

## Step 0: Error analysis before metrics

Most teams invent eval rubrics inside a conference room (*"Let's score helpfulness, empathy, and conciseness 1–5"*), then find those scores stay flat even while users hate the bot. Practitioners fix this by running **open coding on real traces first**:

1. Pull `50–100` recent failures (or random real traces) into a spreadsheet.
2. Read every trace end-to-end and write **one blunt plain-English note** on what actually broke (*"searched archive docs instead of 2026 policy"*, *"invented missing refund code"*, *"returned markdown inside JSON"*).
3. Bucket notes into **5–7 discrete failure modes** (your axial taxonomy) and sort by frequency.
4. Build deterministic checks or targeted binary judges strictly for the top 3 failure modes—not generic fluff scores!

```mermaid
graph LR
    T[("100 Real<br/>Prod Traces")] --> OC("Open Coding:<br/>read & annotate raw bugs")
    OC --> TX("Failure Taxonomy:<br/>top 5 buckets")
    TX --> EV("Custom Binary &<br/>Deterministic Graders")
    EV --> FIX("Fix Prompts,<br/>Tools & Retrieval")
    FIX -.->|measure lift| T
```

---

## Pairwise A/B judging & neutralizing position bias

Asking a judge *"Score this answer 1 to 5"* is noisy across models and versions. When deciding **"Did prompt v2 beat v1?"** or **"Is Qwen-32B better than GPT-4o-mini on our tickets?"**, **pairwise comparison** is far sharper—*provided* you guard against **position bias** and **verbosity bias**.

Research (such as Zheng et al., *MT-Bench*) shows LLM judges disproportionately favor **Option A** (first position) or **the longer reply**, even when content quality is equal or worse.

### Position-swap protocol

Run every `(A, B)` pair **twice**: once as `(first=A, second=B)` and once swapped as `(first=B, second=A)`:

- **Consistent win:** A wins both passes → declare `A` winner.
- **Inconsistent / flip:** Option 1 wins both times regardless of content → record strictly as a **`TIE`** (noise/toss-up), never a fake win!

```python tabs
# Position-debiased pairwise judge with clean tie resolution
def compare_pair(judge_fn, question: str, ans_a: str, ans_b: str) -> str:
    # Each call returns "FIRST", "SECOND", or "TIE"
    forward = judge_fn(question, first=ans_a, second=ans_b)
    swapped = judge_fn(question, first=ans_b, second=ans_a)

    if forward == "FIRST" and swapped == "SECOND":
        return "A"
    if forward == "SECOND" and swapped == "FIRST":
        return "B"
    return "TIE"  # inconsistent flips collapse safely into TIE instead of bias!
```

```python tabs
# Cohen's kappa: measuring judge-vs-human agreement beyond chance luck
def cohens_kappa(human: list[int], judge: list[int]) -> float:
    n = len(human)
    po = sum(h == j for h, j in zip(human, judge)) / n
    p_h1 = sum(human) / n
    p_j1 = sum(judge) / n
    pe = (p_h1 * p_j1) + ((1 - p_h1) * (1 - p_j1))
    return 1.0 if pe == 1 else (po - pe) / (1 - pe)

# Why kappa beats raw % accuracy: on a 95%-pass dataset, a broken judge
# that ALWAYS says "pass" gets 95% raw agreement — yet Cohen's kappa = 0.00!
```

---

## Stochastic agents: `pass@k` vs. `pass^k`, and sample power

Even at `temperature=0`, multi-step agents calling external search tools or LLMs are noisy. Measuring 1 trial per question hides how flaky your agent actually is. Run each task $k$ times (say $k = 5$) and track **two completely different metrics**:

- **`pass@k` (Capability / Coding benchmarks):** Probability that *at least 1 out of $k$ attempts succeeds*. Great when a human or automated test suite picks the winning solution (e.g., generating a unit-tested PR). Formula (if per-trial pass rate is $p$): $1 - (1 - p)^k$.
- **`pass^k` (Production reliability):** Probability that **all $k$ independent runs succeed** ($p^k$). Critical for customer-facing agents where users only give you one shot! If single-run reliability is `80%`, `pass^3` drops to $0.8^3 = \mathbf{51.2\%}$—nearly half of multi-run workflows break!

### Don't celebrate `+3%` on `30` eval cases

Use the interactive power calculator below to see why small golden sets (`N = 30–50`) easily produce `±10%` confidence swings by pure chance:

```playground
{"type": "eval-power"}
```

```callout tip
**Paired tests beat unpaired:** When comparing Candidate vs. Baseline on the *same* fixed questions, track how many individual cases **flipped** (`A failed / B passed` vs. `A passed / B failed`) rather than comparing overall averages alone. McNemar's test on disagreements gives far tighter statistical power with fewer samples!
```

---

## Multi-turn user simulators & production flywheels

Single-turn `(question, answer)` evals miss the most common chatbot failure: **how the agent reacts when a confused user clarifies on turn 3**.

1. **User-Simulator Evals:** Pair a persona prompt (*"You are an impatient customer whose order arrived damaged; refuse store credit on turn 1, accept only after seeing policy clarification on turn 2"*) with an `8`-turn max cap, then grade the complete transcript against a checklist (`refund_offered_cleanly`, `tone_calm`, `did_not_leak_internal_notes`).
2. **Production Trace-to-Golden Flywheel:** Hook silent implicit signals—user clicking **Regenerate**, abandoning mid-flow, human agent escalating, or a guardrail block firing ([LLM Observability](../tutorials/llm-observability.md))—directly into a weekly `triage_queue` that exports anonymized failures straight into your golden dataset.

````worked
title: Detecting an illusory "95% judge agreement" trap

### Problem
A team runs `calibrate_judge()` on `100` production traces where `94` passed and `6` failed. Their new judge reports **`94%` raw agreement** with human labels—so they ship it to CI. Two weeks later, regressions sail straight past the gate. Check why with **Cohen's $\kappa$**.

### Given
$100$ cases: actual `[94 PASS, 6 FAIL]`. Broken judge lazily predicts `PASS` on **every single case** (`[100 PASS, 0 FAIL]`).

### Find
Raw `% agreement` vs. Cohen's $\kappa$ + failure recall.

### Step: Compute raw observed agreement $p_o$
$p_o = 94 / 100 = 0.94$ (`94%`), which looks great at a glance!

### Step: Compute chance agreement $p_e$ and Cohen's $\kappa$
Since $P(\text{human}=\text{PASS}) = 0.94$ and $P(\text{judge}=\text{PASS}) = 1.00$:
$$p_e = 0.94 \times 1.00 + 0.06 \times 0.00 = 0.94 \implies \kappa = \frac{p_o - p_e}{1 - p_e} = \frac{0.94 - 0.94}{0.06} = \mathbf{0.00}.$$

### Answer
**$\kappa = 0.00$** (zero skill beyond a rubber-stamp coin, `0%` recall on real failures).

### Takeaway
Never calibrate a judge on raw `% agreement` alone when classes are skewed—always check **Cohen's $\kappa$ ($\ge 0.75$)** and **True Negative / Failure Recall** separately!
````

````challenge
title: Should you ship this prompt win?
kind: Statistical triage

### Prompt
A team runs a `50`-case eval before and after tweaking their RAG prompt. Baseline scored `39/50` (`78%`), and the new prompt scored `42/50` (`84%`). Should they treat `+6%` as proven victory and delete the old prompt? Notice what happens if you test `78%` vs `84%` at `N = 50` in the `eval-power` calculator above!

### Hint
Check the 95% confidence interval width for `N = 50`, AND think about paired per-case flips vs. overall score!

### Solution
1. **Unpaired CI crosses zero badly:** At `N = 50`, the 95% CI on `84% - 78% = +6%` spans roughly **`[-9.3%, +21.3%]`**—completely indistinguishable from normal noise (achieving 80% power for a `6%` lift needs `~720` samples!).
2. **Next move:** Inspect the **exact flips** (did all 3 gains fix real target failures without breaking previously passing cases?), expand the targeted slice for that failure mode to `150–250` cases, or run a position-swapped pairwise judge across the differing outputs before declaring a win.
````

## Common pitfalls

| Symptom | Root cause | Fix |
|---|---|---|
| Judge says Candidate A beats B `65%` of the time even when identical | Candidate A always placed in slot 1 (position bias) | Swap `(A, B)` and `(B, A)`; mark flips strictly as `TIE` |
| Raw calibration says `94%`, yet broken answers sneak through | Class imbalance hid a rubber-stamp `PASS` judge | Check **Cohen's $\kappa$** + failure-class TPR/TNR |
| Metrics improve offline while support complaints stay flat | Rubric invented top-down instead of reading real traces | Do open-coding error analysis on `50–100` live traces first |
| Team celebrates `+3%` swings on `40` test cases every Friday | Mistaking binomial sampling noise for model lift | Size golden slices properly; inspect paired case flips |
| Agent passes single-shot evals but fails users half the time | Evaluating `pass@1` on fragile multi-turn flows | Measure **`pass^k`** consistency and simulated multi-turn runs |

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "In position-swapped pairwise judging, Candidate A wins when shown `(A, B)`, yet Candidate B wins when shown `(B, A)`. How should you score that pair?",
      "options": ["Award A half a point", "Score it strictly as a `TIE` because position bias drove the flip", "Discard Candidate B", "Raise judge temperature to `1.5`"],
      "answer": 1,
      "why": "Wait-free symmetry checks catch position bias cleanly: if preference reverses when order swaps, the judge cannot reliably tell them apart."
    },
    {
      "q": "Why does an agent with an `85%` single-trial success rate drop to only **`52%` on `pass^4`**?",
      "options": ["`pass^k` measures whether all $k$ independent runs succeed ($0.85^4 \\approx 0.52$), exposing compounding flakiness", "Context windows shrink by `4×`", "Prompt caching expires on run 3", "Cohen's kappa divides by 4"],
      "answer": 0,
      "why": "`pass^k` tracks consistent reliability across $k$ attempts rather than best-of-$k$ luck (`pass@k`)."
    },
    {
      "q": "Why should **open-coding error analysis** happen *before* writing custom judge rubrics?",
      "options": ["To avoid API keys", "Reading 50–100 raw failure traces reveals the concrete bugs actually happening in production instead of grading generic guesses", "To eliminate golden datasets", "To force latency under 10ms"],
      "answer": 1,
      "why": "Every product fails differently; grounding your taxonomy in actual trace failures directs eval effort to real user pain."
    },
    {
      "q": "Why is **Cohen's $\\kappa$** superior to plain `% agreement` when calibrating a binary LLM judge on a dataset that passes 92% of the time?",
      "options": ["Cohen's $\\kappa$ removes chance agreement caused by skewed class ratios, exposing a judge that just predicts PASS on everything", "Raw `% agreement` only works for strings", "Cohen's $\\kappa$ doubles sample size automatically", "Raw agreement ignores true positives"],
      "answer": 0,
      "why": "On imbalanced sets, a trivial constant-PASS judge gets 92% raw agreement while scoring `0.00` on Cohen's kappa."
    }
  ]
}
```

## Wrapping up

Great eval teams don't chase generic numbers—they read traces to discover failure modes, compare models with de-biased pairwise checks, respect confidence intervals, measure **`pass^k`** reliability, and feed live production misses right back into golden datasets.

Next: wire your safety, red-team, and benign-lookalike gates into the same pipeline in [Runtime Guardrails & Red-Teaming](../tutorials/llm-guardrails.md).
