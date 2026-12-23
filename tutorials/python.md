# Python Fundamentals for Building with LLMs

You don't need to be a Python expert to use **LangChain** or **LangGraph** (popular frameworks for building applications with **LLMs**, or Large Language Models — AI systems trained to read and generate text). However, a handful of Python concepts show up constantly in that code: type hints, decorators, dictionaries, and async functions. This tutorial covers those exact tools in the context of why they matter for AI tooling, rather than as an abstract language tour.

If you've written basic Python before, this tutorial fills the gap between beginner scripts and real LLM frameworks. If you've never touched Python, read [Python Basics for AI Work](../tutorials/python-basics.md) alongside this page.

## Before we start

Everything below builds on three basic Python ideas:
- **Variables and types:** named boxes holding values like strings (`"hello"`), integers (`42`), or lists (`["a", "b"]`).
- **Functions:** reusable blocks defined with `def name(arg):` that take inputs and `return` an output.
- **Dictionaries (`dict`):** key-value lookup tables written with curly braces, such as `{"role": "user"}`.

To try the examples locally, you only need Python 3.10 or newer (`python3 --version` to check). No prior experience with type hints, decorators, or async is needed — we build each one from scratch here.

## Part 1: Type hints

Type hints are optional annotations that describe what type a variable, argument, or return value is expected to be. Python doesn't enforce them at **runtime** (while the program is actually executing) — but tools like LangChain read them to understand your code, which is exactly why they matter here.

```python
def greet(name: str) -> str:
    return f"Hello, {name}!"
```

Reading this **signature** (the function's name, inputs, and return type): `name: str` says the `name` argument should be a string, and `-> str` says the function returns a string. Without running the function, anyone reading this — a human, or in LangChain's case, an LLM inspecting your tool — immediately knows what to pass in and what to expect back.

Common type hints you'll see constantly:

```python
def add(a: int, b: int) -> int:
    return a + b

def get_names() -> list[str]:
    return ["Alice", "Bob"]

def get_user(user_id: int) -> dict:
    return {"id": user_id, "name": "Alice"}

def maybe_find(name: str) -> str | None:
    # the '| None' means this function might return None instead of a string
    return None
```

**Why this matters for LangChain specifically:** when you write a `@tool`-decorated function, LangChain inspects its type hints to tell the LLM what shape of input it expects. If you write `product_name: str`, the model knows to send a string to this **agent** (a program where an LLM decides which tools to call in a loop). If you write no hint at all, LangChain has to guess — which leads to unreliable tool calls. Precise type hints are one of the highest-leverage things you can do to make an agent behave predictably.

## Part 2: Dictionaries, deeply

Dictionaries (`dict`) store key-value pairs, and they are *everywhere* in LLM application code. **API** (Application Programming Interface — a network doorway for talking to a model) responses, tool outputs, and workflow state objects (like the `SupportState` you'll build later with LangGraph) are all dictionaries or dictionary-like structures.

```python
user = {"name": "Alice", "age": 30}

print(user["name"])          # "Alice" — direct access, errors if key is missing
print(user.get("name"))      # "Alice" — safe access, returns None if missing
print(user.get("email", "no email"))  # "no email" — safe access with a fallback
```

The difference between `user["name"]` and `user.get("name")` trips up a lot of beginners: square-bracket access raises a `KeyError` if the key doesn't exist, while `.get()` returns `None` (or your specified default) instead. When you're working with data returned from an LLM or an external API — where you can't always be 100% sure a field will be present — `.get()` is usually the safer choice.

Updating and merging dictionaries:

```python
user["email"] = "alice@example.com"   # add or overwrite a key

updates = {"age": 31}
user.update(updates)                  # merge another dict's keys in

merged = {**user, **updates}          # create a new merged dict without changing the originals
```

That last pattern — `{**dict1, **dict2}` — is called dictionary unpacking, and it's exactly what LangGraph uses conceptually when merging a **node's** (one step or function in a workflow graph) returned dict back into the overall state: newer values overwrite older ones for matching keys, and everything else is preserved.

## Part 3: `TypedDict`

A `TypedDict` (used in the LangGraph tutorial) is a way to tell Python "this dictionary should always have these specific keys, with these specific types" — combining the flexibility of a dict with the safety of type hints.

```python
from typing import TypedDict

class UserRecord(TypedDict):
    name: str
    age: int
    email: str | None
```

This doesn't change how the dictionary behaves at runtime — a `UserRecord` is still a completely normal Python dict. What it does is let your editor and type-checking tools warn you if you try to access a key that doesn't exist, or assign the wrong type to one. This becomes especially valuable in LangGraph, where your state object is passed through many different functions — a `TypedDict` makes it much harder to accidentally typo a key name in one node and have it silently fail elsewhere.

## Part 4: Decorators

A decorator is a function that wraps another function to add behavior to it, without changing its actual code. It's the exact mechanism behind agent tool decorators like `@tool` in frameworks like LangChain.

To understand what's happening, here's a decorator written from scratch:

```python
import time

def timed(func):
    def wrapper(*args, **kwargs):
        start = time.time()
        result = func(*args, **kwargs)
        elapsed = time.time() - start
        print(f"{func.__name__} took {elapsed:.2f}s")
        return result
    return wrapper

@timed
def slow_add(a: int, b: int) -> int:
    time.sleep(1)
    return a + b

slow_add(2, 3)
# prints: slow_add took 1.00s
# returns: 5
```

What's happening: `@timed` above `slow_add` is exactly equivalent to writing `slow_add = timed(slow_add)`. The `timed` function takes `slow_add` as input, and returns a new function (`wrapper`) that does some extra work (timing) before and after calling the original function.

`*args` and `**kwargs` deserve a quick explanation since they show up in almost every decorator: `*args` collects any number of positional arguments into a tuple, and `**kwargs` collects any number of keyword arguments into a dict. This lets `wrapper` accept whatever arguments the original function needed, without the decorator needing to know what they are in advance.

**Why this matters for LangChain specifically:** `@tool` works the same way — it wraps your function and adds extra behavior (registering it as something an LLM can call, attaching its docstring as a description) without changing the function's actual logic. Understanding decorators demystifies what `@tool` is actually doing under the hood, rather than it feeling like magic syntax.

## Part 5: Async functions (why they show up in AI code)

LLM API calls are slow relative to normal code — they can take several seconds over the network. If your program calls three different LLMs one after another **synchronously** (waiting for each call to finish before starting the next), you sit idle for ~6 seconds even when the three calls don't depend on each other. **Async** (asynchronous) code lets you start all three at once and wait without **blocking** (freezing the rest of the program while waiting).

```mermaid
flowchart LR
    subgraph SEQ["Sequential (sync): ~6 seconds"]
        S1["Call 1 (2s)"] --> S2["Call 2 (2s)"] --> S3["Call 3 (2s)"]
    end
    subgraph CON["Concurrent (asyncio.gather): ~2 seconds"]
        G["asyncio.gather()"] --> C1["Call 1 (2s)"]
        G --> C2["Call 2 (2s)"]
        G --> C3["Call 3 (2s)"]
        C1 --> J["All ready"]
        C2 --> J
        C3 --> J
    end
```

```python
import asyncio

async def fetch_answer(question: str) -> str:
    await asyncio.sleep(2)  # simulates a slow network call
    return f"Answer to: {question}"

async def main():
    # Sequential: takes ~6 seconds total
    a1 = await fetch_answer("What is LangChain?")
    a2 = await fetch_answer("What is LangGraph?")
    a3 = await fetch_answer("What is a tool?")

    # Concurrent: takes ~2 seconds total, since all three run at once
    results = await asyncio.gather(
        fetch_answer("What is LangChain?"),
        fetch_answer("What is LangGraph?"),
        fetch_answer("What is a tool?"),
    )

asyncio.run(main())
```

Key vocabulary:

- **`async def`** marks a function as a coroutine — a function that can be paused and resumed, rather than running start-to-finish in one go.
- **`await`** pauses execution at that line until the awaited call finishes, *without blocking the rest of the program* — other async work can proceed while it waits.
- **`asyncio.gather(...)`** runs multiple coroutines concurrently and waits for all of them to finish, which is why the second block above is roughly 3x faster than the first.

You don't need async for a simple learning script. But once you're building something like a web server (recall the `/ask` endpoint from the LangChain tutorial) handling multiple users' requests at once, async becomes important — it's what allows one slow LLM call from one user to not freeze the entire server for everyone else.

## Trade-offs: when to use vs. skip these patterns

| Pattern | Use when | Skip or keep simple when |
|---|---|---|
| `TypedDict` vs. plain `dict` | Passing shared state across multiple functions or LangGraph nodes | Writing a quick 10-line one-off script |
| Custom `@decorator` | Adding cross-cutting behavior (timing, logging, retries) to many functions | Wrapping only one call — a plain helper function is clearer |
| `async` / `await` | Making multiple independent LLM/network calls or serving concurrent users | Running a sequential notebook or CPU-bound math (async doesn't speed up pure math) |
| Type hints everywhere | Defining agent `@tool` inputs, team codebases, and public APIs | Prototyping tiny throwaway snippets (still add hints before turning into a tool!) |

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| `KeyError` when reading a dict | Used `dict["key"]` on a key that might not exist | Use `dict.get("key", default)` instead |
| Tool called with wrong argument types | Missing or vague type hints on the tool function | Add precise type hints (`str`, `int`, `list[str]`, etc.) |
| `TypeError: object is not callable` after adding a decorator | Decorator's `wrapper` function doesn't return the original function's result | Make sure `wrapper` explicitly `return`s the inner function's output |
| `RuntimeWarning: coroutine was never awaited` | Called an `async def` function without `await` | Add `await` before the call, or run it via `asyncio.run()` at the top level |
| Program runs slower than expected despite using async | Awaited each call one at a time instead of using `asyncio.gather` | Use `asyncio.gather(...)` to run independent calls concurrently |

## Worked example

Mina is wiring a `lookup_user` tool for an agent; the **CRM** (Customer Relationship Management) database sometimes omits the optional `email` field.

**Input:** `{"name": "Aisha", "age": 31}` — no `email` key.
**Output:** `{'name': 'Aisha', 'age': 31, 'email': 'not provided'}` — no `KeyError`, and the hint still describes the shape.

```python
from typing import TypedDict

class UserRecord(TypedDict):
    name: str
    age: int
    email: str

def normalize(crm: dict) -> UserRecord:
    return {"name": crm["name"], "age": crm["age"], "email": crm.get("email", "not provided")}

print(normalize({"name": "Aisha", "age": 31}))
```

The annotation tells the agent what to send; `.get()` keeps a missing field from breaking the tool call.

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "When reading an optional field from an LLM JSON (JavaScript Object Notation) dictionary `data`, what happens if you write `data['email']` instead of `data.get('email')` when `'email'` is missing?",
      "options": ["Returns `None`", "Returns `\"\"`", "Raises a `KeyError`", "Creates the key automatically"],
      "answer": 2,
      "why": "Square-bracket lookup raises `KeyError` on missing keys; `.get('email', default)` safely falls back to `None` or your default value."
    },
    {
      "q": "Given `base = {'a': 1, 'b': 2}` and `patch = {'b': 9}`, what does `{**base, **patch}` evaluate to?",
      "options": ["`{'a': 1, 'b': 2}`", "`{'a': 1, 'b': 9}`", "`{'a': 1, 'b': [2, 9]}`", "Raises `TypeError`"],
      "answer": 1,
      "why": "Later keys overwrite earlier keys in dict unpacking (`{**base, **patch}`), leaving untouched keys like `'a'` intact."
    },
    {
      "q": "You wrap a function with `@timed`, and calling it suddenly returns `None` instead of the original result. What is the usual bug in the decorator?",
      "options": ["Missing `async` keyword", "The inner `wrapper` computed `result = func(...)` but forgot `return result`", "Used `**kwargs` without `*args`", "Added type hints to the function"],
      "answer": 1,
      "why": "Because calling `@timed` replaces the original function with `wrapper`, forgetting `return result` inside `wrapper` drops the return value."
    },
    {
      "q": "Each `await fetch_answer(...)` call sleeps for 2 seconds. Roughly how long does `await asyncio.gather(fetch_answer('a'), fetch_answer('b'), fetch_answer('c'))` take?",
      "options": ["~0 seconds", "~2 seconds", "~6 seconds", "~8 seconds"],
      "answer": 1,
      "why": "`asyncio.gather` schedules all three coroutines concurrently, so they wait in parallel and finish in roughly the time of the slowest call (~2s)."
    }
  ]
}
```

## Glossary (for quick reference)

- **Type hint** — an annotation describing the expected type of a variable, argument, or return value.
- **`TypedDict`** — a dict subtype with a fixed, typed set of keys, used heavily for state objects.
- **Decorator** — a function that wraps another function to add behavior, written with `@decorator_name` syntax.
- **`*args` / `**kwargs`** — syntax for accepting any number of positional/keyword arguments in a function.
- **Coroutine** — a function defined with `async def` that can be paused (`await`) and resumed.
- **`asyncio.gather`** — runs multiple coroutines concurrently and waits for all to complete.

## Wrapping up

These five concepts — type hints, dictionaries, `TypedDict`, decorators, and async — cover the vast majority of "wait, why is this code written like that?" moments you'll hit while building LLM and agent apps later. A good next step: rewrite `normalize` above with a second optional field and wrap it with `@timed` to watch both runtime checks and latency together.