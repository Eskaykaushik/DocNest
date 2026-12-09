# Case Study: Build Your Own Personal Coding Agent (with Free & Open-Source Tools)

Buying a coding agent is easy. Building one for yourself is one of the highest-leverage engineering projects you can do—and you do **not** need an expensive SaaS subscription or proprietary SDK to make it work. With a free local runner like **Ollama** (or free-tier APIs), fast CLI primitives like **`ripgrep`**, and ~120 lines of Python, you can run a private coding agent on your own machine for **$0**.

This case study designs and implements a personal terminal coding agent — in the spirit of Claude Code or Aider — using the [design method](../tutorials/system-design-method.md) and **100% free, open-source components**.

```callout
**In one sentence:** a coding agent is an agentic loop wrapped in a harness — tools, context, permissions, and checkpoints — and if you speak the standard OpenAI tool-calling API over a clean harness, free local or open-weight models swap in effortlessly.
```

## The situation

You work across four repositories: a web app, a CLI, a library, and a pile of scripts. You want an agent that can answer questions about the code, fix failing tests, make small features, review diffs, and write documentation.

The constraints:

- **Interactive.** You are watching, so first token under two seconds and streaming output matter.
- **Zero-cost / flexible.** Target **$0** with local open-weight models or provider free tiers, while keeping a clean escape hatch to escalate hard tasks (`<$10–$30/mo`).
- **Local.** It runs on your machine, against your working tree. No server, no auth, no multi-tenant anything.
- **Safe.** It can read everything in the repo. It can edit files with approval. It cannot push, delete, or reach the network without you saying so.
- **Verifiable.** Tests and linters are the source of truth, not the model's confidence.

That last constraint is the one that makes coding a good agent domain. Anthropic's own guidance notes that code is verifiable through automated tests, agents can iterate using test results as feedback, and output quality can be measured objectively. Use that.

## The architecture

```mermaid
graph TD
    U[/Your<br/>prompt/] --> L(Session<br/>loop)
    L --> C(Context<br/>builder)
    C --> M((Model))
    M --> G(Permission<br/>gate)
    G --> T(Tool<br/>dispatcher)
    T --> F(File<br/>tools)
    T --> S(Search<br/>tools)
    T --> B(Bash)
    F --> L
    S --> L
    B --> L
    L --> K[(Checkpoint<br/>store)]
    L --> J[/Transcript/]
```

The harness is everything around the model. Claude Code's docs describe it the same way: models reason, tools act, and the surrounding layer provides the tools and manages the context the model sees. That layer is the thing you are designing.

A session loop is the whole program:

```python
while not done:
    context = build_context(session, budget)
    reply = model(context, tools=TOOLS)
    for call in reply.tool_calls:
        if not permitted(call):
            result = denied(call)
        else:
            checkpoint(call)
            result = run_tool(call)
        session.append(result)
    done = stop_condition(session)
```

Everything hard about the agent lives inside `build_context`, `permitted`, and `stop_condition`.

## The free & open-source stack

Because `Ollama`, `llama.cpp`, `vLLM`, Groq, and OpenRouter all expose the exact same **OpenAI-compatible `/v1/chat/completions` + `tools` API**, your harness only needs one dependency (`pip install openai rich`) and a single `base_url` toggle to run offline on your laptop or switch models cleanly.

| Layer | Free & Open-Source Choice | Why it works well |
|---|---|---|
| **Local model runner** | `Ollama` / `llama.cpp` / `vLLM` | Zero API bill, full repo privacy, native OpenAI `/v1` tool-calling support |
| **Unified API client** | `openai` Python SDK (`base_url=...`) or `LiteLLM` | Switch between `http://localhost:11434/v1` (local) and free/paid cloud tiers via env vars |
| **Recommended OSS models** | `Qwen2.5-Coder` (`7B` / `14B` / `32B`), `Qwen3` | Strongest open tool-calling + edit accuracy; `32B-Q4` on 24 GB VRAM / 32 GB Mac hits the sweet spot |
| **Fast search (`grep` / `glob`)** | `ripgrep` (`rg`) + Python `pathlib` | Searches `100K` lines in `<20ms`, automatically respects `.gitignore` |
| **Repo map / AST outline** | `tree-sitter` or Python built-in `ast` | Gives a ~500-token function/class map without reading whole files |
| **Sandboxed command runner** | `subprocess` + Docker / `bubblewrap` | Isolates `bash` tests cleanly away from `~/.ssh` and home credentials |
| **Terminal diff & prompts** | `difflib` + `rich` | Prints colored line diffs cleanly before asking `[y/N]` |
| **OSS agents to learn from** | `Aider`, `OpenCode`, `Goose`, `Cline` | Great open-source references for repo maps, edit formats, and MCP wiring |

```callout tip
**Quick local setup:** Install [Ollama](https://ollama.com/), pull a tool-capable coder model (`ollama pull qwen2.5-coder:14b` on 16 GB RAM, or `32b` on 24–32 GB), and point `OpenAI(base_url="http://localhost:11434/v1", api_key="ollama")` at it. Zero credit card required!
```

## Keep the toolset small

The temptation is to expose everything: a shell, a browser, a database client, a deploy button. Resist it. Anthropic's context-engineering guidance calls bloated tool sets one of the most common failure modes, because overlapping tools create ambiguous choices — and if a human engineer cannot say which tool applies, the model cannot either.

A personal coding agent needs six tools:

| Tool | Purpose | Why it earns its place |
| --- | --- | --- |
| `read` | Read a file or a line range | The basic unit of context |
| `glob` | Find files by pattern | Cheap navigation without an index |
| `grep` | Search content | Finds the definition faster than reading |
| `edit` | Apply a diff to a file | Constrained writes, reviewable |
| `bash` | Run a command | Tests, git, build tools |
| `todo` | Maintain a task list | Keeps long tasks coherent |

That is close to the five categories Claude Code documents — file operations, search, execution, web, and code intelligence — minus the network. For a personal tool, leaving out web access removes a whole class of injection and exfiltration risk at almost no cost to daily work.

Two design rules keep the set usable:

- **No overlap.** If `grep` and `bash` can both search, the model will pick wrong. Make `grep` the way to search and reserve `bash` for execution.
- **Poka-yoke the arguments.** Anthropic's agents post describes changing a file tool to require absolute paths after relative paths caused errors. Make the wrong call hard, not merely discouraged.

## Working implementation: tools + agent loop (`$0` OSS Python)

Below is a working, dependency-minimal core in pure Python (`openai` + `rg` + standard library) you can point straight at local **Ollama** or any OpenAI-compatible free tier:

```python tabs
# tools.py — minimal poka-yoke tool implementations with checkpoints & diff approval
import difflib, hashlib, json, shutil, subprocess
from pathlib import Path

REPO = Path.cwd().resolve()
CKPT_DIR = REPO / ".agent_checkpoints"
DENY_TOKENS = ("rm -rf", "sudo ", "curl ", "wget ", "git push", "mkfs")

def _safe_path(rel: str) -> Path:
    p = (REPO / rel).resolve()
    if not p.is_relative_to(REPO) or ".env" in p.name:
        raise PermissionError(f"Path outside repo or secret: {rel}")
    return p

def read_file(path: str, start: int = 1, end: int = 160) -> str:
    lines = _safe_path(path).read_text().splitlines()
    end = min(end, start + 200)  # cap output per call to protect context
    numbered = [f"{i+1:4d} | {l}" for i, l in enumerate(lines[start-1:end], start=start-1)]
    return "\n".join(numbered) or "(empty range)"

def grep_repo(pattern: str, glob: str = "*") -> str:
    res = subprocess.run(
        ["rg", "-n", "--max-count=5", "--glob", glob, pattern, "."],
        cwd=REPO, capture_output=True, text=True, timeout=10,
    )
    lines = res.stdout.splitlines()[:40]
    return "\n".join(lines) if lines else "No matches."

def edit_file(path: str, old_text: str, new_text: str) -> str:
    target = _safe_path(path)
    src = target.read_text()
    if src.count(old_text) != 1:
        return f"ERROR: old_text matched {src.count(old_text)} times (must be unique). Re-read {path}."
    updated = src.replace(old_text, new_text, 1)
    diff = "".join(difflib.unified_diff(src.splitlines(True), updated.splitlines(True), path, path))
    print(f"\n--- Proposed Edit ---\n{diff}")
    if input("Apply this edit? [y/N]: ").strip().lower() != "y":
        return "User rejected edit."
    CKPT_DIR.mkdir(exist_ok=True)
    snap = CKPT_DIR / f"{hashlib.sha1(path.encode()).hexdigest()[:8]}_{target.name}"
    shutil.copy2(target, snap)  # undo checkpoint before touching disk
    target.write_text(updated)
    return f"Applied edit to {path} (checkpoint saved at {snap.name})."

def run_bash(command: str) -> str:
    if any(bad in command for bad in DENY_TOKENS):
        return f"BLOCKED: command violates local safety deny-list."
    if input(f"\nRun command `{command}`? [y/N]: ").strip().lower() != "y":
        return "User denied command."
    res = subprocess.run(command, shell=True, cwd=REPO, capture_output=True, text=True, timeout=25)
    out = (res.stdout + "\n" + res.stderr).strip().splitlines()
    if len(out) > 60:
        out = out[:25] + ["... [truncated middle] ..."] + out[-30:]
    return f"exit_code={res.returncode}\n" + "\n".join(out)
```

```python tabs
# agent.py — runnable loop against local Ollama (or swap BASE_URL/API_KEY for cloud/free tier)
import json, os
from openai import OpenAI
from tools import read_file, grep_repo, edit_file, run_bash

client = OpenAI(
    base_url=os.getenv("LLM_BASE_URL", "http://localhost:11434/v1"),
    api_key=os.getenv("LLM_API_KEY", "ollama"),
)
MODEL = os.getenv("LLM_MODEL", "qwen2.5-coder:14b")

TOOLS = [
    {"type": "function", "function": {
        "name": "read_file", "description": "Read numbered lines from a repo file.",
        "parameters": {"type": "object", "properties": {
            "path": {"type": "string"}, "start": {"type": "integer"}, "end": {"type": "integer"},
        }, "required": ["path"]},
    }},
    {"type": "function", "function": {
        "name": "grep_repo", "description": "Search code via ripgrep. Use before reading whole files.",
        "parameters": {"type": "object", "properties": {
            "pattern": {"type": "string"}, "glob": {"type": "string"},
        }, "required": ["pattern"]},
    }},
    {"type": "function", "function": {
        "name": "edit_file", "description": "Replace one unique exact snippet in a file.",
        "parameters": {"type": "object", "properties": {
            "path": {"type": "string"}, "old_text": {"type": "string"}, "new_text": {"type": "string"},
        }, "required": ["path", "old_text", "new_text"]},
    }},
    {"type": "function", "function": {
        "name": "run_bash", "description": "Run tests, linters, or git status inside the repo root.",
        "parameters": {"type": "object", "properties": {"command": {"type": "string"}}, "required": ["command"]},
    }},
]
DISPATCH = {"read_file": read_file, "grep_repo": grep_repo, "edit_file": edit_file, "run_bash": run_bash}

def solve(task: str, max_turns: int = 12) -> str:
    messages = [
        {"role": "system", "content": "You are a terminal coding agent. Inspect with grep_repo/read_file before editing, make minimal unique search/replace edits, and run tests to verify."},
        {"role": "user", "content": task},
    ]
    for _ in range(max_turns):
        resp = client.chat.completions.create(
            model=MODEL, temperature=0, messages=messages, tools=TOOLS,
        )
        msg = resp.choices[0].message
        messages.append(msg)
        if not msg.tool_calls:
            return msg.content or "Done."
        for call in msg.tool_calls:
            fn = DISPATCH.get(call.function.name)
            try:
                args = json.loads(call.function.arguments or "{}")
                out = fn(**args) if fn else f"Unknown tool: {call.function.name}"
            except Exception as exc:
                out = f"Tool error ({type(exc).__name__}): {exc}. Adjust arguments and retry."
            messages.append({"role": "tool", "tool_call_id": call.id, "content": str(out)})
    return "Stopped at max_turns cap."
```

## Making open-weight & local models behave reliably

Open `7B–32B` models follow the exact same harness, yet three practical quirks decide whether they succeed or stall:

1. **Raise Ollama's `num_ctx` at the model or server level (not in `/v1` JSON).** By default, Ollama often boots models at a `2K–4K` context window—and **its OpenAI-compatible `/v1/chat/completions` endpoint silently ignores per-request `options.num_ctx`!** Your tool schemas + 2 files silently push past 4K and truncate the system prompt first. Instead, start Ollama with `OLLAMA_CONTEXT_LENGTH=32768 ollama serve` or bake it into a `Modelfile` (`FROM qwen2.5-coder:14b` + `PARAMETER num_ctx 32768`, then `ollama create qwen2.5-coder-32k -f Modelfile`) while watching KV cache VRAM in [LLM Inference Internals](../tutorials/llm-inference-internals.md).
2. **Use unique search-and-replace instead of raw unified line-number diffs.** Smaller models frequently miscount unified diff headers (`@@ -42,7 +42,9 @@`). Requiring exact unique `old_text` → `new_text` matching turns fuzzy line errors into safe retries (`matched 0 times; re-read line 30–60`).
3. **Keep `temperature=0` and generate a compact repo outline up front.** Running a 20-line Python `ast` / `rg --files` map in the initial user turn saves an `8B–14B` model 3–4 wasted search turns.

## Context is the product

The model sees only what the harness assembles. Claude Code's own description of the loop is gather, act, verify, repeated — and most of the quality comes from what gets gathered.

A workable context budget for a personal agent:

| Component | Budget | Refresh |
| --- | --- | --- |
| System prompt | 1–2k tokens | Per release |
| `AGENTS.md` / `CLAUDE.md` | 1–3k tokens | Every session |
| Tool definitions | 1k tokens | Per release |
| Repo map or file tree | 1–2k tokens | Per session |
| Recent messages | 10–20k tokens | Every turn |
| Tool outputs | 5–10k tokens | Capped per call |
| Retrieved files | 20–40k tokens | Just in time |

The interesting choice is retrieval. You could embed the whole repository and search it, but a personal agent usually does better with just-in-time search. Anthropic's context-engineering post describes Claude Code as a hybrid: `CLAUDE.md` is loaded up front, while `glob` and `grep` let the agent navigate on demand, "effectively bypassing the issues of stale indexing and complex syntax trees."

That is the right trade for a small team of repositories. There is no index to rebuild, no embedding drift, and the agent sees the current working tree — including the uncommitted change you just made. The cost is latency: a grep takes longer than a vector lookup. For one user, that is acceptable.

## Compaction is not optional

A coding session generates enormous amounts of text: file contents, test output, stack traces, diffs. Even a large context window fills. Anthropic's guidance is blunt that model recall degrades as context grows — "context rot" — and that context should be treated as a finite resource with diminishing returns.

Three techniques, in increasing order of effort:

1. **Cap tool output.** Truncate long command output, show the first and last lines, and let the agent ask for more. This is the cheapest win.
2. **Clear old tool results.** Once a tool result is deep in the history, the agent rarely needs the raw output again. Anthropic calls tool-result clearing the lightest-touch form of compaction.
3. **Summarise and restart.** When the window fills, summarise the conversation, keeping architectural decisions, unresolved bugs, implementation details, and the files currently in play, then continue with that summary.

Claude Code's implementation keeps the five most recently accessed files alongside the summary. That is a good default: the summary carries the plan, the files carry the working set.

For multi-step tasks, add a notes file. Anthropic's post calls this structured note-taking: the agent writes progress to `NOTES.md` or a todo list, and reads it back after a reset. It is crude and remarkably effective. The [agent memory](../tutorials/agent-memory.md) tutorial covers the general version.

## Permissions and checkpoints

Two mechanisms, and they solve different problems.

**Permissions** decide what may happen. Mirror the four modes Claude Code exposes:

| Mode | Behaviour | When you use it |
| --- | --- | --- |
| Plan | Explore and propose, no edits | Unfamiliar code or risky changes |
| Manual | Ask before every edit and command | Default for a new repo |
| Accept edits | Edits and safe filesystem commands run | When you trust the task |
| Auto | A classifier blocks risky actions | Long sessions you are supervising |

For a personal agent, implement Manual and Plan first. Auto is a product feature, not a starting point.

**Checkpoints** decide what can be undone. Snapshot a file before editing it, keyed by session and path. This is separate from git: it covers the uncommitted state, and it works even when the repo is dirty. Claude Code does exactly this and exposes rewind on a double Escape.

Git is the second undo layer. Commit before a risky task, and the worst case is `git restore`.

Three rules make permissions trustworthy:

- **Show the diff, not a summary.** Approval must display the actual change.
- **Allowlist commands, not patterns.** `npm test` is fine; `npm *` is not.
- **Deny by default.** New commands and new paths require a decision.

## The safety model

A coding agent reads untrusted text all day: READMEs, issue bodies, dependency docs, error messages. Any of it can contain instructions. The [agent security](../tutorials/agent-security.md) tutorial covers the general problem; for a personal agent, four controls are enough to start:

- **No network by default.** Remove `curl`, `wget`, and browser tools unless the task needs them.
- **Scope the shell.** Run in the repo root, with a timeout, without `sudo`, and with an explicit deny list for destructive commands.
- **Keep secrets out.** Exclude `.env`, key files, and credential directories from reads; redact them from transcripts.
- **Gate irreversible actions.** `git push`, deploys, database migrations, and package publishes require confirmation every time.

The permission gate should be code, not a prompt. A rule that lives in a sentence can be argued with; a rule that lives in a function cannot.

## Tests are the stop condition

The agent needs a definition of done it cannot talk its way out of. For coding, that is:

1. The relevant tests pass.
2. The linter and type checker pass.
3. The diff is minimal and touches only the intended files.
4. No new dependency was added without approval.

Run the narrow test first, then the full suite. Feed failures back verbatim; do not summarise a stack trace before the model has seen it. Cap the retry loop — three attempts is usually enough before a human should look.

This is the evaluator-optimizer pattern from Anthropic's agent guidance, with the test suite as the evaluator. It works because the signal is external and objective.

## The cost model

A personal agent's bill is dominated by input tokens, because code is verbose. The levers:

```text
monthly cost =
  sessions × turns_per_session
  × (cached_input × cache_price + fresh_input × input_price + output × output_price)
  + retries
```

- **Cache the stable prefix.** System prompt, tool definitions, and `AGENTS.md` should be identical across turns. Cache reads cost a fraction of fresh input.
- **Route by task.** A small model can search, summarise, and classify. Reserve the expensive model for edits and planning.
- **Cap the loop.** Max turns, max tokens per task, max wall-clock time. A coding agent without a cap will happily spend your budget exploring.
- **Compact before you hit the limit.** Summarising at 80% is cheaper than a failed request and a retry.

Track cost per completed task, not per token. If a task costs $0.40 and saves twenty minutes, the token bill is irrelevant.

## Evaluate it on your own history

You have a ready-made benchmark: your git log. Take twenty past commits that fixed a bug or added a small feature. For each, check out the parent commit, give the agent the original commit message as the task, and see whether it produces a diff that passes the tests.

| Metric | What it tells you |
| --- | --- |
| Success rate | Share of tasks where tests pass and you accept the diff |
| Intervention rate | How often you had to steer or take over |
| Turns per task | Loop efficiency |
| Cost per task | Budget health |
| Time to green | Whether it is actually faster than doing it yourself |

Hold out five tasks you never inspect while tuning. Otherwise you will optimise the agent for the twenty commits you remember.

## Failure paths

| Failure | Detection | Response |
| --- | --- | --- |
| Context overflow | Token count near limit | Compact, keep recent files |
| Tests fail repeatedly | Attempt counter | Stop after three, show the diff |
| File changed on disk | Hash mismatch before edit | Re-read, then re-plan |
| Command hangs | Timeout | Kill the process, report |
| Destructive command | Deny list | Block and ask |
| Bad edit | You notice, or tests fail | Restore checkpoint |
| Provider error | HTTP status | Retry with backoff, then stop |
| Secret in output | Pattern match | Redact and warn |

The one to implement first is the checkpoint. Everything else is recoverable; a lost file is not.

## Rollout

1. **Read-only Q&A** on one repository. No tools beyond read, glob, and grep.
2. **Plan mode.** It proposes diffs; you apply them by hand.
3. **Edits with approval.** Checkpoints on, tests run manually.
4. **Allowlisted commands.** `npm test`, `git status`, `git diff`.
5. **Auto-run tests** after edits, still with approval for writes.

Do not skip to step five. The first four teach you where the agent is unreliable, and that knowledge is the actual product.

## What changes at team scale

A personal agent becomes a team platform when you add: authentication and per-user sessions, a remote sandbox instead of your laptop, shared policy and audit logs, cost attribution, and CI integration. The loop does not change. The harness grows a control plane.

That is also when the security model stops being optional. One user's prompt injection is an inconvenience; a shared agent with production credentials is an incident.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Agent reads the whole repo | No search discipline | Prefer grep/glob; cap file reads |
| Quality drops mid-task | Context rot | Compact earlier; clear old tool output |
| Repeats the same failed fix | No attempt cap | Stop after three, surface the diff |
| Edits the wrong file | Stale view of the tree | Re-read before edit; hash check |
| Approval fatigue | Too many prompts | Allowlist safe commands; use plan mode |
| Bill spikes | No turn or token cap | Per-task budgets and alerts |
| Prompt injection from a README | Untrusted text treated as instructions | No network, gated actions, deny lists |
| Cannot undo | No checkpoint before edit | Snapshot every write |

## A checklist

- Is the toolset minimal, non-overlapping, and well described?
- Does the agent load persistent rules from `AGENTS.md` every session?
- Does it search just in time instead of relying on a stale index?
- Are tool outputs capped and old results cleared?
- Is there a compaction path that preserves decisions and the working set?
- Can you undo every file edit without git?
- Is the permission gate code rather than a prompt?
- Are destructive and network actions denied by default?
- Do tests define done, with a retry cap?
- Is there a per-task token and turn budget?
- Have you evaluated it on held-out commits from your own history?

## Worked example

````worked
title: Recovering cleanly when a 3-try test loop fails

### Problem
You ask your DIY agent to fix a failing test in `tests/test_invoice.py` inside a repo with dirty uncommitted changes. Attempt 1 breaks parsing; attempts 2 and 3 still fail `pytest`. How does the harness halt cleanly without scrambling your working tree?

### Given
Attempt cap = `3`, target = `src/parser.py`, edit snapshots stored inside `.agent_checkpoints/`.

### Find
Loop control + deterministic recovery path without touching `git`.

### Step: Cap retries and feed raw test stderr back on attempts 1 & 2
```python
for attempt in range(1, 4):
    result = run_bash("pytest tests/test_invoice.py -q")
    session.append(result)
    if "exit_code=0" in result:
        break
else:
    restore_checkpoint("src/parser.py")
    report(session.last_failure)
```

### Step: Rewind `src/parser.py` from pre-edit snapshot on attempt 3
Restoring the file snapshot reverses all three unsuccessful agent edits instantaneously while leaving your own earlier uncommitted work untouched!

### Answer
Zero runaway token burn, clean diagnostic printed after attempt 3, and `src/parser.py` restored identically to before the agent touched it.

### Takeaway
Tests define **done**, and pre-edit file checkpoints make broken local iterations cheap and safe to rewind.
````

````challenge
title: Why did our local Ollama agent forget all its tool rules on turn 3?
kind: Debug local OSS agent

### Prompt
A builder points `agent.py` at `ollama` (`qwen2.5-coder:14b`) with default Ollama settings (forgetting `num_ctx: 32768`), passes a `1,200`-token system prompt + `4` tool definitions + `2` `read_file` outputs (`3,400` tokens total). Suddenly on turn 3 the model outputs broken bash snippets in prose instead of structured JSON `tool_calls`! What silently happened?

### Hint
Check Ollama's default context length (`2048` or `4096`) and which end of the message buffer gets evicted when the window overflows!

### Solution
Ollama's default `num_ctx` (`2048` / `4096` tokens) is smaller than `system + tools + 2 files` (`~4,600` tokens). When context overflows silently in sliding-window local runners, **the oldest messages—including your system instructions and tool definitions—get pushed out first**, leaving the model seeing only raw code and replying in plain markdown! Note also that Ollama's OpenAI `/v1/chat/completions` route drops per-request `options.num_ctx`—so set `OLLAMA_CONTEXT_LENGTH=32768 ollama serve` or create a `Modelfile` with `PARAMETER num_ctx 32768` (and enforce a client-side token budget).
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does a personal coding agent prefer just-in-time `glob` and `grep` over a pre-built vector embedding index of the repo?",
      "options": ["`grep` requires zero tokens", "On a local working tree, `glob`/`grep` read live uncommitted edits immediately without stale indexes or re-embedding lag", "Embeddings cannot index `.py` files", "`grep` runs inside the LLM"],
      "answer": 1,
      "why": "In local repositories that change every few seconds, on-demand search always sees the exact working tree with zero sync lag."
    },
    {
      "q": "Why should `grep` handle file content search instead of letting the agent also search arbitrarily via `bash`?",
      "options": ["`bash` cannot read files", "Non-overlapping tools keep tool selection unambiguous and make permissions/output capping easy to enforce", "`grep` compiles TypeScript faster", "Disabling overlap doubles context window size"],
      "answer": 1,
      "why": "Dedicated, non-overlapping tools avoid model confusion and let the harness apply line/output limits consistently."
    },
    {
      "q": "What is \"context rot\" in a long coding session, and what is the lightest fix before full conversation summarisation?",
      "options": ["Syntax highlighting breaking; fix by changing themes", "Degraded recall as transcripts fill with verbose logs; fix by capping new tool outputs and clearing older tool results", "Git merge conflicts; fix by deleting checkpoints", "Model weights drifting during inference"],
      "answer": 1,
      "why": "Truncating oversized command outputs and clearing stale tool payloads preserves signal without rewriting architectural context."
    },
    {
      "q": "When evaluating your personal agent against 20 historical bug-fix commits, why should you hold out 5 commits never inspected during tuning?",
      "options": ["Git logs only support 15 branches", "Prevent overfitting prompts and harness tweaks to the specific 20 bugs you inspected", "Holding out commits doubles cache hits", "Checkpoints fail on &gt;15 commits"],
      "answer": 1,
      "why": "Just like ML train/test splits, keeping an unseen holdout set verifies your harness fixes generalize to new tasks."
    },
    {
      "q": "When building a DIY coding agent with local open-weight models (`7B–32B`), why does unique search/replace (`old_text -> new_text`) outperform raw unified line-number diffs?",
      "options": ["Unified diffs require paid APIs", "Smaller models frequently miscalculate exact diff line offsets/counts, whereas asserting `src.count(old_text) == 1` validates exact location before writing", "Search/replace deletes files automatically", "Line numbers double VRAM usage"],
      "answer": 1,
      "why": "Checking unique string presence avoids off-by-one patch corruption cleanly and lets the agent retry safely if `old_text` is ambiguous."
    }
  ]
}
```

## Glossary

- **Harness** — the layer around the model that supplies tools and manages context.
- **Agentic loop** — gather context, act, verify, repeat.
- **Checkpoint** — a snapshot of a file before an edit, used for rewind.
- **Compaction** — summarising history to free context while keeping key state.
- **Just-in-time retrieval** — loading files on demand instead of indexing up front.
- **Permission mode** — the policy for what runs without approval.
- **Allowlist** — commands explicitly permitted to run unattended.
- **Context rot** — degraded recall as the context window fills.

## Wrapping up

A personal coding agent is a small program with four serious parts: a minimal toolset, a context builder that searches just in time, a permission gate backed by checkpoints, and tests as the stop condition. Get those right and the model becomes swappable. Get them wrong and a better model just makes bigger mistakes faster.

## Sources

- Claude Code docs, [How Claude Code works](https://code.claude.com/docs/en/how-claude-code-works) — the agentic loop, tool categories, sessions, context compaction, checkpoints, and permission modes.
- Anthropic, [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), September 2025 — context rot, minimal toolsets, just-in-time retrieval, compaction, note-taking, and subagents.
- Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents), December 2024 — evaluator-optimizer, tool design, and the case for the simplest architecture.
- Anthropic, [Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents) — tool descriptions, non-overlapping tools, and token-efficient returns.
