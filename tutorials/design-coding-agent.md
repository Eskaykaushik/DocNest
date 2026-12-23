# Case Study: Build Your Own Personal Coding Agent (with Free & Open-Source Tools)

Buying a commercial coding assistant is easy. Building a small one yourself is one of the highest-leverage projects in AI engineering—and you do **not** need an expensive **SaaS (Software as a Service)** subscription or proprietary **SDK (Software Development Kit—a vendor's helper library)** to run one.

With a free local model runner like **Ollama** (a tool that downloads and serves open-weight LLMs on your laptop), fast **CLI (Command-Line Interface)** search via **`ripgrep`** (a blazing-fast code search tool that skips ignored files automatically), and ~120 lines of Python, you can run a private terminal coding agent for **$0**.

This case study designs and builds a personal coding agent—in the spirit of Claude Code or Aider—using [Designing an AI System](../tutorials/system-design-method.md) and **100% free, open-source tools**.

```callout
**In one sentence:** a coding agent is an agentic loop wrapped in a harness — tools, context, permissions, and checkpoints — and if you speak the standard OpenAI tool-calling API over a clean harness, free local or open-weight models swap in effortlessly.
```

## Fundamentals: what a coding agent actually is

On its own, an **LLM (Large Language Model)** can only read text and output text—it cannot open files, search folders, or run tests. A **coding agent** wraps the model inside a small Python program called a **harness**.

The harness runs an **agentic loop** (gather context → act → verify → repeat): it sends your task and tool list to the model, executes approved file edits or test commands locally, feeds the terminal output back to the model, and stops once the test suite passes.

**Trade-off (when to use a coding agent vs. a simple chat prompt):** If you only want a 10-line helper function written from scratch, copy-pasting into a single chat prompt is faster. Reach for a coding agent when a task spans multiple files and can be verified automatically by running tests or linters.

## The situation

You maintain four repositories: a web app, a CLI tool, a Python library, and helper scripts. You want an assistant that answers codebase questions, fixes failing tests, builds small features, and reviews diffs.

The design constraints:

- **Interactive:** A human is watching, so streaming output and sub-2-second **TTFT (Time to First Token)** matter.
- **Zero-cost and swappable:** Run for **$0** on local open-weight models or free API tiers, with one environment-variable switch to escalate hard bugs (`<$10–$30/mo`).
- **Local:** Runs directly against your local working directory—no remote database, login, or multi-tenant server.
- **Safe:** Read access across the repo, human approval before file edits, and zero network/push/delete access without explicit confirmation.
- **Verifiable:** Automated tests and linters define success, not the model claiming `"Done!"`

Because code is objectively verifiable via tests, an agent can observe real stderr errors and repair its own mistakes iteratively.

## The architecture

```mermaid
graph TD
    U[/"Your<br/>prompt"/] --> L("Session<br/>loop")
    L --> C("Context<br/>builder")
    C --> M(("Model"))
    M --> G("Permission<br/>gate")
    G --> T("Tool<br/>dispatcher")
    T --> F("File<br/>tools")
    T --> S("Search<br/>tools")
    T --> B("Bash")
    F --> L
    S --> L
    B --> L
    L --> K[("Checkpoint<br/>store")]
    L --> J[/"Transcript"/]
```

Everything critical about reliability lives outside the model inside three helper functions: `build_context`, `permitted`, and `stop_condition`:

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

## The free & open-source stack

Because **Ollama**, **`llama.cpp`** (a lightweight C++ local inference engine), **`vLLM`** (a high-throughput GPU serving engine), **Groq**, and **OpenRouter** (cloud inference routers with free/low-cost tiers) all expose the exact same OpenAI-compatible `/v1/chat/completions` endpoint, your Python harness needs only one client library (`pip install openai rich`) and a single `base_url` toggle.

| Layer | Free & Open-Source Choice | Why it works well |
| --- | --- | --- |
| **Local model runner** | `Ollama` / `llama.cpp` / `vLLM` | Zero API cost, private local execution, native `/v1` tool-calling support |
| **Unified API client** | `openai` Python SDK (`base_url=...`) or `LiteLLM` (multi-provider adapter) | Switch between `http://localhost:11434/v1` and cloud endpoints via env vars |
| **Recommended OSS models** | `Qwen2.5-Coder` (`7B` / `14B` / `32B`), `Qwen3` | Strong tool-calling and edit accuracy; `32B-Q4` (32B parameters compressed to 4-bit precision) fits `24 GB` **VRAM** (GPU memory) or `32 GB` unified RAM |
| **Fast search** | `ripgrep` (`rg`) + Python `pathlib` | Searches `100K` lines in `<20ms`, skips `.gitignore` folders automatically |
| **Repo map / AST outline** | `tree-sitter` or Python built-in `ast` | Builds an **AST (Abstract Syntax Tree—a parsed map of functions and classes)** outline in ~500 tokens without reading full files |
| **Sandboxed command runner** | `subprocess` + `Docker` / `bubblewrap` | **Sandboxes** (isolates) test runs away from `~/.ssh` and home credentials |
| **Terminal diff & prompts** | `difflib` + `rich` | Prints clear colored line diffs before asking `[y/N]` |
| **OSS agents to study** | `Aider`, `OpenCode`, `Goose`, `Cline` | Reference implementations for repo maps, edit formats, and **MCP (Model Context Protocol)** tool wiring |

```callout tip
**Quick local setup:** Install [Ollama](https://ollama.com/), pull a tool-capable coder model (`ollama pull qwen2.5-coder:14b` on 16 GB RAM, or `32b` on 24–32 GB), and point `OpenAI(base_url="http://localhost:11434/v1", api_key="ollama")` at it. Zero credit card required!
```

## Keep the toolset small

Adding too many overlapping tools confuses the model and wastes **tokens** (subword text chunks) on tool descriptions. Six clean, non-overlapping primitives cover daily development:

| Tool | Purpose | Why it earns its place |
| --- | --- | --- |
| `read` | Read a file or numbered line slice | Basic unit of code context |
| `glob` | Find filenames by wildcard pattern (e.g., `*.py`) | Cheap navigation without maintaining an index |
| `grep` | Search text inside files via `ripgrep` | Finds symbol definitions faster than reading files |
| `edit` | Apply a unique search/replace patch | Constrained writes, easy to review and undo |
| `bash` | Execute tests, linters, or `git` | External verification loop |
| `todo` | Maintain a task checklist | Keeps long multi-file edits coherent |

Omitting web-search/browser tools by default removes a huge source of **prompt injection** (malicious hidden instructions inside web pages) and data **exfiltration** (leaking local secrets over the network).

Two rules keep the toolset reliable:

- **No overlap:** Reserve `grep` for searching code and `bash` strictly for running tests/commands.
- **Poka-yoke the arguments:** *Poka-yoke* (Japanese for "mistake-proofing") means designing tool inputs so invalid calls fail fast with a helpful message—for example, rejecting edits unless `old_text` matches exactly once.

## Working implementation: tools + agent loop (`$0` OSS Python)

Below is a working minimal implementation in pure Python (`openai` + `rg` + standard library) ready to run against local **Ollama** or any OpenAI-compatible API:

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

Open `7B–32B` models run the exact same loop cleanly when you handle three practical quirks:

1. **Raise Ollama's context length (`num_ctx`) at the server/model level:** Ollama often defaults to a `2K–4K` context window—and its `/v1/chat/completions` route silently ignores per-request `options.num_ctx`. Start Ollama with `OLLAMA_CONTEXT_LENGTH=32768 ollama serve` (or bake `PARAMETER num_ctx 32768` into a `Modelfile`) while watching **KV cache** (Key-Value attention memory) limits in [LLM Inference Internals](../tutorials/llm-inference-internals.md).
2. **Use unique search-and-replace instead of unified line-number diffs:** Smaller models often miscount **unified diff** line headers (`@@ -42,7 +42,9 @@`). Requiring exact unique `old_text` → `new_text` matching catches ambiguity before modifying disk.
3. **Keep `temperature=0` and include a compact AST repo outline:** Generating a small Python `ast` / `rg --files` map on turn 1 saves smaller models 3–4 wasted search calls.

## Context is the product

The model only reasons over what the harness puts into its context window. Allocate a deliberate token budget:

| Component | Budget | Refresh |
| --- | --- | --- |
| System prompt | `1–2k` tokens | Per release |
| `AGENTS.md` / `CLAUDE.md` | `1–3k` tokens | Every session |
| Tool definitions | `1k` tokens | Per release |
| Repo map or file tree | `1–2k` tokens | Every session |
| Recent messages | `10–20k` tokens | Every turn |
| Tool outputs | `5–10k` tokens | Capped per call |
| Retrieved files | `20–40k` tokens | Just in time |

Instead of pre-embedding your entire repository into a vector store, a local agent works better with **just-in-time retrieval** (`glob` + `grep`). There is zero index lag, so the agent always reads your exact uncommitted edits on disk.

## Compaction is not optional

Long coding sessions accumulate stack traces, file slices, and test logs. As context fills, model accuracy drops—a phenomenon called **context rot**.

Apply **compaction** (shrinking old conversation state) in three steps:

1. **Cap tool output:** Truncate giant command logs to the first and last lines.
2. **Clear stale tool results:** Drop old raw file dumps once the agent moves to another module.
3. **Summarize and restart:** When approaching the context limit, summarize architectural decisions, remaining bugs, and active files, then restart cleanly with that summary plus the 5 most recently edited files (and optionally a `NOTES.md` scratchpad; see [Agent Memory](../tutorials/agent-memory.md)).

## Permissions and checkpoints

Two safety layers solve two distinct risks:

- **Permissions** control what may run *before* execution (`Plan` = read-only exploration, `Manual` = ask before every edit/command, `Accept edits` = auto-apply file edits, `Auto` = policy classifier). Build `Manual` and `Plan` first, always show the exact diff, and allowlist exact commands (`pytest`, `git diff`) rather than wildcards (`npm *`).
- **Checkpoints** make recovery instant *after* a bad edit by copying each target file to `.agent_checkpoints/` before writing—independent of `git`, so your own dirty uncommitted changes stay safe.

## The safety model

Coding agents read untrusted text constantly: issue descriptions, third-party READMEs, and dependency error messages. Four simple code rules prevent accidents:

- **No network tools by default:** Exclude `curl`, `wget`, and web fetchers unless strictly needed.
- **Scope the shell:** Run inside the repo root with strict timeouts, zero `sudo`, and an explicit destructive-command deny list.
- **Protect secrets:** Block reads of `.env` and credential folders, and redact keys from logs.
- **Gate irreversible actions:** Always ask confirmation for `git push`, database migrations, or package publishes.

Never write security rules only in system prompts—enforce them in Python functions that cannot be talked around (see [Agent Security](../tutorials/agent-security.md)).

## Tests are the stop condition

This harness follows the **evaluator-optimizer** loop: the model edits code, and your deterministic test suite acts as the objective evaluator. Define "done" via four checks:

1. Targeted tests pass, followed by the full suite.
2. Linter and type checker pass.
3. The diff touches only relevant files.
4. No unapproved dependencies were added.

Feed raw test stderr back verbatim (do not summarize tracebacks away) and cap automatic retries at `3` attempts before asking the human.

## The cost model

Even when using free local models—or if you switch `LLM_BASE_URL` to a paid API for hard bugs—track token usage with one formula:

```text
monthly cost =
  sessions × turns_per_session
  × (cached_input × cache_price + fresh_input × input_price + output × output_price)
  + retries
```

Keep system prompts, tool schemas, and `AGENTS.md` identical at the start of every turn to maximize **prompt caching**, route simple searches to small models, cap `max_turns`, and compact history at `80%` of the window.

## Evaluate it on your own history

Your git history is a free benchmark. Pick `20` past bug-fix commits, check out each parent commit, give the agent the commit message, and measure:

| Metric | What it measures |
| --- | --- |
| **Success rate** | Share of tasks passing tests with an acceptable diff |
| **Intervention rate** | How often you had to steer or rescue the loop |
| **Turns per task** | Loop efficiency |
| **Cost per task** | Total token cost per completed fix |
| **Time to green** | Speed compared to fixing it manually |

Keep `5` **holdout** commits you never look at while tuning prompts, so you do not **overfit** (optimize only for memorized examples).

## Failure paths

| Failure | Detection | Response |
| --- | --- | --- |
| Context overflow | Token count nears window | Compact history, preserve recent files |
| Tests keep failing | Retry counter hits `3` | Stop loop and show diff + failure log |
| File edited externally | Content hash mismatch | Re-read file before proposing a new edit |
| Command hangs | `subprocess` timeout | Kill child process and report output |
| Destructive command | Deny-list match | Block execution and ask user |
| Bad edit | Tests fail or human rejects | Restore pre-edit file checkpoint |
| Secret in output | Regex match on key patterns | Redact before sending to model or logs |

## Rollout

1. **Read-only Q&A** (`read`, `glob`, `grep` only).
2. **Plan mode** (propose diffs without touching disk).
3. **Edits with approval** (checkpoints enabled, manual test runs).
4. **Allowlisted commands** (`pytest`, `git status`, `git diff`).
5. **Auto-run tests** after approved edits.

## What changes at team scale

Moving from a laptop tool to a shared team service does not change the core loop—it wraps it in a **control plane** (central management layer): per-user authentication, isolated remote sandboxes, shared audit logs, cost attribution, and **CI (Continuous Integration)** hooks running automatically on pull requests.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Agent reads entire files blindly | No search-first discipline | Instruct `grep`/`glob` first and cap `read_file` to ~200 lines |
| Quality degrades mid-session | Context rot from verbose logs | Cap command outputs and clear old tool results |
| Agent repeats the same broken edit | No retry cap | Halt after 3 failures and hand off to human |
| Edits fail or corrupt lines | Stale view or fuzzy unified diff | Require unique `old_text` match and re-read on error |
| Approval fatigue | Prompting on harmless read commands | Allowlist safe read/test commands; use Plan mode first |
| Token bill spikes (on cloud tiers) | Unbounded turns or exploration | Enforce `max_turns` and per-task token budgets |
| Prompt injection inside a README | Untrusted file treated as instructions | Disable network tools and enforce permissions in Python |
| Cannot undo broken changes | No pre-edit snapshot | Save file checkpoint before every write |

## A checklist

- Is the toolset minimal (`read`, `glob`, `grep`, `edit`, `bash`, `todo`) with zero overlap?
- Does the agent load repo conventions (`AGENTS.md`) once at session start?
- Does it search just in time on the live working tree?
- Are command outputs capped and older tool outputs cleared during compaction?
- Can every file write be rewound independently of `git`?
- Are security boundaries enforced in Python code rather than prompt text?
- Do automated tests define "done" with a 3-attempt retry limit?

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

- **Harness** — the software wrapper around the LLM that supplies tools, builds context, and checks permissions.
- **Agentic loop** — repeating cycle of gather context, execute tool, verify result, and iterate.
- **AST (Abstract Syntax Tree)** — structured tree of functions, classes, and imports parsed from source code.
- **`ripgrep` (`rg`)** — fast recursive text search CLI tool that respects `.gitignore` rules automatically.
- **Checkpoint** — pre-edit copy of a file allowing instant rollback without touching `git`.
- **Compaction** — shrinking conversation history (dropping stale tool outputs or summarizing) to prevent **context rot**.
- **Poka-yoke** — mistake-proofing tool schemas and arguments so invalid actions fail immediately with clear guidance.

## Wrapping up

A personal coding agent is a compact program with four serious parts: a minimal toolset, a context builder that searches just in time, a code-enforced permission gate backed by checkpoints, and automated tests as the stop condition. Get those four layers right and local or cloud models swap cleanly; get them wrong and a smarter model just breaks files faster.

## Sources

- Claude Code docs, [How Claude Code works](https://code.claude.com/docs/en/how-claude-code-works) — the agentic loop, tool categories, sessions, context compaction, checkpoints, and permission modes.
- Anthropic, [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), September 2025 — context rot, minimal toolsets, just-in-time retrieval, compaction, note-taking, and subagents.
- Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents), December 2024 — evaluator-optimizer, tool design, and the case for the simplest architecture.
- Anthropic, [Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents) — tool descriptions, non-overlapping tools, and token-efficient returns.
