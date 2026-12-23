# Debugging with a Coding Agent

A bug report arrives: "checkout sometimes charges twice." An agent is a tempting response. It can read the code, run commands, edit files, and try again. That is also the danger. An undirected agent will "fix" the symptom by adding retries, catches, or guards until the visible error disappears — and leave the real defect alive.

Debugging with an agent works when you make it follow the same loop a careful engineer follows: reproduce, localize, explain, fix, and prove the fix.

```callout
**In one sentence:** give the agent a reproducible failure, a small scope, and a definition of done — then make it prove the bug existed, explain the cause, and add a regression test before you trust the fix.
```

## The debugging loop

The loop is older than large language models (LLMs). The agent changes the speed, not the order.

```mermaid
graph TD
    R[/"Reproduce<br/>the bug"/] --> M("Minimise<br/>the case")
    M --> H("Form a<br/>hypothesis")
    H --> I("Instrument &amp;<br/>inspect")
    I --> F("Apply the<br/>smallest fix")
    F --> T("Run the<br/>tests")
    T -->|still fails| H
    T -->|passes| G("Add regression<br/>test")
    G --> D[/"Diff +<br/>explanation"/]
```

Three rules keep the loop honest. First, **reproduction** means having a command or test that reliably triggers the failure. Second, **minimisation** means shrinking the failing case down to the smallest input or module. Third, a **regression test** is a test that fails before your fix and passes after, ensuring the bug stays fixed permanently.

If you skip reproduction, you are guessing. If you skip minimisation, you are searching a haystack. If you skip the regression test, you are renting the fix.

## 1. Start with a repro, not a theory

The most valuable thing you can hand an agent is a failing command. In the checkout example below, notice the term **idempotent** (**idempotency** means repeating the same operation produces the same effect as running it once, so a retried request never creates a second charge):

```text
Bug: checkout sometimes creates two charges.

Reproduce:
  pytest tests/test_checkout.py::test_checkout_is_idempotent -q

Observed:
  FAILED - assert 2 == 1  (charge count)

Expected:
  one charge for one checkout request

Constraints:
  - do not weaken the test
  - do not add a broad try/except
  - explain the root cause before changing code
  - show the failing test, then the fix, then the passing test
```

Notice what this brief contains: the symptom, the exact command, the observed output, the expected behaviour, and the constraints. It does not contain a diagnosis. Diagnosis is what you want the agent to earn.

When there is no test yet, ask for one first:

```text
Write a failing test that reproduces this report. Run it and show the failure.
Do not fix the bug until the reproduction is confirmed.
```

A reproduction turns "sometimes charges twice" into an object you can run. It also protects you from the agent's most common failure mode: declaring success because it can no longer see the error.

## 2. Minimise the case

A big failing system is hard to reason about. A small failing case is a bug with nowhere to hide.

Ask the agent to reduce the problem:

- Which single test fails? Run that one, not the whole suite.
- Which input triggers it? Remove unrelated fields.
- Which commit introduced it? Use **`git bisect`** (a Git command that binary-searches past commits to find which change broke the test) when the bug is a regression.
- Which layer owns it? Reproduce below the UI, below **HTTP** (Hypertext Transfer Protocol — the web request layer), and below the framework if possible.

```bash
pytest tests/test_checkout.py::test_checkout_is_idempotent -vv
git bisect start
git bisect bad HEAD
git bisect good v1.4.2
git bisect run pytest tests/test_checkout.py::test_checkout_is_idempotent -q
```

Minimisation is also how you control cost. An agent reading one failing test and one module is cheap and focused. An agent wandering a whole repo is slow and likely to edit the wrong thing.

## 3. Make the agent explain the cause

Before accepting a fix, ask for the causal chain. A real explanation names the state, the transition, and why it produces the observed symptom.

| Weak explanation | Strong explanation |
| --- | --- |
| "The request was retried, so I added a guard." | "`charge()` runs before the **idempotency key** (the unique ID stored to detect duplicate requests) is written. A client retry re-enters the function, sees no stored key, and creates a second charge." |
| "The date parsing was broken." | "`parse_date()` uses local time; on hosts set to UTC-5 the parsed day rolls back one day, so the filter excludes the record." |
| "I fixed the flaky test." | "The **flaky test** (a test that passes and fails intermittently with no code edits) depends on wall-clock time and fails when execution crosses a second boundary; freezing time makes the assertion **deterministic** (identical on every run)." |

The strong version tells you where the bug lives and what would prove it. It also makes a bad fix obvious: if the explanation is "retries happen," adding `sleep()` is not a fix.

A useful prompt:

```text
Before editing, answer:
1. What exact line or state transition causes the failure?
2. Why does it produce the observed symptom?
3. What is the smallest change that fixes the cause?
4. What regression test would fail before and pass after?
```

## 4. Instrument, don't guess

When the cause is unclear, the right move is more evidence, not more edits.

Good **instrumentation** (temporary print logs or assertions added to observe runtime state) is minimal and specific:

```python
print("charge start", order_id, idempotency_key, charge_count(order_id))
```

```bash
pytest tests/test_checkout.py::test_checkout_is_idempotent -vv -s
rg "charge\(" app/payments   # rg (ripgrep) searches code fast
git show -- app/payments/checkout.py
```

Ask the agent to report what it observed:

```text
Add the minimum logging or assertions needed to confirm the hypothesis.
Show the output. Remove temporary instrumentation before the final diff.
```

This keeps the agent in a scientific loop. A hypothesis that survives contact with output is worth fixing. A hypothesis that doesn't is cheap to discard.

## 5. Fix the cause, not the symptom

Symptom fixes are attractive because they make the failing line go away. Common examples:

| Symptom fix | Why it is dangerous | Cause fix |
| --- | --- | --- |
| Catch and ignore the exception | Hides data loss or bad state | Handle the specific error and preserve the **invariant** (a rule that must always hold true, like one charge per order) |
| Add a retry around duplicate charges | Multiplies side effects | Make the operation idempotent |
| Increase a timeout | Masks slowness or a **deadlock** (two tasks waiting on each other forever) | Find the blocking call or **missing index** (a database lookup shortcut) |
| `sleep()` in a test | Flakes return under load | Wait on a condition or freeze time |
| Delete the failing assertion | Makes the suite green | Restore the invariant the assertion protected |

Give the agent a boundary:

```text
Fix the root cause. Do not paper over the symptom with retries,
broader exception handling, sleeps, or deleted assertions.
If the root cause is outside the allowed files, stop and report it.
```

The "allowed files" constraint matters. Debugging sessions sprawl. A one-line bug in payment code is not permission to refactor the whole checkout stack.

## 6. Prove the fix

A fix is not done when the agent says "fixed." It is done when the original failure is gone and the explanation matches the evidence.

Minimum proof:

1. **The original repro passes.**
2. **The relevant nearby tests pass.** Not always the whole world, but enough to catch local regressions.
3. **A regression test exists.** It fails on the old behaviour and passes on the new one.
4. **The diff is small and explainable.** You can point to the line that fixes the cause.

```bash
pytest tests/test_checkout.py::test_checkout_is_idempotent -q   # repro
pytest tests/test_checkout.py -q                                # nearby tests
git diff --stat                                                 # files and line counts changed
```

If the agent fixed the bug by editing the test, treat that as a red flag, not a shortcut. Sometimes the test is wrong — but then the brief should say so, and the explanation should show why the old expectation was incorrect.

## Trade-offs: when to use an agent vs. debug manually

| Situation | Best move | Why |
| --- | --- | --- |
| **Fast local repro and bounded module** | Delegate with a debugging brief | Agent iterates through hypotheses and traces much faster than manual typing |
| **Intermittent production race or missing logs** | Gather evidence manually first | Without a local repro, the agent burns context guessing and adding noisy **shotgun** edits |
| **Security vulnerability or data-loss incident** | Isolate and fix manually; use agent only to search | High blast radius requires full human mental control over every line |

## A debugging brief template

When you want the agent to debug instead of thrash, give it this shape:

```text
Symptom:
  <what is wrong>

Reproduce:
  <exact command>

Observed:
  <actual output / error>

Expected:
  <correct behaviour>

Scope:
  <files or subsystem allowed>

Done when:
  - repro passes
  - root cause explained
  - regression test added
  - no unrelated refactors
```

This is context engineering applied to debugging. The agent does not need your whole repository in its head. It needs the failure, the boundary, and the finish line.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Agent says "fixed" but bug returns later | No reproduction or no regression test | Require a failing test first |
| Large diff, unclear why it works | **Shotgun debugging** (many speculative edits at once) | Limit scope; ask for root cause before edits |
| Bug disappears after a broad `except` | Symptom masked | Forbid catch-all handling; assert on the invariant |
| Flaky test "fixed" with sleep | Timing cause not addressed | Wait on condition, freeze time, or control concurrency |
| Agent edits unrelated files | Scope too wide | Name allowed files and require a small diff |
| Fix works only for the sample input | Overfitted patch | Add boundary cases to the repro |
| Long debugging session gets worse | Context rot | Restart with the repro, hypothesis, and current diff |

## A checklist

- Do you have a failing command or a failing test?
- Can the agent reproduce it locally?
- Is the case minimised to one input, test, or subsystem?
- Did the agent explain the root cause before the final fix?
- Is the fix smaller than the bug story?
- Did you add or keep a regression test?
- Does the diff avoid unrelated refactors and swallowed errors?
- Can you explain why the bug happened and why this change prevents it?

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "What should you give a coding agent first when asking it to debug?",
      "options": ["A vague description of the symptom", "A reproducible failing command and the expected behaviour", "Permission to refactor anything", "Only the production logs"],
      "answer": 1,
      "why": "A repro turns the bug into something the agent can run and verify. Without it, the agent is guessing and may fake success."
    },
    {
      "q": "The agent fixes a flaky test by adding `sleep(2)`. What is the problem?",
      "options": ["Sleeps are always illegal in Python", "It masks the timing issue instead of fixing the cause", "It makes the test too fast", "It changes the assertion"],
      "answer": 1,
      "why": "A sleep can hide a race or time dependency until load or timing changes again. The fix should control the condition, not wait blindly."
    },
    {
      "q": "When is a debugging change ready to trust?",
      "options": ["When the agent explains the fix confidently", "When the repro passes, a regression test exists, and the diff matches the root cause", "When the whole file was cleaned up", "When the error message disappears once"],
      "answer": 1,
      "why": "Confidence is not evidence. You want a passing repro, a regression test, and a small diff that addresses the explained cause."
    }
  ]
}
```

## Worked example

````worked
title: The double-charge "fix"

### Problem
A checkout endpoint sometimes charges a customer twice when the client retries. An agent proposes adding `try/except` around the charge call so the error goes away.

### Given
- Bug report: duplicate charges on retry
- Failing repro: `pytest tests/test_checkout.py::test_checkout_is_idempotent -q`
- Observed: `assert 2 == 1`
- Suspected file: `app/payments/checkout.py`

### Find
The root cause and a fix that is safe to merge.

### Step: Reproduce the failure
Run the smallest failing case:

```bash
pytest tests/test_checkout.py::test_checkout_is_idempotent -vv
```

The test sends the same checkout request twice with the same idempotency key and expects one charge record.

### Step: Localise the cause
Inspect the checkout path:

```text
charge() creates a charge row
then save_idempotency_key() stores the key
```

If the process crashes or the client retries before the key is stored, the second request sees no key and charges again.

### Step: Reject the symptom fix
Wrapping the second charge in `try/except Exception: pass` would hide the error but can also hide real payment failures. It does not enforce the one-charge invariant.

### Step: Fix the invariant
Write the idempotency record first (or in the same transaction) and treat an existing key as a completed request:

```python
def checkout(order_id: str, idempotency_key: str) -> str:
    if payments.idempotency_exists(idempotency_key):
        return payments.charge_id_for(idempotency_key)

    payments.begin()
    payments.save_idempotency_key(idempotency_key, order_id)
    charge_id = payments.charge(order_id)
    payments.attach_charge(idempotency_key, charge_id)
    payments.commit()
    return charge_id
```

### Step: Prove it
```bash
pytest tests/test_checkout.py::test_checkout_is_idempotent -q
pytest tests/test_checkout.py -q
```

The repro passes, nearby checkout tests pass, and the diff is limited to the idempotency path.

### Answer
The root cause was ordering: the charge happened before the idempotency key was durable. The safe fix is to make the operation idempotent by recording and checking the key as part of the charge transaction.

### Takeaway
When an agent suggests "just catch it," ask what invariant is being protected. Debugging is not making the error disappear; it is making the wrong state impossible.
````

## Glossary

- **Reproduction** — a command or test that reliably triggers the bug.
- **Minimisation** — reducing a failing case to the smallest input or scope that still fails.
- **Root cause** — the state transition or logic error that produces the symptom.
- **Instrumentation** — temporary logs, assertions, or traces added to observe behaviour.
- **Regression test** — a test that fails before the fix and passes after, preventing the bug from returning.
- **Symptom fix** — a change that hides the visible failure without protecting the underlying invariant.
- **Shotgun debugging** — making many speculative edits instead of following evidence.
- **Idempotency** — the property that repeating the same operation has the same effect as doing it once.

## Wrapping up

A coding agent is useful in debugging when it is constrained by evidence: a repro, a hypothesis, a small diff, and a regression test. Without those constraints it will optimise for the appearance of success. With them, it becomes a fast assistant for the oldest engineering loop there is.

Next: [MCP for Coding Agents](../tutorials/mcp-coding-agents.md) — giving the agent access to the systems where the work actually lives.

## Sources

- Andreas Zeller, [Why Programs Fail](https://www.whyprogramsfail.com/) — systematic debugging: reproduce, simplify, track, and understand the cause.
- Brian W. Kernighan and Rob Pike, *The Practice of Programming* (Addison-Wesley, 1999) — practical debugging discipline and reasoning from evidence.
- Simon Willison, [Vibe engineering](https://simonwillison.net/2025/Oct/7/vibe-engineering/) — why AI-assisted coding still requires human review, tests, and ownership.
- Anthropic, [Claude Code best practices](https://www.anthropic.com/engineering/claude-code-best-practices) — giving agents verifiable feedback loops and clear constraints.
