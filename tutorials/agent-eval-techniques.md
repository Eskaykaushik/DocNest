# Agent Evaluation Techniques

An **AI agent** is software powered by a **Large Language Model (LLM)**—a text-predicting AI—connected to external tools like a database lookup or calculator. Building an agent (for instance, using [LangChain](../tutorials/langchain.md) or LangGraph) is only half the problem. The other half—often the harder half—is knowing whether it actually works, and whether a change you made improved it or broke something. This process is called **evaluation**, or **evals** for short.

Evaluating agents is different from testing traditional software. Traditional code is **deterministic**: the same input produces the exact same output every time, so a simple `assert answer == expected` works. LLM-based agents are **non-deterministic**: they rephrase answers each run, may call tools in different orders, and can be "close to right" in ways exact equality misses.

```callout
**In one sentence:** an agent eval is a repeatable check — a fixed input, an observable outcome (tool call, answer, or both), and a pass/fail rule — so a prompt or model change becomes a number, not a feeling.
```

## Start here: how automated agent testing works

Think of an evaluation suite like unit tests adapted for AI. You do not need any prior testing or evaluation background to follow this tutorial—only basic Python familiarity and a simple mental model of three pieces:

- **Your agent:** a function that takes a user question, optionally calls Python **tools** (like `get_price`), and returns an answer.
- **An API (Application Programming Interface):** the web endpoint your code calls to run an LLM or send test results.
- **A trace:** a step-by-step log recording which tools the agent called and what each tool returned before the final answer.

```mermaid
graph TD
    G[("Golden<br/>dataset")] --> R("Run agent &<br/>capture trace")
    R --> D{"Deterministic<br/>checks"}
    D -->|substring + tool| S["Fast pass/fail<br/>score"]
    R --> J(("LLM-as-judge<br/>for open text"))
    J --> S
    S --> RP[/"Regression<br/>report"/]
```

## Why "just look at the output" doesn't scale

When you first build an agent, it is natural to ask a question, read the reply, and think, "yes, that looks right." That works for one or two examples, but breaks down once you have 20–30 test cases. Re-reading every reply after every prompt edit is slow, and humans start skimming—which is when **regressions** (bugs where behavior that used to work quietly breaks) slip into production.

The goal of evaluation is to make checking **repeatable and automatic**. That way, every time you edit a prompt, swap a model, or rewrite a tool, you get an immediate before-and-after number instead of guessing.

## Technique 1: Golden datasets

A golden dataset is a curated list of realistic inputs paired with what a *correct* (or acceptable) output looks like. This is the foundation everything else builds on.

```python
golden_dataset = [
    {
        "question": "How much does a gizmo cost?",
        "expected_tool_call": "get_price",
        "expected_answer_contains": "$8.75",
    },
    {
        "question": "Is the gadget in stock?",
        "expected_tool_call": "get_stock",
        "expected_answer_contains": "0 units",
    },
    {
        "question": "What's the capital of France?",
        "expected_tool_call": None,  # this shouldn't need a tool at all
        "expected_answer_contains": "Paris",
    },
]
```

Notice the third example: a good golden dataset doesn't only test "does the agent get the right answer" — it also tests "does the agent correctly decide *not* to call a tool" when one isn't needed. This is a very common failure mode: agents that call tools too eagerly, even for questions they could answer directly.

Building a genuinely useful golden dataset means covering more than the happy path:

- **Typical cases** — the everyday questions you expect most often
- **Edge cases** — ambiguous phrasing, missing information, or unusual inputs
- **Adversarial cases** — inputs crafted to trick the agent into calling the wrong tool or **hallucinating** (confidently inventing false facts)
- **Negative cases** — questions where the *correct* behavior is to say "I don't know" or ask a clarifying question, rather than guess

## Technique 2: Exact-match and containment checks

The simplest automated check: does the output contain what it should?

```python
def check_contains(actual_answer: str, expected_substring: str) -> bool:
    return expected_substring.lower() in actual_answer.lower()

def run_eval(agent, golden_dataset: list[dict]) -> float:
    passed = 0
    for case in golden_dataset:
        result = agent.run(case["question"])
        if check_contains(result, case["expected_answer_contains"]):
            passed += 1
        else:
            print(f"FAILED: {case['question']}")
            print(f"  Expected to contain: {case['expected_answer_contains']}")
            print(f"  Got: {result}")
    return passed / len(golden_dataset)

accuracy = run_eval(agent, golden_dataset)
print(f"Accuracy: {accuracy:.0%}")
```

This is intentionally simple — it just checks whether an expected substring shows up in the response. It won't catch every kind of failure (an answer can technically contain the right substring while being wrong in other ways), but it's fast, free (no extra API calls), and catches a surprising number of real regressions. Always start here before reaching for anything fancier.

## Technique 3: Checking tool-call behavior, not just final answers

For agents specifically (as opposed to plain LLM calls), *how* the agent arrived at an answer matters as much as the answer itself. An agent that gets the right final answer by calling the wrong tool, or by guessing instead of calling a tool at all, is not actually working correctly — it just got lucky on that particular question.

```python
def check_tool_usage(agent_trace: list[str], expected_tool: str | None) -> bool:
    tools_called = [step for step in agent_trace if step.startswith("tool_call:")]
    if expected_tool is None:
        return len(tools_called) == 0
    return any(expected_tool in step for step in tools_called)
```

This assumes your agent framework exposes a **trace**—a structured step-by-step log of what it did internally (similar to LangChain's `verbose=True` output, but stored as a Python list you can inspect in code).

Checking tool usage catches a sneaky bug: an agent that happens to guess an answer from training memory and skips calling the tool that holds live data. Even if the reply looks right on one test question, the agent is failing at **grounding**—basing its answer on verified retrieved facts rather than guessing.

## Technique 4: LLM-as-judge

Substring matching breaks down for open-ended questions where there's no single "correct" phrasing — for example, "Summarize this document" or "Explain why the gadget is out of stock." For these, a common technique is to use a *second* LLM call to judge the quality of the first agent's output.

```python
def llm_judge(question: str, answer: str, criteria: str) -> bool:
    judge_prompt = f"""
    Question: {question}
    Answer: {answer}
    Criteria: {criteria}

    Does the answer meet the criteria? Reply with only "yes" or "no".
    """
    result = llm.invoke(judge_prompt)
    return "yes" in result.content.lower()

is_good = llm_judge(
    question="Why is the gadget out of stock?",
    answer=result,
    criteria="The answer should mention that stock is 0 units and not make up a reason that wasn't in the data.",
)
```

This technique is powerful because it can evaluate things substring-matching simply can't — tone, completeness, whether the agent made something up. But it comes with real caveats worth being explicit about:

- **It costs an extra API call per evaluation**, which adds up if you're running hundreds of test cases regularly.
- **The judge itself can be wrong or inconsistent.** Treat **LLM-as-judge** (using a second LLM to grade the first model's output) as a strong signal, not absolute truth—spot-check its verdicts against your own reading periodically.
- **Vague criteria produce vague judgments.** Just like writing a clear Python **docstring** (the short description inside a tool function telling the agent when to call it), writing specific, checkable `criteria` makes the judge far more reliable.

## Choosing the right check (trade-offs and use cases)

Different checks fit different test cases. Use the cheapest deterministic check that catches the failure, and save LLM-as-judge for open-ended prose:

| Technique | Cost & speed | Best use case | When to skip |
|---|---|---|---|
| **Substring / exact check** | Free, instant | Verifying numbers, IDs, or keywords (`"$8.75"`) | Open-ended summaries where wording legitimately varies |
| **Tool-call trace check** | Free, instant | Confirming the right tool ran (or no tool ran) | Pure text-only prompts with no tools |
| **LLM-as-judge** | Slow, costs an API call | Checking tone, completeness, or faithfulness | Facts you can verify with a simple string or database check |

## Technique 5: Regression testing across changes

The real payoff of all of the above comes when you combine them into a single pipeline you re-run every time you change something — a new prompt, a new tool, a different model version.

```python
def full_eval_report(agent, golden_dataset: list[dict]) -> dict:
    answer_accuracy = run_eval(agent, golden_dataset)
    # tool_accuracy would use check_tool_usage across the dataset, following the same pattern
    return {
        "answer_accuracy": answer_accuracy,
        "total_cases": len(golden_dataset),
    }

before = full_eval_report(agent, golden_dataset)
# ... make a change to your agent, e.g. edit a tool's docstring ...
after = full_eval_report(agent, golden_dataset)

print(f"Before: {before['answer_accuracy']:.0%}")
print(f"After:  {after['answer_accuracy']:.0%}")
```

Running this before and after every meaningful change turns "I think this prompt tweak helped" into "this prompt tweak took accuracy from 78% to 85%, but dropped tool-call correctness by two cases — worth checking why before shipping it." That shift, from gut feeling to measurement, is the entire point of building an eval pipeline in the first place.

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| Eval accuracy looks great but the agent still fails in real use | Golden dataset only covers happy-path questions | Add edge cases, adversarial cases, and "should say I don't know" cases |
| Eval results are different every run, even with no code changes | Model **temperature** (randomness setting) is above `0` | Set `temperature=0` specifically for the agent during evals |
| LLM-as-judge gives inconsistent verdicts on the same answer | Judging criteria is too vague or subjective | Rewrite criteria as a specific, checkable statement |
| Substring check fails even though the answer is clearly correct | Expected phrasing was too rigid (e.g. expecting "$8.75" but agent wrote "eight dollars and seventy-five cents") | Loosen the check, or use LLM-as-judge for cases where phrasing legitimately varies |
| Eval pipeline takes too long to run regularly | Every case uses a slow LLM-as-judge call | Reserve LLM-as-judge for genuinely open-ended cases; use substring/tool checks for the rest |

## Worked example

````worked
title: Catching a silent tool regression after editing a docstring

### Problem
A gadget-shop engineer rewrites the `get_price` tool **docstring** (the tool description shown to the agent), reruns the three-case `golden_dataset`, and sees every expected substring still present in the answers. Did the edit actually pass?

### Given
The 3-case `golden_dataset`; after the edit, `"What's the capital of France?"` still answers `"Paris"` but its trace now contains `tool_call:get_price`.

### Find
Containment accuracy vs. tool-call accuracy after the docstring change.

### Step: Run the trace-level tool check across all 3 cases
```python
def tool_accuracy(cases, run_case) -> float:
    correct = 0
    for case in cases:
        answer, trace = run_case(case["question"])
        correct += check_tool_usage(trace, case["expected_tool_call"])
    return correct / len(cases)

print(f"Tool accuracy: {tool_accuracy(golden_dataset, run_with_trace):.0%}")
```

### Answer
Containment accuracy stays **3/3 (100%)**, while tool-call accuracy drops from **3/3 (100%) to 2/3 (67%)**—the no-tool case regressed.

### Takeaway
A containment-only eval would have reported 100% and shipped the extra tool call; checking the trace exposes behavioral regressions that final answers hide.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does manual 'look at the output' testing break down as an agent grows?",
      "options": ["LLMs cannot be tested", "It is slow, easy to skip cases, and gives no comparable number across changes", "It only works for Python agents", "Golden datasets are required by law"],
      "answer": 1,
      "why": "Manual spot checks don't scale to dozens of cases and don't produce a repeatable score you can compare before and after a change."
    },
    {
      "q": "An agent answers 'The gizmo costs $8.75.' but never calls get_price. A final-answer-only check would...",
      "options": ["Catch the problem", "Miss it, because the answer looks right while the behavior was wrong", "Fail with a tool error", "Force a retry"],
      "answer": 1,
      "why": "Evaluating only the final answer can reward a lucky guess or hallucination. Tool-call checks verify the agent took the right path."
    },
    {
      "q": "When is LLM-as-judge a better fit than an exact string match?",
      "options": ["When the answer must contain an exact price", "When you need to grade qualities like tone, completeness, or faithfulness", "When you want zero cost", "When the output is a tool name"],
      "answer": 1,
      "why": "Exact/containment checks are cheap and deterministic for structured facts; a judge is useful for subjective or semantic qualities that strings can't capture."
    }
  ]
}
```

## Glossary (for quick reference)

- **Golden dataset** — a curated set of test inputs with known-correct (or acceptable) expected outputs.
- **Substring/containment check** — a simple automated check for whether expected text appears in the output.
- **Tool-call check** — verifying an agent used the correct tool (or no tool), not just that its final answer was right.
- **LLM-as-judge** — using a second LLM call to evaluate the quality of an agent's output against stated criteria.
- **Regression testing** — re-running your evaluation pipeline after every change to catch unintended drops in quality.

## Wrapping up

You now have a layered approach to evaluation: golden datasets as the foundation, cheap substring and tool-usage checks for fast automated signal, and LLM-as-judge for the open-ended cases those simpler checks can't cover. A good next step is to take the golden dataset from this tutorial, run it against an agent from the [LangChain tutorial](../tutorials/langchain.md), and deliberately introduce a vague tool docstring to watch your eval accuracy drop—then fix it and watch the numbers recover.

## Sources

- OpenAI, [Evaluation best practices](https://platform.openai.com/docs/guides/evaluation-best-practices) — practical guidance on building evals, graders, and eval-driven iteration.
- Anthropic, [Define your success criteria](https://docs.anthropic.com/en/docs/build-with-claude/develop-tests) — building test cases and evaluations for LLM applications.
- Hamel Husain, [Your AI Product Needs Evals](https://hamel.dev/blog/posts/evals/) — a practitioner framework for error analysis, evals, and iteration.