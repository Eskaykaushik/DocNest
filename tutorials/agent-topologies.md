# Agent Topologies: Pipelines, Supervisors, Handoffs & Swarms

When teams build their first **AI agent** (software where an **LLM**, or Large Language Model, decides which actions or tools to run in a loop), they usually put everything into one prompt and one `while` loop. As tasks grow, they often jump straight to "five agents chatting in a group" without choosing a structure.

The structure that connects prompts, models, tools, and subagents is the **agent topology**—the communication graph deciding *who talks to whom, who can see which **context** (active input text), and who decides when the work is done*. Picking the right topology solves half of your reliability, latency, and cost problems before you write orchestration code.

```callout
**In one sentence:** an agent topology is the wiring diagram of your system—pick the simplest graph whose edges match how decisions actually depend on each other.
```

## Before we start

You only need basic familiarity with single tool-calling loops (see [Function Calling with LLM APIs](../tutorials/function-calling.md) or [Building Stateful Workflows with LangGraph](../tutorials/langgraph.md)) to follow this page. Five plain terms carry every topology below:

- **Node:** one step or **agent** (an LLM paired with instructions and tools) that reads an input and produces an output or decision.
- **Edge (control flow vs. data flow):** an arrow showing **control flow** (who runs next) and **data flow** (what text or structured record passes between nodes).
- **Context isolation:** giving a worker its own clean **context window** (the finite text buffer an LLM reads per call) so noise from unrelated steps does not distract it.
- **Coordination overhead:** extra LLM calls, tokens, and failure points spent passing messages and reconciling results rather than doing the work itself.
- **Critical path:** the longest chain of sequential steps from user request to final reply—determining your minimum user wait time even when parallel branches run concurrently.

## Workflows vs. autonomous topologies

Before wiring multiple agents, separate **deterministic workflows** (where your Python code fixes the edges in advance) from **agentic topologies** (where an LLM chooses which edge to traverse at runtime):

| Dimension | Deterministic Workflow | Autonomous Agent Topology |
| --- | --- | --- |
| **Who picks the next step?** | Your code (fixed graph or explicit `if/else` router) | The LLM at runtime, based on intermediate outputs |
| **Predictability & testing** | High—every branch can be unit-tested cleanly | Lower—paths vary run to run on the same input |
| **Token cost** | Low and bounded (`1×–3×` a single call) | Higher (`4×–15×` when multiple loops or subagents run) |
| **Best fit** | Known repeatable stages (ingest → classify → draft → check) | Open-ended tasks where the steps depend on what tools discover |

A useful rule from production engineering: **use a workflow topology whenever you can draw the flowchart on a whiteboard; promote an edge to an agent decision only where static rules break.**

## Deterministic workflow topologies

Most real-world AI systems do not need autonomous swarms. Four lightweight workflow shapes handle the majority of production workloads cleanly.

### 1. Single-agent loop (baseline)

One LLM sits in a loop with a small set of tools (`read`, `search`, `calculate`) until it returns a final answer. There is zero inter-agent **handoff** (passing control from one agent to another), so every tool output lives in one shared history.

- **Use when:** steps depend tightly on each other (like editing interrelated code files) and fit inside one context window.
- **Skip when:** tool outputs flood the window or independent subtasks could run concurrently.

### 2. Sequential pipeline (prompt chaining)

Work flows straight through fixed stages (`A → B → C`), often with a deterministic **programmatic gate** (a schema or code check) between steps. Each stage receives only the structured artifact produced by the previous stage rather than the whole raw history.

- **Use when:** a task decomposes cleanly into fixed steps—for example, *extract fields → validate against database → draft reply*.
- **Skip when:** early uncertainty requires looping back or skipping stages dynamically.

### 3. Router (classifier dispatch)

A fast, cheap entry node classifies the incoming request and sends it down **one** specialized branch. Each downstream branch runs a focused prompt, narrow tool list, and appropriately sized model (for instance, routing billing questions to a refund workflow and technical bugs to a docs retriever).

- **Use when:** incoming traffic mixes distinct intent categories that would bloat one giant system prompt.
- **Skip when:** single requests regularly span three or more categories at once.

### 4. Parallel fan-out (map-reduce & voting)

A splitter sends independent pieces to multiple workers **concurrently**, then an aggregator merges or votes on the results:

- **Sectioning:** split one large job into non-overlapping slices (e.g., summarizing 10 contract chapters in parallel, or running safety guardrails alongside generation).
- **Voting:** run the same hard prompt $k$ times (or across different models) and keep the consensus or highest-scoring answer.

### 5. Evaluator-optimizer (generator–critic loop)

One node generates a candidate artifact, a second node grades it against explicit criteria (or runs unit tests/linters), and a bounded back-edge sends failures back for revision up to `max_iters`.

```mermaid
graph TD
    subgraph Pipeline["Sequential Pipeline"]
        PI[/"Input"/] --> P1("Extract")
        P1 --> PG("Validate<br/>Gate")
        PG --> P2("Draft<br/>Reply")
    end

    subgraph Router["Router Dispatch"]
        RI[/"Query"/] --> RC{{"Intent<br/>Router"}}
        RC -->|billing| RB("Billing<br/>Flow")
        RC -->|tech| RT("Docs<br/>RAG")
    end

    subgraph EvalLoop["Evaluator-Optimizer"]
        EI[/"Task"/] --> EG(("Generator"))
        EG --> EV("Critic /<br/>Tests")
        EV -->|pass| EO[/"Approved"/]
        EV -.->|"fail &lt; max"| EG
    end
```

Notice how none of these four shapes require agents negotiating with each other. Every loop has an explicit code-enforced exit, and latency stays predictable.

## Multi-agent topologies

When one context window cannot hold all tool outputs—or when security requires separating permissions across roles—you move into **multi-agent topologies**. Click nodes in the interactive topology map below to trace 1-hop and 2-hop communication paths across the four main multi-agent shapes.

```kg
{
  "title": "Multi-Agent Topologies: Communication & Control Paths (Click a node to trace)",
  "height": 450,
  "types": {
    "Supervisor": { "color": 4, "badge": "HUB" },
    "SubLead": { "color": 2, "badge": "MGR" },
    "Worker": { "color": 3, "badge": "WRK" },
    "Peer": { "color": 5, "badge": "SWM" },
    "Board": { "color": 1, "badge": "BLK" }
  },
  "nodes": [
    { "id": "sup", "label": "Central Supervisor", "type": "Supervisor", "props": { "topology": "Hub-and-Spoke", "edges": "O(n)", "owns_done": "yes" } },
    { "id": "sw1", "label": "Search Worker", "type": "Worker", "props": { "topology": "Hub-and-Spoke", "context": "isolated" } },
    { "id": "sw2", "label": "SQL Worker", "type": "Worker", "props": { "topology": "Hub-and-Spoke", "context": "isolated" } },
    { "id": "mgr", "label": "Root Planner", "type": "Supervisor", "props": { "topology": "Hierarchical Tree", "depth": "2 tiers" } },
    { "id": "lead_a", "label": "Code Sub-Lead", "type": "SubLead", "props": { "topology": "Hierarchical Tree", "manages": "workers" } },
    { "id": "lead_b", "label": "Docs Sub-Lead", "type": "SubLead", "props": { "topology": "Hierarchical Tree", "manages": "workers" } },
    { "id": "hw1", "label": "Test Runner", "type": "Worker", "props": { "topology": "Hierarchical Tree", "parent": "Code Sub-Lead" } },
    { "id": "hw2", "label": "Spec Reader", "type": "Worker", "props": { "topology": "Hierarchical Tree", "parent": "Docs Sub-Lead" } },
    { "id": "p_triage", "label": "Triage Peer", "type": "Peer", "props": { "topology": "Handoff Swarm", "transfer": "direct state" } },
    { "id": "p_refund", "label": "Refund Peer", "type": "Peer", "props": { "topology": "Handoff Swarm", "max_hops": 4 } },
    { "id": "p_tech", "label": "Tech Peer", "type": "Peer", "props": { "topology": "Handoff Swarm", "max_hops": 4 } },
    { "id": "board", "label": "Shared Blackboard", "type": "Board", "props": { "topology": "Mesh / Blackboard", "edges": "O(n^2) risk" } }
  ],
  "edges": [
    { "from": "sup", "to": "sw1", "label": "DELEGATES", "props": { "payload": "bounded task" } },
    { "from": "sup", "to": "sw2", "label": "DELEGATES", "props": { "payload": "bounded task" } },
    { "from": "mgr", "to": "lead_a", "label": "ASSIGNS_GROUP", "props": { "scope": "repo edits" } },
    { "from": "mgr", "to": "lead_b", "label": "ASSIGNS_GROUP", "props": { "scope": "doc search" } },
    { "from": "lead_a", "to": "hw1", "label": "SPAWNS", "props": { "depth": 2 } },
    { "from": "lead_b", "to": "hw2", "label": "SPAWNS", "props": { "depth": 2 } },
    { "from": "p_triage", "to": "p_refund", "label": "HANDOFF_TO", "dashed": true, "props": { "control": "transfers user" } },
    { "from": "p_triage", "to": "p_tech", "label": "HANDOFF_TO", "dashed": true, "props": { "control": "transfers user" } },
    { "from": "p_refund", "to": "p_tech", "label": "ESCALATES_TO", "dashed": true, "props": { "guard": "max_hops" } },
    { "from": "p_refund", "to": "board", "label": "READS_WRITES", "dashed": true, "props": { "pattern": "shared scratchpad" } },
    { "from": "p_tech", "to": "board", "label": "READS_WRITES", "dashed": true, "props": { "pattern": "shared scratchpad" } }
  ]
}
```

### 6. Supervisor / orchestrator-worker (hub-and-spoke)

A central **supervisor** (orchestrator) plans the steps, delegates scoped tasks to specialized **workers** (subagents), collects their structured summaries, and owns the final reply. Workers never talk directly to each other—every edge goes through the hub (`O(n)` connections for $n$ workers).

- **Strength:** Clear ownership, clean **context isolation** (workers see only their assignment), and easy enforcement of budgets and security boundaries.
- **Weakness:** The hub becomes a latency and context bottleneck once too many workers send long results back.

### 7. Hierarchical tree

When a single supervisor manages more than ~8–10 tools or workers, its own prompt saturates. A **hierarchical tree** inserts mid-level **sub-leads** (`Root Planner → Sub-Lead → Leaf Workers`), where each sub-lead compresses its team's findings before reporting upward.

- **Strength:** Scales to broad research or multi-repo tasks without flooding the root context window.
- **Weakness:** Every extra tree tier adds round-trip latency and **telephone-game drift** (subtle details dropped at each summarization boundary). Always cap maximum recursion depth explicitly.

### 8. Peer-to-peer handoff (swarm)

Instead of returning to a central boss after every step, **Agent A transfers active control and conversation state directly to Agent B** (for example, a Triage agent hands the user straight to a Billing agent via a `transfer_to_billing()` tool). Only one peer speaks to the user at a time.

- **Strength:** Lower latency for multi-turn conversational routing because you skip an extra supervisor hop on every user message.
- **Weakness:** Without a strict **hop budget** (`max_hops`), two uncertain peers can ping-pong the user back and forth endlessly.

### 9. Mesh / shared blackboard

In a **mesh** or **blackboard** topology, peer agents read from and append findings to a shared workspace (a central state board or event log) and decide autonomously when to act next. In a full mesh of $n$ agents, potential interaction paths grow quadratically ($O(n^2)$).

- **Strength:** Handles emergent, non-linear collaboration (such as exploratory multi-hypothesis debugging) where no fixed order exists upfront.
- **Weakness:** Hardest to debug, highest token cost, and prone to conflicting writes or premature termination unless one designated verifier owns completion.

## Choosing the right topology (trade-off matrix)

Use this matrix to compare topologies before writing framework or API glue:

| Topology | Context Isolation | Coordination Overhead | Critical-Path Latency | Token Cost | Best For | When to Skip |
| --- | --- | --- | --- | --- | --- | --- |
| **1. Single loop** | None (1 window) | Zero | Low (`1` loop) | `1×–4×` | Tightly coupled edits & small tasks | Context fills up or tools conflict |
| **2. Pipeline** | High (per stage) | Very low | Sum of stages | `1×–2×` | Fixed, repeatable transformations | Unpredictable branching required |
| **3. Router** | High (per route) | Low (`+1` hop) | `2` hops | `~1.2×` | Multi-intent support & model tiering | Requests mix 3+ intents at once |
| **4. Parallel fan-out** | Complete | Low (`1` merge) | Slowest branch | `k×` | Independent search, docs, or voting | Subtasks depend on each other |
| **5. Evaluator-optimizer** | Medium | Bounded (`max_iters`) | `2 × iterations` | `2×–6×` | Code + tests, verifiable formatting | Subjective criteria with no clear rubric |
| **6. Supervisor (hub)** | High | $O(n)$ hub calls | Depth `2` + serial turns | `4×–15×` | Multi-source research & tool isolation | One agent with a bigger prompt suffices |
| **7. Hierarchical tree** | Very high | Tree depth × fan-out | Depth $\ge 3$ | `10×–25×` | Very large multi-domain workloads | Small tasks (adds needless latency) |
| **8. Peer handoff** | Shared thread | Low per turn | `1` active peer | `2×–6×` | Conversational specialist switching | Needs centralized synthesis of 3+ tools |
| **9. Mesh / blackboard** | Shared board | $O(n^2)$ risk | Unpredictable | High | Open-ended multi-perspective synthesis | Production flows needing strict SLAs |

## How topology changes your code

Notice the structural difference below between a **Router + Parallel Fan-Out** (deterministic edges, bounded critical path) and a **Peer Handoff Swarm** (dynamic control transfer guarded by `max_hops`). Neither requires a heavy framework to reason about clearly:

```python tabs
# Topology A: Router + Parallel Fan-Out (deterministic control flow)
import asyncio

async def run_fanout_topology(query: str) -> dict:
    # 1. Router picks which specialists apply (can select 1 or both)
    routes = await classify_routes(query)  # e.g., ["pricing", "policy"]

    # 2. Independent branches run concurrently with isolated contexts
    tasks = [run_specialist(route, query) for route in routes]
    findings = await asyncio.gather(*tasks)

    # 3. Single synthesizer merges bounded structured findings
    return await synthesize_answer(query, findings)
```

```python tabs
# Topology B: Peer-to-Peer Handoff Loop (dynamic control transfer)
def run_handoff_topology(user_msg: str, agents: dict, max_hops: int = 4) -> str:
    current = "triage"
    history = [{"role": "user", "content": user_msg}]

    for _ in range(max_hops):
        reply = agents[current].step(history)
        if reply.handoff_to:
            # Transfer live state directly to the next peer (no central hub)
            history.append({"role": "system", "content": f"Handoff: {current} -> {reply.handoff_to}"})
            current = reply.handoff_to
            continue
        return reply.text

    # Deterministic safety net when peers ping-pong
    return agents["fallback_summary"].summarize(history)
```

Two design invariants jump out immediately:
1. In **Topology A**, the code owns the graph—so `asyncio.gather` keeps latency equal to the slowest branch and guarantees termination in three hops.
2. In **Topology B**, peers decide the next edge—so you **must** enforce `max_hops` and a deterministic fallback outside the LLM prompts.

## Common failure modes

| Failure Mode | Topology Most Affected | Why It Happens | Concrete Fix |
| --- | --- | --- | --- |
| **Ping-pong handoff loop** | Peer handoff / Mesh | Two peers keep transferring edge cases to each other without solving them | Enforce `max_hops`, track visited agents, and disallow immediate reverse handoffs |
| **Telephone-game compression loss** | Sequential pipeline / Hierarchy | Each hop summarizes prose freely and drops exact IDs, dates, or constraints | Pass typed JSON schemas alongside prose; preserve source citations across hops |
| **Supervisor context thrashing** | Hub-and-spoke / Hierarchy | Workers dump raw logs or multi-page transcripts back to the lead | Require bounded structured worker outputs + artifact URIs |
| **Edit / state conflict** | Parallel fan-out / Mesh | Two concurrent agents modify the same file or record with conflicting assumptions | Never parallelize stateful writes to the same artifact; serialize writes through one owner |
| **Premature termination** | Mesh / Critic loops | A worker or debater stops early before verifying all user constraints | Give exactly **one** designated node (supervisor or verifier) permission to emit final `DONE` |
| **Over-topologized latency** | Hierarchy / Multi-agent | Using 4 agents in series for a task 1 well-prompted call handles in 800 ms | Benchmark every multi-agent topology against a single-agent baseline on latency and pass rate |

## A checklist

- Can a **single-agent loop** or **2-step pipeline** solve this reliably? Start there before adding extra agents.
- Are parallel branches truly **independent and read-only** (no conflicting edits to shared state)?
- Does every cyclic edge (evaluator-optimizer, handoff swarm, hierarchy) have a hard **`max_iters` / `max_hops` / `max_depth`** cap in code?
- Do inter-agent edges pass **typed structured payloads** instead of sprawling raw chat transcripts?
- Is **exactly one node** clearly responsible for verifying completion and stopping the run?
- Does your **observability trace** (step-by-step execution log) capture which edge fired, token cost per branch, and why handoffs occurred?

## Worked example

````worked
title: Choosing a topology for an Automated PR Review & Fix assistant

### Problem
A developer team wants an AI assistant that inspects every incoming code Pull Request (PR) for (a) security bugs, (b) style/lint issues, and (c) missing test coverage—and drafts a verified patch when tests fail. An engineer initially proposes a 4-agent **Mesh / Blackboard** where Security, Lint, Test, and Patcher agents chat freely until consensus. Why does the Mesh fail, and what topology should replace it?

### Given
- Read checks (Security, Lint, Test coverage) do not modify files and are independent of each other.
- Drafting a patch **modifies code** and can be verified deterministically by running `pytest`.
- Latency budget: `< 25 s` per PR; token budget: `<= 60k` tokens per PR.

### Find
The optimal hybrid topology and its critical-path hop count vs. the proposed Mesh.

### Step: Separate read-only analysis from stateful code edits
Running Security, Lint, and Test coverage in parallel (**Parallel Fan-Out / Sectioning**) eliminates sequential wait time without write conflicts because none of the three edit files.

### Step: Route findings into a bounded Evaluator-Optimizer for patching
Once the three read-only checks merge into a structured issue list, a single **Patcher** generates a diff and a deterministic **Test Gate (`pytest`)** verifies it in a bounded **Evaluator-Optimizer** loop (`max_iters = 2`). Splitting patching across parallel agents would cause conflicting file edits.

### Step: Compare critical path and coordination overhead
- **Proposed 4-agent Mesh:** `4 × 3 = 12` pairwise communication paths ($O(n^2)$), unpredictable consensus turns (`8–15` LLM calls), and high risk of Security and Patcher talking past each other.
- **Hybrid Topology (Parallel Fan-Out → Merge → Bounded Evaluator-Optimizer):** `1` parallel wave (`max(security, lint, test)` latency) + at most `2` patch-and-test cycles (`<= 5` total LLM calls), zero write conflicts, and a deterministic exit (`pytest` pass or `max_iters = 2`).

### Answer
Replace the 4-agent Mesh with a **Parallel Fan-Out (3 read-only reviewers) → Programmatic Merge → Bounded Evaluator-Optimizer (1 Patcher + `pytest` gate, `max_iters=2`)**.

### Takeaway
Good real-world systems rarely pick one pure textbook diagram—they compose **parallel fan-out for independent reads** with **single-writer bounded loops for stateful edits**.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "When should you prefer a deterministic workflow topology (Pipeline or Router) over an autonomous multi-agent Mesh?",
      "options": [
        "Only when your budget exceeds $10 per request",
        "Whenever the stages and decision branches can be drawn clearly in advance, giving lower cost and higher testability",
        "Only when you have zero Python code",
        "Never—meshes always outperform fixed pipelines"
      ],
      "answer": 1,
      "why": "Fixed workflow edges let your code control routing, enforce validation gates, and keep token costs and latency predictable."
    },
    {
      "q": "Why should you avoid running multiple parallel subagents that directly edit the same source-code files?",
      "options": [
        "Parallel subagents cannot read strings",
        "Actions carry implicit decisions—concurrent writers make conflicting assumptions and create broken merges",
        "Python `asyncio` locks out file reads",
        "Hub-and-spoke topologies forbid JSON outputs"
      ],
      "answer": 1,
      "why": "Parallel fan-out works best for independent, read-heavy work; stateful edits to shared artifacts should be serialized through a single writer or bounded loop."
    },
    {
      "q": "What is the primary operational failure mode of a Peer-to-Peer Handoff (Swarm) topology if left unguarded?",
      "options": [
        "Subagents lose syntax highlighting",
        "Peers ping-pong control back and forth indefinitely when neither is confident, requiring an explicit `max_hops` cap in code",
        "It forces `temperature=0` on all calls",
        "It turns off all tool definitions"
      ],
      "answer": 1,
      "why": "Without a code-enforced `max_hops` limit and fallback path, decentralized peer handoffs can cycle endlessly."
    },
    {
      "q": "In a Hub-and-Spoke (Supervisor) topology, when does a Hierarchical Tree (adding sub-leads) become worth its extra latency?",
      "options": [
        "On every single-turn chatbot question",
        "When the number of workers/tools grows large enough (e.g., >8–10) that one supervisor's context window saturates",
        "Whenever you want zero coordination overhead",
        "To disable context isolation"
      ],
      "answer": 1,
      "why": "Sub-leads compress findings for groups of workers before reporting up, trading extra hop latency for manageable root context size."
    }
  ]
}
```

## Glossary

- **Agent topology:** the directed graph of prompts, models, workflows, and agents specifying control flow, data flow, and completion ownership.
- **Pipeline (prompt chaining):** a linear sequence of stages where each node transforms and passes a structured artifact to the next.
- **Router:** an entry classifier node that dispatches each request to one specialized downstream branch.
- **Fan-out / fan-in (map-reduce):** running independent subtasks concurrently across branches and merging their results at a barrier.
- **Evaluator-optimizer:** a bounded cyclic topology pairing a generator with a critic or automated test gate.
- **Supervisor (hub-and-spoke):** a central orchestrator delegating isolated tasks to workers and owning synthesis.
- **Peer handoff (swarm):** decentralized transfer of live control and conversation state directly from one specialist agent to another.
- **Blackboard / mesh:** a shared state workspace where multiple agents read and write asynchronously without a fixed central controller.

## Wrapping up

An agent topology is a control-flow and context-isolation decision, not a badge of sophistication. Start with a single loop or deterministic workflow (pipeline, router, parallel fan-out, evaluator-optimizer), promote to a hub-and-spoke supervisor or peer handoff only when context isolation or specialization demands it, and keep every cycle bounded in code.

Next, see how to engineer parallel fan-out safely in production—covering `asyncio` concurrency caps, token budgets, and the 150-trace MAST failure study—in [Multi-Agent Orchestration](../tutorials/multi-agent-orchestration.md), and how to move long-running topologies onto durable queues and checkpoints in [Distributed Agent Execution & Durable Workflows](../tutorials/distributed-agent-execution.md). For bounding tool permissions across any topology, read [Agent Security](../tutorials/agent-security.md).

## Sources

- Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents), December 2024 — workflows (prompt chaining, routing, parallelization, orchestrator-workers, evaluator-optimizer) vs. autonomous agents.
- LangGraph, [Multi-agent systems](https://docs.langchain.com/oss/python/langgraph/multi-agent) — supervisor, handoffs, hierarchical teams, and network architectures.
- Walden Yan (Cognition), [Don't Build Multi-Agents](https://cognition.ai/blog/dont-build-multi-agents), June 2025 — shared context and implicit decision conflicts in parallel write topologies.
- Cemri et al., [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657), 2025 — MAST taxonomy of coordination and topology design failures.
