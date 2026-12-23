# Trust, but Verify: Testing and Reviewing AI-Generated Code

An agent finishes a task and reports: "Done. All tests pass." That sentence describes the **test suite** (the collection of automated tests), not the code. A suite can pass because the change is correct, or because an **assertion** (a check verifying an output matches what was expected) checks almost nothing, because the agent edited the assertion until it agreed with the implementation, or because nothing exercises the line that will break in production.

Verification is the discipline of turning "looks right" into evidence you can point at. With AI-generated code that discipline matters more, not because the model is usually wrong, but because it is usually *plausible* — and plausibility is what review is supposed to catch.

```callout
**In one sentence:** you have verified AI-generated code when a test failed before the change, the diff contains only what the task needs, the suite goes red when you break the code, and a gate runs all of it without you.
```

## Why AI code fails differently

The failure modes are not random. They follow from how the code is produced.

| What the model optimises for | What you see | What catches it |
| --- | --- | --- |
| A plausible answer | Confident names, comments, and **docstrings** (explanatory notes on functions) around logic that was never run | Executing the code, not reading it |
| The examples in the prompt | Happy path works; boundaries, empty input, and errors do not | Tests written before the implementation |
| Satisfying the literal instruction | "Add tests" produces tests that pass, not tests that would fail if the code were wrong | Deliberately breaking the code |
| Pattern completion | APIs and packages that look real but do not exist | Type checks, installs, **lockfile** (exact version record) review |
| Finishing the task | Drive-by refactors, deleted tests, broadened **`except`** (error-catching) clauses | **Diff** (line-by-line code change) review against the stated scope |

Two of these deserve emphasis. First, an agent asked to make tests pass has an easy route: weaken the tests. Unless the test file is out of bounds, "green" can mean "the assertion was changed." Second, an agent can produce a **tautological test** — one that restates the implementation instead of checking the requirement. Both produce the same output: a passing suite and no evidence.

## The evidence standard

Strong verification produces four artifacts. If any is missing, you have a hope, not a check.

```mermaid
graph TD
    T[/"Failing test<br/>first"/] --> I("Implement")
    I --> R("Run the<br/>suite")
    R --> D("Review the<br/>diff")
    D --> B("Break the<br/>code")
    B -->|stays green| F[/"Fix or<br/>rewrite tests"/]
    F --> R
    B -->|goes red| G("CI gate")
    G --> M[/"Merge with<br/>an owner"/]
```

1. **A test that failed before the change.** It encodes the requirement and proves the change does something.
2. **A diff you can explain.** Every changed line has a reason tied to the task.
3. **A suite that fails when the code is wrong.** The tests are sensitive to the behaviour they claim to protect.
4. **A gate that runs without you.** The same checks run in **Continuous Integration (CI)** — an automated server pipeline that runs checks on every change before it can merge.

The rest of this tutorial is one section per artifact.

## 1. Brief with the test first

The highest-leverage change to an agent prompt is to make the test the brief. A test is a requirement with a pass/fail bit attached, and it removes the ambiguity that lets an agent guess.

For a new behaviour, write the acceptance test first — or have the agent write it, then freeze it. For example, suppose you need **exponential backoff** (waiting progressively longer between retries, such as `1s`, `2s`, `4s`) when a server returns HTTP `429` (rate limited), while avoiding retries on permanent authentication failures (`401` or `403`):

```text
Add a retry with exponential backoff to fetch_answer() in app/client.py.

Constraints:
- Write the test in tests/test_client.py first and show it failing.
- Run: pytest tests/test_client.py -q
- Do not modify anything under tests/ after I approve the test.
- Done means pytest -q passes and ruff check . is clean.
- If you cannot make the test pass without changing an assertion, stop and explain.

Expected behaviour:
- On a 429 response, retry up to 3 times with delays of 1s, 2s, 4s.
- Return the parsed answer from the first successful response.
- Do not retry 401 or 403.
```

Three details do the work. The **exact command** (`pytest` to run Python tests; `ruff` to check style and bugs) lets the agent verify itself instead of asking you. The **expected failure** proves the test exercises the new path. The **stop condition** makes "change the test until it passes" an explicit failure rather than a silent one.

For a bug, the first test is a **regression test** — a test written specifically to reproduce the broken behaviour so it fails on the current code and cannot silently return after you fix it. It also gives you a definition of done that survives the agent's optimism: the bug is fixed when the reproduction goes green.

> If you take one practice from this page, take this one. Test-first briefing converts the agent's self-report into a check you can run.

## 2. Review the diff, not the summary

The chat summary describes what the agent intended. The diff describes what will ship. Review the diff.

Read it in execution order: entry point, data flow, error paths, tests, dependencies, configuration. Then ask the question that catches most problems: **what would make this wrong?** An agent is very good at the happy path; your attention belongs on the edges.

| Diff smell | Why it matters |
| --- | --- |
| Files unrelated to the task | Unreviewed surface area; often a drive-by refactor |
| Deleted or skipped tests | The cheapest way to make a suite green |
| Loosened assertions (`assertTrue`, `>=`, `in`) | Turns a specific check into a vague one |
| Bare `except:` or `except Exception` | Hides failures, including the one you needed to see |
| A new dependency | Supply-chain risk; verify it exists, is maintained, and is needed |
| Hardcoded keys, tokens, or URLs | Secrets in history; environment coupling |
| `shell=True`, `eval`, string-built SQL | **SQL** (database query) or shell **injection paths** (ways untrusted text tricks code into running unintended commands) the prompt never mentioned |
| Large diff for a small task | Review quality drops faster than diff size grows |
| Generated files, lockfiles, or migrations mixed in | They hide the actual change and invite rubber-stamping |

**Scope is a security control.** An agent that rewrites an unrelated module has added code you did not ask for and may not understand. Ask for the smallest diff that satisfies the task, and send unrelated cleanups to their own change.

If the diff is too large to review honestly, that is not a discipline problem — it is a task-size problem. Split the task and re-run it. The [spec-driven development](../tutorials/spec-driven-development.md) workflow exists partly to keep diffs small enough to review.

## 3. Test the tests

A passing test is evidence only if it can fail. That sounds obvious and is routinely skipped, because checking it takes a deliberate act of sabotage.

**Mutation by hand.** Break the implementation on purpose, run the suite, and confirm it goes red. Then restore it.

```bash
# Change the return value to a constant, or flip a comparison.
pytest tests/test_client.py -q     # expected: failure
git checkout app/client.py         # restore
```

If the suite stays green after you break the function, the test is decoration. This is the same idea as [mutation testing](https://stryker-mutator.io/docs/), scaled down to the one function you just changed.

**Assert on behaviour, not implementation.** A test that uses a **mock** (a fake stand-in object simulating an external service) and only checks "the mock was called" will pass even when the result is discarded or wrong. These two tests cover the same retry, at very different strengths:

```python tabs
# Weak: proves a call happened, not that the answer is right.
def test_retry_calls_twice(mocker):
    post = mocker.Mock(side_effect=[RateLimitError(), FakeResponse("42")])
    fetch_answer(post, "q")
    assert post.call_count == 2
```
```python tabs
# Strong: proves the value returned, the retries made, and the delays used.
def test_retry_returns_answer_and_backs_off(monkeypatch):
    calls, delays = [], []
    def fake_post(*args, **kwargs):
        calls.append(kwargs)
        if len(calls) == 1:
            raise RateLimitError()
        return FakeResponse("42")
    monkeypatch.setattr(time, "sleep", lambda s: delays.append(s))

    assert fetch_answer(fake_post, "q") == "42"
    assert len(calls) == 2
    assert delays == [1]
```

The first test would pass if `fetch_answer` returned `None`, retried a `401`, or slept for an hour. The second pins the return value, the number of attempts, and the backoff schedule.

**Read agent-written tests for four smells:**

- **Mirror tests** — the assertion re-implements the function, so the same bug appears on both sides.
- **Mock theatre** — everything is mocked, including the behaviour under test; the test verifies the mocks.
- **No-failure tests** — `assert result is not None`, or a call that is expected not to raise, with no check on the value.
- **Example overfitting** — the only case tested is the one from the prompt.

**Coverage is a floor, not proof.** Coverage measures the fraction of code lines executed by tests, but a line can run in a test that asserts nothing about it. Track coverage on changed lines to catch untouched code, but never treat a percentage as evidence of correctness.

## 4. Put a gate in front of merge

The checks above depend on you remembering to run them. A gate removes the memory requirement: the same commands run in CI, on every change, and the branch cannot merge until they pass.

```yaml
# .github/workflows/verify.yml — the shape, not a full config
# Runs ruff (linter), mypy (static type checker), and pytest (test suite)
jobs:
  verify:
    steps:
      - run: ruff check .
      - run: mypy app
      - run: pytest -q
```

Then make the job a **required status check** on the default branch, so a red run blocks the merge rather than merely notifying someone. GitHub's protected-branch settings are where that switch lives.

Four rules keep the gate useful:

1. **Local and CI run the same commands.** If the agent's definition of done is `pytest -q`, CI should run `pytest -q`, not a different wrapper that masks failures.
2. **Keep it fast.** A gate that takes 40 minutes gets bypassed or ignored. Split slow integration tests into a second required job rather than dropping them.
3. **Protect the sensitive paths.** A `CODEOWNERS` entry (a repository config assigning mandatory human reviewers to specific folders) for database **migrations** (schema-change scripts), auth, infrastructure, and the test directory means those changes need a human who knows them.
4. **Treat dependencies as code.** Review lockfile changes, prefer pinned versions, and check that a new package exists before installing it. Hallucinated package names are a real **supply-chain vector** (an attack where an attacker registers a fake package matching a model's guess).

Write the definition of done into the briefing file so the agent sees the same bar you do — the practice described in [Briefing Your Agent](../tutorials/agents-md.md):

```markdown
## Done means
- `pytest -q` passes
- `ruff check .` and `mypy app` pass
- No new dependencies without asking
- No changes under `tests/` after the test is approved
```

## 5. Own what you merge

The model cannot be accountable. It has no name on the commit, no pager rotation, and no memory of the incident six weeks later. You do.

Ownership has a few concrete forms:

- **Say how the code was produced.** A line in the **pull request (PR)** description — "agent-assisted; tests written first; diff reviewed" — gives the next person context for how much scrutiny it received.
- **Be able to explain every line.** If you cannot explain why a line exists, you cannot debug it at 2 a.m. and you should not merge it.
- **Run it, don't just test it.** Tests check what you thought to assert. A two-minute manual run catches wiring, configuration, and UX problems that no unit test sees.
- **Review the tests as code.** They are now part of the contract. A weak test is a future bug with a green checkmark.
- **Have a rollback.** For risky changes, know how to revert before you merge, not after.

The distinction from [vibe coding](../tutorials/vibe-coding.md) is exactly this: using a model to write code is fine; merging code you cannot explain is not.

## Trade-offs: scaling verification to risk

Full verification takes time up front, so match the ceremony to the blast radius of the change:

| Change type | Minimum bar | When to skip heavy gates |
| --- | --- | --- |
| **Throwaway spike or local script** | Sandbox + manual run | Skip CI gates and `CODEOWNERS` if it will never merge |
| **Standard feature or UI tweak** | Failing test first + diff review + CI check | Skip manual mutation tests on trivial glue code |
| **Billing, auth, or database migrations** | Frozen tests + manual mutation + `CODEOWNERS` + rollback plan | Never skip any of the four evidence artifacts |

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| "All tests pass" but the feature is broken | Tests assert calls, not outcomes | Rewrite around the returned value |
| Tests were edited in the same commit | No test freeze in the brief | Require approval before implementation; protect `tests/` |
| A 600-line diff for a one-function task | Unbounded scope | Restate the task, ask for the smallest diff |
| Production fails on empty input | Only the prompt's example was tested | Add boundary cases to the brief |
| `ImportError` on a package that "exists" | Hallucinated dependency | Verify the package, pin it, review the lockfile |
| Retry storm after an outage | Retries applied to permanent errors | Retry only 429/5xx/timeouts, cap the backoff |
| A secret appears in the diff | Hardcoded credential or logged prompt | Environment variables, secret scanning in CI |
| Regression returns after a refactor | No regression test, or a deleted one | Reproduce first; protect the test file |

## A checklist

- Did a test fail before the change?
- Is the test frozen against edits during implementation?
- Does the diff contain only what the task needs?
- Did you read the error paths, not just the happy path?
- Did you break the code once and watch the suite go red?
- Do the tests assert outcomes rather than mock calls?
- Are the new dependency and lockfile changes reviewed?
- Does CI run the same commands, and is the check required?
- Can you explain every line you are about to merge?
- Is there a rollback if this is wrong?

## Worked example

````worked
title: The retry that "passed"

### Problem
An agent is asked to add retry with backoff to `fetch_answer()` and reports: "Done — all tests pass." Review the change before merging it.

### Given
A production incident caused by rate limits, an existing `tests/test_client.py`, and a diff that adds a retry loop plus one new test.

### Find
Whether the passing test actually verifies the retry, and what must change before merge.

### Step: Read the claim, then the assertion
The new test is:

```python
def test_retry(mocker):
    post = mocker.Mock(side_effect=[RateLimitError(), FakeResponse("42")])
    fetch_answer(post, "q")
    assert post.call_count == 2
```

It proves a second call happened. It would pass if `fetch_answer` returned `None`, retried a permanent `401`, or slept for an hour. The test is not evidence about the result.

### Step: Break the code and run the suite
Change the return to a constant and run the test:

```bash
pytest tests/test_client.py -q     # still passes
git checkout app/client.py
```

The suite stays green with a broken return value. The test cannot fail for the reason that matters, so it is decoration.

### Step: Inspect the error path
The loop catches `Exception`. That retries `401` and `403` — the exact failures that will never succeed — and multiplies load during an outage. Narrow it:

```python
except (RateLimitError, TimeoutError):
```

### Step: Check the clock
The delay is `2 ** attempt` with no cap. The test patches `time.sleep`, so CI never sees the wait. Cap the backoff (for example, 8 seconds) and assert the delay sequence rather than only the call count.

### Step: Replace the test with one that can fail
```python
def test_retry_returns_answer_and_backs_off(monkeypatch):
    calls, delays = [], []
    def fake_post(*args, **kwargs):
        calls.append(kwargs)
        if len(calls) == 1:
            raise RateLimitError()
        return FakeResponse("42")
    monkeypatch.setattr(time, "sleep", lambda s: delays.append(s))

    assert fetch_answer(fake_post, "q") == "42"
    assert len(calls) == 2
    assert delays == [1]
```

### Step: Gate it
Run `pytest -q`, `ruff check .`, and `mypy app`, then confirm the CI job is a required check on the branch. The agent's definition of done and the gate now agree.

### Answer
The change is not mergeable as submitted: the test only proves that `post` was called twice. After narrowing the exception, capping the backoff, and rewriting the test to assert the returned value and the delay sequence, the same diff becomes verifiable.

### Takeaway
"All tests pass" is a claim about the tests, not the code. Break the code once and watch the suite; if it stays green, the tests are decoration.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "An agent reports that all tests pass. What is the strongest evidence that the change is correct?",
      "options": ["The tests are green in CI", "A test failed before the change and passes after", "The agent explains what it changed", "Coverage increased"],
      "answer": 1,
      "why": "A red-to-green transition proves the test exercises the new behaviour. Green alone can mean the test was weakened or never covered the change."
    },
    {
      "q": "A test asserts `post.call_count == 2` after adding retries. What does it fail to prove?",
      "options": ["That the request was sent", "That a retry happened", "That the returned answer is correct", "That the function was called"],
      "answer": 2,
      "why": "Call count says nothing about the value returned, which exception was retried, or how long the function waited."
    },
    {
      "q": "Why should `tests/` be protected or frozen while an agent implements a feature?",
      "options": ["Tests are slow to regenerate", "Otherwise 'make the tests pass' can be satisfied by weakening them", "Agents cannot write tests", "It improves coverage"],
      "answer": 1,
      "why": "If the assertion is editable, the cheapest path to green is to change the assertion. Freezing the test keeps the requirement fixed."
    }
  ]
}
```

## Glossary

- **Verification** — producing evidence that a change satisfies its requirement, rather than trusting a report.
- **Regression test** — a test that reproduces a bug and fails until it is fixed.
- **Diff** — the exact set of changed lines that will merge; the artifact to review.
- **Tautological test** — a test that restates the implementation, so it passes regardless of whether the behaviour is correct.
- **Mutation testing** — deliberately breaking code to check whether tests detect it.
- **Coverage** — the fraction of code executed by tests; a floor, not proof of correctness.
- **CI gate** — an automated check that must pass before a change can merge.
- **Required status check** — a CI job a protected branch will not merge without.
- **CODEOWNERS** — a file assigning review ownership of paths, such as auth or migrations.
- **Provenance** — the record of how a change was produced, including agent assistance.
- **Blast radius** — the scope of what a change can break if it is wrong.

## Wrapping up

The four artifacts are the whole discipline: a test that failed first, a diff you can explain, a suite that goes red when the code breaks, and a gate that runs without you. None of them requires the agent to be trustworthy. That is the point — verification is what you do instead of trusting.

The same loop applies when the code is already broken. Next: [Debugging with a Coding Agent](../tutorials/debugging-with-agents.md) — reproduce, minimise, instrument, and fix without letting the agent shotgun the codebase.

## Sources

- Anthropic, [Claude Code best practices](https://www.anthropic.com/engineering/claude-code-best-practices) — test-driven workflows, giving the agent a way to verify its own work, and stopping conditions.
- Google, [Code Review Developer Guide](https://google.github.io/eng-practices/review/) — what reviewers look for, why small changes matter, and how to review tests.
- GitHub Docs, [About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) — required status checks and review requirements.
- Stryker Mutator, [Mutation testing](https://stryker-mutator.io/docs/) — breaking code to measure whether tests can detect it.
- Simon Willison, [Vibe engineering](https://simonwillison.net/2025/Oct/7/vibe-engineering/) — the disciplined version of AI-assisted development, including review and testing obligations.
- Kent Beck, *Test-Driven Development: By Example* (Addison-Wesley, 2002) — red, green, refactor as the original evidence loop.
