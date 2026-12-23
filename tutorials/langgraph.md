# Building Stateful Workflows with LangGraph

LangChain agents (covered in the previous tutorial) are great for simple **tool-calling loops** — a pattern where a **large language model (LLM)** picks a Python function to call, your app runs it, and the result goes back to the model until it can answer. But real applications often need more control than a single loop — branching logic, retries that revisit earlier steps, multiple cooperating helpers, or a conversation that pauses for hours and resumes later. This is exactly what **LangGraph** is built for.

LangGraph lets you model your application as a **state graph**: a flowchart of **nodes** (individual Python steps) connected by **edges** (the paths execution can take between them), with a shared **state** record that flows through every step. You don't need prior LangChain experience to follow along — we build one from scratch.

## Setup and core foundations

Before writing code, ground three building blocks in plain English:

- **LLM (Large Language Model)** — an AI model that reads text and generates structured text or decisions.
- **State graph** — a map of steps (**nodes**) and transitions (**edges**) sharing one data object (**state**) so every step reads and updates the same record.
- **Checkpointer** — an optional built-in saver that snapshots the graph's state after each step so long workflows can pause (for example, waiting for human approval) and resume later without restarting.

You will need **Python 3.10 or newer** and an **API key** (a secret password connecting your script to a model provider). Install what you need:

```bash
pip install langgraph langchain-openai
```

## Core concept: why a graph, instead of just a loop?

A standard LangChain agent loop looks like: *ask model → maybe call tool → ask model again → answer*. This works well when the path is simple and mostly linear.

But consider a more realistic workflow: a customer support bot that needs to classify the request first, answer simple questions directly, and route complex questions through a research step. If research comes back empty, it needs to loop back and try a different search before writing the final reply.

That's not a simple loop anymore — it's a **flowchart** with branches and possible cycles. Trying to force this into a single linear agent loop gets messy fast. LangGraph instead lets you draw this flowchart directly in code:

- Each **node** is a Python function that does one job (classify, research, answer, etc.)
- Each **edge** defines what runs next, and can be conditional ("if classification is 'simple', go to answer; otherwise go to research")
- A shared **state** object carries data (like the user's question, retrieved research, and the running conversation) between every node

This mental model — nodes doing work, edges deciding what happens next, state carrying data between them — is really the entire idea behind LangGraph. Everything else is details.

```mermaid
graph TD
    Q[/"Question"/] --> C("Classify")
    C -->|simple| A("Answer")
    C -->|complex| R("Research")
    R -->|empty| S("New<br/>Search")
    S --> R
    R -->|found| A
    A --> O[/"Response"/]
```

## Step 1: Define your state

State is the data structure that every node can read from and write to. In LangGraph, you typically define it as a **`TypedDict`** (a Python dictionary blueprint where every allowed key and its data type are declared up front):

```python
from typing import TypedDict

class SupportState(TypedDict):
    question: str
    category: str
    answer: str
```

Each field here represents something that will be filled in as the graph runs: `question` starts filled in by the user, `category` gets set by a classification step, and `answer` gets set by whichever step produces the final response.

Think of `SupportState` as a shared clipboard that gets passed from node to node — each node can read what's already written on it, and add its own notes before passing it along.

## Step 2: Write your nodes

Each node is just a function that takes the current state and returns the parts of it that changed:

```python
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(model="gpt-4o-mini", temperature=0)

def classify(state: SupportState) -> dict:
    prompt = f"Classify this question as 'simple' or 'complex': {state['question']}"
    result = llm.invoke(prompt)
    category = "simple" if "simple" in result.content.lower() else "complex"
    return {"category": category}

def answer_directly(state: SupportState) -> dict:
    prompt = f"Answer this briefly: {state['question']}"
    result = llm.invoke(prompt)
    return {"answer": result.content}

def research_then_answer(state: SupportState) -> dict:
    # In a real app, this step might call a search tool or database.
    # Here we simulate it by asking the model to reason more thoroughly.
    prompt = f"This is a complex question, answer it in detail: {state['question']}"
    result = llm.invoke(prompt)
    return {"answer": result.content}
```

Notice the pattern: **every node receives the whole state, but only returns the piece it changed.** LangGraph automatically merges that returned dictionary back into the overall state. This keeps each node small and focused — `classify` only cares about setting `category`, it doesn't need to know or touch `answer` at all.

## Step 3: Build the graph

Now wire these nodes together, including the conditional branching logic:

```python
from langgraph.graph import StateGraph, END

graph = StateGraph(SupportState)

graph.add_node("classify", classify)
graph.add_node("answer_directly", answer_directly)
graph.add_node("research_then_answer", research_then_answer)

graph.set_entry_point("classify")

def route_after_classify(state: SupportState) -> str:
    if state["category"] == "simple":
        return "answer_directly"
    return "research_then_answer"

graph.add_conditional_edges("classify", route_after_classify)

graph.add_edge("answer_directly", END)
graph.add_edge("research_then_answer", END)

app = graph.compile()
```

Walking through this step by step:

- **`StateGraph(SupportState)`** creates a new graph that will use `SupportState` as its shared data structure.
- **`graph.add_node("classify", classify)`** registers a node — the first argument is a name (used for wiring edges), the second is the function itself.
- **`graph.set_entry_point("classify")`** tells LangGraph where execution should start when the graph runs.
- **`route_after_classify`** is a small function that looks at the current state and returns the *name* of the next node to run. This is what makes the branching "conditional" — the path taken depends on data in the state, not a fixed sequence.
- **`graph.add_conditional_edges("classify", route_after_classify)`** connects the classify node to whichever node `route_after_classify` decides on.
- **`graph.add_edge("answer_directly", END)`** and the equivalent for the research node say: once either of these finishes, the graph is done. `END` is a special built-in marker for "stop here."
- **`graph.compile()`** turns this definition into something you can actually run.

## Step 4: Run the graph

```python
result = app.invoke({"question": "What's your refund policy?", "category": "", "answer": ""})
print(result["answer"])
```

You pass in an initial state — even fields you don't have values for yet need a placeholder — and `app.invoke(...)` runs the graph from the entry point until it hits `END`, returning the final state. Depending on how the model classifies the question, it will have taken either the `answer_directly` path or the `research_then_answer` path, and you can inspect `result["category"]` to see which one it picked.

## Step 5: Understand cycles (the part a plain LangChain agent can't easily do)

The real power of LangGraph shows up when a workflow needs to **loop back**, not just branch. Suppose `research_then_answer` sometimes comes back empty, and in that case you want to try again with a different approach before giving up:

```python
def research_then_answer(state: SupportState) -> dict:
    prompt = f"This is a complex question, answer it in detail: {state['question']}"
    result = llm.invoke(prompt)
    answer = result.content
    if not answer.strip():
        return {"answer": ""}  # signal that research came up empty
    return {"answer": answer}

def route_after_research(state: SupportState) -> str:
    if state["answer"] == "":
        return "research_then_answer"  # try again
    return END

graph.add_conditional_edges("research_then_answer", route_after_research)
```

Here, `route_after_research` can send execution *back* to `research_then_answer` itself, creating a loop. This is something a simple linear agent chain cannot express cleanly — but in a graph, it's just another conditional edge. (In a real system, you'd want a retry limit here to avoid an infinite loop — see the pitfalls table below.)

## When to use LangGraph vs. a plain LangChain agent

Explicit state graphs trade extra upfront boilerplate (declaring a `TypedDict` state schema and wiring edges) for predictable control flow, bounded retries, and optional **checkpointer** persistence when workflows need to pause and resume.

| Situation | Better fit | Trade-off |
|---|---|---|
| Single agent, calls a few tools, answers | Plain LangChain agent | Fastest to prototype; less control over step order |
| Multiple distinct steps with clear logic between them | LangGraph | More setup code; clear, testable step boundaries |
| Need branching based on intermediate results | LangGraph | Explicit routing functions instead of prompt guessing |
| Need retry loops or "try again" logic | LangGraph | Requires an explicit retry counter to stay bounded |
| Pause for human approval or crash recovery | LangGraph + checkpointer | Requires external storage (e.g. Postgres/SQLite) |
| Multiple cooperating agents (e.g. a "researcher" and a "writer") | LangGraph | Clear handoffs; avoids unstructured chat loops |

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| Graph runs forever / never reaches `END` | A conditional edge routes back into a loop with no exit condition | Add a counter to state and route to `END` after a max number of attempts |
| `KeyError` when accessing state | A field wasn't included in the initial `invoke()` call, or a node returned the wrong key name | Make sure the initial state dict includes every field defined in your `TypedDict`, and node return keys match exactly |
| Wrong branch taken every time | Routing function has a bug, or the classification prompt isn't reliable | Print/log the state before the conditional edge to see what value it's actually routing on |
| Node's changes don't show up in later nodes | Node returned the full state object instead of just the changed fields | Return a small dict with only the fields that changed |

## Worked example

A support bot receives "What's your refund policy?" and must decide whether to answer directly or run the slower research path.

**Input:** `{"question": "What's your refund policy?", "category": "", "answer": ""}`
**Output:** `classify` writes `category="simple"`, `route_after_classify` returns `"answer_directly"`, and the final state is `{"category": "simple", "answer": "Refunds are accepted within 30 days."}` before `END`.

```python
state = {"question": "What's your refund policy?", "category": "", "answer": ""}
after_classify = {**state, **classify(state)}
next_node = route_after_classify(after_classify)
result = app.invoke(state)
print(next_node, result["category"], result["answer"])
```

The transition is visible node by node: each step reads the shared state and returns only the field it changed.

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "In LangGraph, what should a node function return after reading `state: SupportState`?",
      "options": ["Always the entire copied `state` dictionary", "Only a dictionary of the state fields that changed", "`True` or `False` indicating completion", "A list of all node names"],
      "answer": 1,
      "why": "LangGraph merges the small returned update dict back into the overall state, keeping each node focused and decoupled."
    },
    {
      "q": "When should you reach for LangGraph instead of a single plain LangChain tool-calling loop?",
      "options": ["When one agent calls two independent tools", "When you need explicit conditional routing, cycles/retries with limits, or multi-step shared state", "Only when serving static HTML", "When you have zero branching"],
      "answer": 1,
      "why": "Explicit state graphs shine when control flow involves branching, validation loops, pause/resume checkpoints, or specialized stages."
    },
    {
      "q": "Your graph enters `route_after_research` → `'research_then_answer'` whenever `answer` stays blank, and the run hangs forever. What is missing?",
      "options": ["Using `tuple` instead of `TypedDict`", "An explicit retry counter in state and an exit branch to `END` after max attempts", "More LLM calls inside `compile()`", "Removing `set_entry_point`"],
      "answer": 1,
      "why": "Cyclic edges need a bounded exit condition (such as `retries >= 3 → END`) so a failing step cannot loop indefinitely."
    },
    {
      "q": "What does `graph.add_conditional_edges('classify', route_after_classify)` expect `route_after_classify(state)` to return?",
      "options": ["A new `TypedDict` class", "The name of the next node (or `END`) decided from `state`", "An LLM prompt string", "An HTTP status code"],
      "answer": 1,
      "why": "Routing functions inspect the current state and return the target node identifier (or `END`)."
    }
  ]
}
```

## Glossary (for quick reference)

- **State graph** — a workflow modeled as nodes (steps) and edges (paths) sharing one state record.
- **State** — the shared data structure (usually a `TypedDict`) that flows through every node in the graph.
- **Node** — a function representing one step of work; reads state, returns the parts it changed.
- **Edge** — a connection saying what runs after a given node.
- **Conditional edge** — an edge whose destination is decided at runtime by a routing function, based on the current state.
- **Checkpointer** — a persistence component that snapshots graph state after each step so workflows can pause and resume.
- **Entry point** — the node where graph execution begins.
- **`END`** — a built-in marker meaning "execution stops here."

## Wrapping up

You've now built a graph with branching logic and understand how to add cycles for retry-style behavior — the two things a plain agent loop struggles to express cleanly. A good next step is to extend `SupportState` with a `history: list[str]` field so you can print the full path the graph took, and then explore [Agent Memory](../tutorials/agent-memory.md) to see how checkpointers and long-term stores keep state alive across turns and sessions.