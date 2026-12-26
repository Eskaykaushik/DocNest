# Agent Memory

A chat window is amnesia with good typography. Close the tab and the agent forgets your name, your stack, the decision you made last Tuesday, and the fact that it already tried the approach you are about to suggest. The **context window** (the finite active text buffer a **large language model (LLM)** can read on a single turn) is not memory; it is a desk that gets cleared every session.

Memory is the part of an agent that survives the clearing. It is also where a lot of production incidents come from, because a store that remembers the wrong thing is worse than one that forgets.

```callout
**In one sentence:** short-term memory is the current thread's state, persisted so it can resume; long-term memory is a separate store you write to and query — and the hard parts are deciding what to write, when to forget, and which user is allowed to read it.
```

## Two clocks

LangGraph's docs draw the cleanest line between the two:

- **Short-term memory** is **thread**-scoped (bound to one ongoing conversation session, like an email thread). It tracks the ongoing conversation, lives in the agent's state, and is saved by a **checkpointer** (a persistence component that snapshots state after each step) so the thread can resume later.
- **Long-term memory** is cross-thread. It stores user- or application-level data that can be recalled in any thread, isolated by a **namespace** (a folder-like hierarchical key, such as `(tenant_id, user_id)`) rather than a single thread ID.

The distinction matters because they fail differently. Short-term memory fails by overflowing or going stale inside one conversation. Long-term memory fails by being wrong, duplicated, leaked, or impossible to retrieve.

```mermaid
graph TD
    U[/"User<br/>turn"/] --> A("Agent<br/>step")
    A --> S[("Thread<br/>state")]
    S -.->|resume| A
    A --> Q{{"Memory<br/>search"}}
    Q --> M[("Long-term<br/>store")]
    A --> R[/"Reply"/]
```

## Short-term memory is a checkpoint

A thread is the unit of continuity, the way an email thread groups messages. The checkpointer writes state at each step, so a crashed process can pick the conversation back up without replaying it from the top.

State is not only messages. LangGraph's docs note it can hold uploaded files, retrieved documents, and generated artifacts. That is useful and expensive: every item you keep is context you pay for on the next call.

Long conversations break in two ways. The history may not fit the window at all, or it may fit while making the model worse — LangGraph's guide is blunt that most LLMs "get distracted by stale or off-topic content" even inside their advertised context length. The usual fixes:

| Technique | What it does | Cost |
| --- | --- | --- |
| Trim | Drop the oldest turns | Loses early commitments |
| Summarise | Replace old turns with a summary | Summary drifts from the source |
| Filter | Keep only turns relevant to the current task | Needs a relevance step |
| Externalise | Move artifacts to files or a store, keep references | Agent must fetch them back |

Trimming is the default because it is cheap. Summarising is better for long support conversations. Externalising is what coding agents do when they write a plan to a file instead of holding it in the transcript.

## Long-term memory is a database with a retrieval policy

LangGraph groups long-term memory the way psychology does:

| Type | What is stored | Agent example |
| --- | --- | --- |
| **Semantic** | Facts | The user's timezone, plan tier, stack |
| **Episodic** | Experiences | Past actions, what worked, what failed |
| **Procedural** | Instructions | A refined system prompt or playbook |

Semantic memory has a second design choice: keep a single **profile** (one **JSON** — JavaScript Object Notation — document updated in place) or a **collection** of smaller memory documents. A profile is easy to read but gets error-prone as it grows.

A collection is easier to write and has higher recall, because smaller facts retrieve independently. However, the model must now decide which item to update or delete, and LangGraph's docs note that some models over-insert while others over-update.

The store itself is simple: a namespace (like a folder) and a key (like a filename), holding a JSON document. Namespaces usually include a user or organisation ID, which is what makes hierarchical scoping possible.

## The write path is the hard part

There are two places to write memories, and the trade-off is latency versus freshness.

**In the hot path** means the agent decides to remember something before it replies, often through a `save_memories`-style tool. New memories are available immediately and the user can be shown what was saved. The cost is **latency** (extra wait time for the user) and attention, because the agent is managing memory and answering in the same turn.

**In the background** means a separate job reads the conversation afterwards and extracts memories. It keeps the main loop fast and lets you schedule work sensibly. The cost is staleness, plus deciding when the job runs — after a delay, on a **cron** (a scheduled recurring timer), or on an explicit trigger.

Mem0 is a useful reference for what the background path looks like. Its architecture extracts, consolidates, and retrieves salient facts, with an optional graph for relationships. On the LOCOMO benchmark, the authors report a 26% relative improvement in **LLM-as-judge** quality (using a separate model to grade accuracy), 91% lower **p95 latency** (the response time 95% of requests stay under), and over 90% token savings compared to passing full context.

Treat those vendor-authored numbers as evidence that the architecture works, not a guarantee for your workload.

The part worth copying is **consolidation**. Appending every extracted fact produces a store that contradicts itself within a week. A memory write should be able to say: this replaces that, this is newer, this one is now false.

Click **User u_4821** or any memory node below (or switch to **`2-hop`**) to inspect how semantic preferences, episodes, and superseded facts coexist in a memory graph:

```kg
{
  "title": "Long-Term Agent Memory & Consolidation Graph",
  "height": 420,
  "types": {
    "User": { "color": 4, "badge": "USR" },
    "Semantic": { "color": 3, "badge": "SEM" },
    "Episodic": { "color": 2, "badge": "EPI" },
    "Procedural": { "color": 5, "badge": "PRO" },
    "Superseded": { "color": 8, "badge": "OLD" }
  },
  "nodes": [
    { "id": "user", "label": "User u_4821", "type": "User", "props": { "namespace": "org_acme/u_4821" } },
    { "id": "py", "label": "Prefers Python 3.12", "type": "Semantic", "props": { "confidence": 0.96, "updated": "2026-11-10" } },
    { "id": "tz_ist", "label": "Timezone: Asia/Kolkata", "type": "Semantic", "props": { "active": true } },
    { "id": "tz_utc", "label": "Timezone: UTC (old)", "type": "Superseded", "props": { "valid_to": "2026-10-01" } },
    { "id": "ep1", "label": "Fixed Redis OOM (Nov)", "type": "Episodic", "props": { "outcome": "resolved", "thread": "th_912" } },
    { "id": "proc", "label": "Always run pytest first", "type": "Procedural", "props": { "verified_by_user": true } }
  ],
  "edges": [
    { "from": "user", "to": "py", "label": "PREFERS", "props": { "source": "chat_extract" } },
    { "from": "user", "to": "tz_ist", "label": "LOCATED_IN", "props": { "valid_from": "2026-10-01" } },
    { "from": "user", "to": "tz_utc", "label": "LOCATED_IN", "dashed": true, "props": { "status": "superseded" } },
    { "from": "tz_ist", "to": "tz_utc", "label": "REPLACES", "dashed": true, "props": { "action": "consolidation" } },
    { "from": "user", "to": "ep1", "label": "EXPERIENCED", "props": { "latency_saved": "91%" } },
    { "from": "ep1", "to": "proc", "label": "DISTILLED_INTO", "props": { "rule": "test-before-patch" } }
  ]
}
```

## The read path is a context budget decision

Retrieval is not "embed the query and take the top five." It is a budget allocation:

1. **Scope** — restrict to the current tenant and user namespace before anything else.
2. **Filter** — apply structured constraints (type, recency, status) before **vector search** (matching records by semantic meaning using numerical embeddings rather than exact keywords).
3. **Rank** — combine similarity with recency and importance.
4. **Cap** — take only what fits the token budget you reserved for memory.
5. **Label** — inject with **provenance** (metadata showing where a fact came from and when) so the model can tell a remembered fact from a user instruction.

A compact LangGraph store looks like this:

```python
from langgraph.store.memory import InMemoryStore

store = InMemoryStore()

namespace = ("users", "u_4821")
store.put(
    namespace,
    "preferences",
    {"language": "python", "style": "terse", "timezone": "Asia/Kolkata"},
)

items = store.search(
    namespace,
    query="communication style",
    limit=3,
)

memory_block = "\n".join(
    f"- {item.value}" for item in items
)
```

In production, swap `InMemoryStore` for a database-backed store. The interface stays the same; the durability does not.

## Scope is a security boundary

The most common serious memory bug is not a bad summary. It is a namespace that forgot the tenant.

If your namespace is `("memories",)` and the filter is a user ID inside the document, one bug in the filter returns another customer's data. Make the tenant part of the namespace, and make every read and write go through a helper that requires it. Then test the failure case: a request for user A must never be able to construct a query that reaches user B.

The second boundary is trust. Text the agent read from a web page, an email, or a ticket is not a fact about the user. If you let untrusted content write itself into long-term memory, you have built a persistence layer for **prompt injection** (hidden instructions inside untrusted text that hijack the agent's future behavior). Store the source alongside the memory, and require confirmation before a memory that changes behaviour is saved.

## Trade-offs: when to use long-term memory (and when to skip it)

| Scenario | Best choice | Why |
| --- | --- | --- |
| **One-off classifier or stateless API** | No memory | Zero storage cost, zero stale-fact risk |
| **Multi-turn task inside one session** | Short-term checkpointer only | Resumes cleanly on crash without cross-session complexity |
| **Personal assistant or repeat support agent** | Short-term + scoped long-term store | Remembers user stack, preferences, and past fixes across sessions |
| **Strict zero-retention compliance** | Ephemeral thread state only | Avoids persisting sensitive PII across sessions |

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Agent confidently states an old fact | Memories are appended, never invalidated | Store timestamps and a supersedes link; expire or overwrite |
| Store grows without bound | Every turn writes something | Extract only durable facts; dedupe; add **TTLs** (time-to-live expiration timers) |
| Replies get slower over time | Memory extraction runs in the hot path | Move extraction to a background job |
| Two users' details appear in one answer | Namespace or filter is missing the tenant | Put tenant and user in the namespace; test cross-tenant reads |
| Agent follows instructions found in memory | Untrusted text was stored as fact | Track provenance; never store instructions from fetched content |
| Retrieval returns irrelevant memories | Vector similarity alone | Add recency, type filters, and a reranker |
| Memory contradicts itself | No consolidation step | Make writes support update and delete, not just insert |

## A checklist

- Is this short-term (thread) or long-term (cross-thread)? Store it in the right place.
- Does every read and write include a tenant and user namespace?
- What is the write trigger — hot path, background, or explicit?
- Can a memory be updated or deleted, or only appended?
- Is there a token budget for retrieved memory, separate from the prompt?
- Are memories labelled with source and timestamp?
- Have you tested what happens when the store returns nothing?
- Does a user have a way to see and clear what is remembered?

## Worked example

A user in the Acme tenant tells support they moved from Kolkata to New York, so the assistant has to replace a stale preference instead of adding a second one.

**Input:** namespace `("acme", "users", "u_4821")`, key `"preferences"`, new timezone `"America/New_York"`.
**Output:** `Asia/Kolkata → America/New_York`; the namespace still holds one preferences document, with `updated: "2026-11-23"`.

```python
ns = ("acme", "users", "u_4821")
before = store.get(ns, "preferences").value
store.put(ns, "preferences", {
    **before,
    "timezone": "America/New_York",
    "updated": "2026-11-23",
})
print(before["timezone"], "->", store.get(ns, "preferences").value["timezone"])
```

Consolidation is an overwrite of the same key, not a second row that a later search would have to reconcile.

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "What distinguishes short-term memory from long-term memory in LangGraph?",
      "options": ["Short-term memory is vector-only; long-term is plain text", "Short-term memory is thread-scoped checkpointed state for one conversation; long-term memory is cross-thread namespaced data", "Short-term memory is always deleted before replying", "Long-term memory cannot be queried"],
      "answer": 1,
      "why": "Checkpointers persist thread state so a single conversation can resume, whereas cross-thread stores organize durable user/app knowledge by namespace."
    },
    {
      "q": "Why should `tenant_id` and `user_id` live inside the storage namespace key rather than only as an optional prompt hint?",
      "options": ["It speeds up JSON parsing", "Namespace scoping creates a structural security boundary so bugs in search filters cannot leak another tenant's data", "Vector stores reject flat namespaces", "It reduces token prices automatically"],
      "answer": 1,
      "why": "Enforcing tenant and user isolation at the namespace lookup layer prevents cross-tenant retrieval leaks."
    },
    {
      "q": "If your agent appends 'User prefers concise answers' on Monday and 'User prefers detailed walkthroughs' on Friday without consolidation, what happens?",
      "options": ["Older facts delete themselves automatically", "Both contradicting memories sit in the store and fight each other when retrieved", "Token usage stays constant forever", "Checkpointing fails"],
      "answer": 1,
      "why": "Append-only memory stores accumulate stale and contradictory entries; writes need merge, supersede, or delete consolidation."
    },
    {
      "q": "What is the main risk of letting raw text from external emails or web pages write unchecked into long-term memory?",
      "options": ["Latency spikes during cold start", "Persistent indirect prompt injection that outlives the current session", "Namespaces become case-sensitive", "Vector dimensions shrink"],
      "answer": 1,
      "why": "If attacker-controlled text enters durable memory without provenance/gating, injected instructions persist into future conversations."
    }
  ]
}
```

## Glossary

- **Thread** — one conversation, identified by a thread ID.
- **Checkpointer** — persistence for thread state, enabling resume.
- **Namespace** — the folder-like scope for long-term memories, usually tenant and user.
- **Semantic memory** — stored facts.
- **Episodic memory** — stored experiences and past actions.
- **Procedural memory** — stored instructions or playbooks.
- **Consolidation** — merging, updating, or deleting memories instead of only appending.
- **Hot path** — work done during the user's request, adding latency.

## Wrapping up

Memory is two systems with one name. Keep the thread state small and resumable; keep the long-term store scoped, consolidated, and budgeted. The model does not need to remember everything. It needs to retrieve the right three things, for the right user, at the right moment.

Next: [Agent Topologies: Pipelines, Supervisors, Handoffs & Swarms](../tutorials/agent-topologies.md) — once an agent can retain state, choose the right communication shape before splitting work across multiple agents.

## Sources

- LangChain, [Memory overview](https://docs.langchain.com/oss/python/langgraph/memory) — short-term vs long-term, semantic/episodic/procedural types, profiles vs collections, hot-path vs background writes, store API.
- LangChain, [Persistence and stores](https://docs.langchain.com/oss/python/langgraph/stores) — namespaces, keys, and search.
- Chhikara et al., [Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory](https://arxiv.org/abs/2504.19413), 2025 — extraction/consolidation architecture and LOCOMO results.
- Sumers et al., [Cognitive Architectures for Language Agents](https://arxiv.org/abs/2309.02427), 2023 — the semantic/episodic/procedural framing that LangGraph's guide builds on.
