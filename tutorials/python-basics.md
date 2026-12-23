# Python Basics for AI Work

Most beginner Python material teaches you to print a triangle. Artificial intelligence (AI) code asks for something narrower: build a list of message dictionaries, call a web endpoint over **HTTP** (Hypertext Transfer Protocol, the web's request-and-reply protocol), handle a failure, parse **JSON** (JavaScript Object Notation, a plain-text format for structured data), and keep an **API** (Application Programming Interface — a way for programs to talk to a service) key out of **git** (version-control software for tracking code). This page covers exactly that slice of Python, in the order you meet it.

If you have never written Python, start here. If you have written a little, use it as a gap check. [Python Fundamentals for Building with LLMs](../tutorials/python.md) picks up where this leaves off with type hints, `TypedDict`, decorators, and async.

```callout
**In one sentence:** the Python basics that matter for AI are values and collections, functions and classes, and the three edges where your code meets the world — errors, files, and HTTP.
```

## Before we start

You do not need any prior programming experience to read this page. A **script** is just a plain text file containing Python instructions, a **terminal** is the command-line window where you run that file, and a **variable** is a named label pointing to a piece of data.

Before running the code snippets, make sure you have:
- Python 3.10 or newer installed (`python3 --version` in your terminal to check)
- A text editor (such as VS Code) and a terminal window

## Values, types, and truthiness

Python is dynamically typed: a variable is just a name bound to a value, and the value carries the type. You do not declare types up front.

| Type | Example | Typical AI use |
|---|---|---|
| `int` | `42` | **token** (text chunk) counts, vector dimensions |
| `float` | `0.0035` | prices, probabilities, temperatures |
| `str` | `"hello"` | **prompts** (input text), model names, API keys |
| `bool` | `True` | feature flags, `should_answer` |
| `None` | `None` | "no value yet" — often `email = None` |
| `list` | `["a", "b"]` | ordered messages, batches, chunks |
| `tuple` | `(3, 1)` | fixed shapes, coordinates |
| `dict` | `{"role": "user"}` | API payloads (request/response data), config, state |
| `set` | `{"rag", "eval"}` | deduplication, fast membership checks |

```python
name = "Aisha"
tokens = 42
cost = 0.0035
ready = True
missing = None
tags = ["rag", "eval"]
point = (3, 1)
config = {"model": "small", "temperature": 0}
unique = {"rag", "eval"}

print(f"{name} used {tokens} tokens for {cost:.4f} dollars")
print(type(tokens))            # <class 'int'>
```

An **f-string** (`f"…{value}…"`) is how you build strings in modern Python. The `:.4f` inside the braces formats a float to four decimal places.

**Truthiness** matters because AI code is full of `if response:` checks. Empty collections, empty strings, `0`, and `None` are all falsy. Everything else is truthy. That is why `if api_key:` is a compact "is this set and non-empty?" check.

**Mutability** is the first real trap. Lists and dicts can change in place; strings, tuples, and numbers cannot. Assignment does not copy:

```python
a = [1, 2]
b = a           # b points at the same list
b.append(3)
print(a)        # [1, 2, 3] — a changed too

c = a.copy()    # independent copy
```

Use `==` to compare values and `is` only for identity, especially `is None`:

```python
a == [1, 2, 3]   # True — same contents
a is None        # False — and the correct way to test for None
```

## Control flow, with the patterns you actually use

The three control-flow tools are `if`/`elif`/`else`, `for`, and `while`. The AI-specific flavour is what you loop over: messages, chunks, scores, retries.

```python
messages = ["hello", "world", "again"]

for i, text in enumerate(messages):
    print(i, text)

scores = [0.2, 0.7, 0.1]
best = max(range(len(scores)), key=lambda i: scores[i])
print(best)                       # 1 — the index of the highest score

long_words = [m.upper() for m in messages if len(m) > 5]
```

- `enumerate(items)` gives you `(index, item)` without manual counting.
- `zip(a, b)` pairs two lists element by element.
- `range(n)` counts `0 … n-1`; `range(1, n + 1)` counts `1 … n`.
- A **list comprehension** (`[f(x) for x in items if cond]`) is the idiomatic way to transform or filter a collection.
- `break` exits a loop; `continue` skips to the next iteration. You will use `continue` inside retry loops.

`while` is for "keep going until something is true" — polling, retries, or consuming a stream. Prefer `for` when the number of iterations is known.

## Functions are the unit of reuse

A function packages a calculation behind a name. Parameters are the names in the definition; arguments are the values you pass.

```python
def build_message(role: str, content: str, name: str | None = None) -> dict:
    """Build one chat message in the shape APIs expect."""
    message = {"role": role, "content": content}
    if name:
        message["name"] = name
    return message

system = build_message("system", "Be concise.")
user = build_message(content="What is a token?", role="user")
```

- **Defaults** (`name=None`) make an argument optional.
- **Keyword arguments** (`content=...`) make calls readable and order-independent.
- **Return values** can be any object; returning a tuple `(answer, usage)` is common.
- **Docstrings** (the string right after `def`) are what tools and agents read to understand your function.
- **Scope**: variables created inside a function disappear when it returns. Prefer passing data in and returning it out over mutating globals.

One trap worth learning now:

```python
def add_tag(tag, tags=[]):      # BUG: the same list is reused on every call
    tags.append(tag)
    return tags

def add_tag_safe(tag, tags=None):
    tags = [] if tags is None else tags
    tags.append(tag)
    return tags
```

Never use a mutable value as a default argument. Use `None` and create the container inside the function.

The `*args` / `**kwargs` syntax (`def f(*args, **kwargs)`) collects extra positional or keyword arguments. It shows up constantly in **decorators** (wrappers around functions) and **SDK** (Software Development Kit — a ready-made code library for calling a service) wrappers; the next tutorial covers it in detail.

## Collections: a chat is a list of dicts

The single most important data shape in AI code is a **list of dictionaries**. A conversation, a batch of documents, and a set of tool results all look like this:

```python
conversation = [
    {"role": "system", "content": "You are a terse assistant."},
    {"role": "user", "content": "What is a token?"},
]
conversation.append({"role": "assistant", "content": "A piece of text."})

last = conversation[-1]["content"]      # index from the end, then key lookup
safe = conversation[-1].get("name", "") # .get avoids a KeyError
```

Lists preserve order, which is why messages are a list: the model reads them in sequence. Dicts are how one message carries named fields. Everything here is **JSON-serializable** (meaning Python can cleanly convert it into JSON text and back), which is exactly why it can be sent over HTTP. The next tutorial goes deep on dicts and `TypedDict`; for now, the rule is: **list for order, dict for named fields.**

### Choosing the right collection (trade-offs)

| Collection | Ordered? | Mutable? | Use when | Skip when |
|---|---|---|---|---|
| `list` | Yes | Yes | You need an ordered sequence that grows (messages, chunks) | You need fast lookup by unique name or ID |
| `tuple` | Yes | No | Values belong together and should never change (e.g., `(rows, cols)`) | You need to append or remove items later |
| `dict` | Key order | Yes | Data has named fields (`role`, `content`) or key-to-value lookup | You only need a flat sequence without labels |
| `set` | No | Yes | You want unique items and fast `"is x in here?"` checks | Order or duplicate counts matter |

## Classes: why SDKs look like `client.chat(...)`

A class bundles data (attributes) and behavior (methods) into one object. You need this to read SDK code, where a client object holds your API key and exposes methods that use it.

```python
class ChatClient:
    def __init__(self, api_key: str, model: str = "small"):
        self.api_key = api_key
        self.model = model

    def payload(self, messages: list[dict]) -> dict:
        return {"model": self.model, "messages": messages}

client = ChatClient("sk-test")
print(client.payload([{"role": "user", "content": "hi"}]))
```

- `class ChatClient:` declares the blueprint.
- `__init__` runs when you create an instance; it is where you store configuration.
- `self` is the specific object being worked on. `self.model = model` saves the argument on the instance.
- A **method** is a function defined inside a class; it always takes `self` first.
- `ChatClient("sk-test")` creates an **instance**. Attributes live on that instance, so two clients can have different keys and models.

That is the whole reason `client.chat.create(...)` works: `client` is an object, and `chat.create` is a method (possibly on a nested object) that already knows the configuration. Once `self` reads as "this object," SDK source stops looking like magic.

For plain data holders, Python's `@dataclass` removes the boilerplate:

```python
from dataclasses import dataclass

@dataclass
class Message:
    role: str
    content: str
```

## Errors: the network will fail

Any code that calls a model crosses a network boundary, so failure is normal: timeouts, rate limits, malformed responses, expired keys. Handle it deliberately.

```python
class ModelError(Exception):
    """Raised when a model response is unusable."""

def extract_text(payload: dict) -> str:
    try:
        return payload["choices"][0]["message"]["content"]
    except (KeyError, IndexError) as exc:
        raise ModelError("unexpected response shape") from exc
```

- `try` runs the risky code; `except` catches specific **exceptions** (Python's error objects, such as `KeyError` when a dictionary key is missing or `IndexError` when a list index is out of range).
- `else` runs only if no exception occurred; `finally` always runs (good for cleanup).
- `raise ... from exc` preserves the original cause, which makes debugging far easier.
- Never use a bare `except:` — it hides bugs and even swallows `KeyboardInterrupt` (the signal sent when you press Ctrl+C to stop a script).
- Catch the narrowest exception you can. `KeyError` and `IndexError` above are precise; catching broad `Exception` is a last resort.

Retries belong at the call site, not inside every helper. A simple loop with **exponential backoff** (doubling the wait time between failed attempts — 1s, 2s, 4s — so you do not hammer an overloaded server) is enough:

```python
import time

for attempt in range(3):
    try:
        answer = call_model()
        break
    except TimeoutError:
        if attempt == 2:
            raise
        time.sleep(2 ** attempt)
```

## Files, JSON, and secrets

Configuration and data usually live outside your code. Read them with `pathlib`, parse them with `json`, and keep credentials in environment variables.

```python
import json
import os
from pathlib import Path

config = json.loads(Path("config.json").read_text())
Path("out.json").write_text(json.dumps({"ok": True}, indent=2))

api_key = os.environ.get("MODEL_API_KEY")
if not api_key:
    raise RuntimeError("MODEL_API_KEY is not set")
```

- `with open("f.json") as f:` closes the file even if an error occurs. `Path.read_text()` is the shorter modern form.
- `json.load(f)` reads JSON from a file; `json.loads(text)` parses a string. `json.dump` / `json.dumps` go the other way.
- `os.environ.get("KEY")` returns `None` when the variable is absent; `os.environ["KEY"]` raises `KeyError`. Prefer the explicit check above.
- Never hardcode an API key in a `.py` file, a notebook, or a commit. Put it in your shell or a local `.env` file and add `.env` to `.gitignore`.
- Do not trust JSON just because it parsed. Validate the fields you actually need before indexing into them.

## Calling an API

An SDK is a convenience wrapper around HTTP. Knowing the raw shape means you can debug what the SDK is doing, and you can call any provider that speaks the same pattern. Install the HTTP client library once with **`pip`** (Python's package installer): `pip install requests`.

**When to use raw `requests` vs. an official SDK:** use raw `requests` when learning, debugging exact payloads, or calling a lightweight endpoint with zero extra dependencies; use a provider's SDK in production when you want automatic retries, typed response objects, and built-in streaming helpers.

```python
import requests

def ask_model(messages: list[dict], api_key: str, url: str) -> str:
    response = requests.post(
        url,
        headers={"Authorization": f"Bearer {api_key}"},
        json={"model": "small", "messages": messages},
        timeout=30,
    )
    response.raise_for_status()
    return response.json()["choices"][0]["message"]["content"]
```

Read that in order:

1. `requests.post(url, ...)` sends an HTTP POST.
2. `headers` carries authentication and content type.
3. `json=...` serializes your dict to a JSON body automatically.
4. `timeout=30` prevents a hung request from freezing your program forever.
5. `raise_for_status()` turns a 4xx or 5xx response into an exception.
6. `response.json()` parses the body only after you know the request succeeded.

Status codes matter: `2xx` means success, `4xx` means your request was wrong (bad key, bad payload, rate limit), `5xx` means the server failed. `429` is a rate limit — wait and retry. `401` / `403` usually mean the key is missing, wrong, or lacks permission.

```mermaid
graph TD
    S[/"Script"/] --> C("Load<br/>config")
    C --> R("Build<br/>request")
    R --> API(("Model<br/>API"))
    API --> K("Check<br/>status")
    K -->|"2xx"| J("Parse<br/>JSON")
    K -.->|"429"| W("Wait,<br/>retry")
    W -.-> R
    J --> A[/"Answer"/]
```

This is the loop behind every chatbot. The tutorials on **RAG** (Retrieval-Augmented Generation — fetching external facts and adding them to a prompt), function calling, and agents all assume you can make this call and read the response.

## Modules, environments, and the `__main__` guard

As code grows, split it into **modules** (separate `.py` files you can reuse) and isolate its dependencies.

```python
# app.py
from helpers import build_message

def main() -> None:
    messages = [build_message("user", "hello")]
    print(messages)

if __name__ == "__main__":
    main()
```

- `import x` / `from x import y` load another file or an installed package.
- `if __name__ == "__main__":` runs `main()` only when the file is executed directly, not when it is imported. This is what makes a file both a script and a library.

Create a **virtual environment** per project so packages do not collide:

```bash
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install requests
pip freeze > requirements.txt
```

`requirements.txt` is the reproducible list of dependencies. Anyone can recreate your environment with `pip install -r requirements.txt`.

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| A list argument is unexpectedly shared between calls | Mutable default (`def f(x, acc=[])`) | Default to `None`, create the list inside |
| `KeyError` on a response field | Assumed the key exists | Use `.get()` or validate the shape first |
| `TypeError: 'NoneType' object is not subscriptable` | A function returned `None` on an error path | Check the return value, or raise instead of returning `None` |
| Code keeps running after a failed request | No status check | Call `response.raise_for_status()` before parsing |
| Request hangs forever | No timeout | Pass `timeout=` to the HTTP call |
| API key committed to git | Hardcoded secret | Use an environment variable and `.gitignore` |
| `is` comparison behaves oddly | `is` tests identity, not value | Use `==` for values, `is None` for `None` |
| Loop silently does nothing | Mutating a list while iterating it | Iterate over a copy (`for x in items[:]`) |
| Empty string treated as missing | Truthiness check | `if value is not None:` when `""` is valid |
| Script does work when imported | No `__main__` guard | Wrap execution in `if __name__ == "__main__":` |

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Which of these types is mutable?",
      "options": ["tuple", "str", "list", "int"],
      "answer": 2,
      "why": "Lists can be changed in place; strings, tuples, and ints cannot."
    },
    {
      "q": "What is wrong with `def add_tag(tag, tags=[]):`?",
      "options": ["Lists cannot be default arguments", "The same list is shared across every call", "It returns None", "It needs a type hint"],
      "answer": 1,
      "why": "Default arguments are evaluated once. Use `tags=None` and create a new list inside the function."
    },
    {
      "q": "You called `response.json()` and got a confusing parse error. What should you do first?",
      "options": ["Retry the request", "Call `response.raise_for_status()` to check the HTTP status", "Convert the response to a string", "Add a longer timeout"],
      "answer": 1,
      "why": "An error page is often not JSON. Check the status before parsing the body."
    }
  ]
}
```

## Worked example

````worked
title: A safe first API call

### Problem
Write a function that reads `MODEL_API_KEY`, sends a list of chat messages to an endpoint, retries once after a rate-limit response, and returns the reply text. Fail clearly if the key is missing.

### Given
A POST endpoint that accepts `{"model": "small", "messages": [...]}`, an environment variable `MODEL_API_KEY`, and a `messages` list in the shape from earlier.

### Find
A function that returns the assistant's text or raises a useful error.

### Step: Read the secret and fail early
```python
import os
api_key = os.environ.get("MODEL_API_KEY")
if not api_key:
    raise RuntimeError("MODEL_API_KEY is not set")
```

### Step: Send the request with a timeout
```python
import time
import requests

response = requests.post(
    url,
    headers={"Authorization": f"Bearer {api_key}"},
    json={"model": "small", "messages": messages},
    timeout=30,
)
```

### Step: Treat 429 as retryable, everything else as final
```python
for attempt in range(3):
    response = requests.post(
        url,
        headers={"Authorization": f"Bearer {api_key}"},
        json={"model": "small", "messages": messages},
        timeout=30,
    )
    if response.status_code == 429 and attempt < 2:
        time.sleep(2 ** attempt)
        continue
    response.raise_for_status()
    break
```

### Step: Parse only after a successful status
```python
return response.json()["choices"][0]["message"]["content"]
```

### Answer
The loop retries at 0s and 2s, then lets `raise_for_status()` surface any remaining 4xx/5xx error. A missing key fails before the first request.

### Takeaway
Environment variable, timeout, status check, retry, then parse. Those five habits cover most of the reliability work in a model client.
````

## Glossary

- **Type** — the kind of value (`int`, `str`, `dict`, …); Python infers it at runtime.
- **Truthiness** — whether a value counts as true in an `if`; empty values and `None` are falsy.
- **Mutable** — changeable in place (lists, dicts); the opposite is immutable.
- **f-string** — a string prefixed with `f` that interpolates `{expressions}`.
- **Parameter / argument** — the name in a function definition / the value passed at a call.
- **Scope** — where a name is visible; variables inside a function are local.
- **Class / instance** — a blueprint / one object created from it.
- **Attribute / method** — data stored on an object / a function defined on a class.
- **Exception** — Python's error object; raised with `raise`, handled with `try`/`except`.
- **JSON** — a text format for nested dicts and lists, used by almost every API.
- **Environment variable** — a value supplied by the shell, the standard place for secrets.
- **HTTP status** — `2xx` success, `4xx` client error, `5xx` server error, `429` rate limit.
- **Timeout** — a limit on how long a network call may take.
- **Virtual environment** — an isolated set of installed packages for one project.

## Wrapping up

You now have the language layer: values and collections, functions and classes, and the practical edges — errors, files, JSON, secrets, and one real HTTP call. That is enough to read most model-client code and to write a small, reliable script.

A good next step: take the worked example and change it to read the endpoint and model from `config.json` instead of hardcoding them. Then move on to [Python Fundamentals for Building with LLMs](../tutorials/python.md), where type hints, `TypedDict`, decorators, and async turn this code into the patterns you see in LangChain and LangGraph.

## Sources

- Python Software Foundation, [The Python Tutorial](https://docs.python.org/3/tutorial/) — the language reference for everything on this page.
- Python Software Foundation, [`pathlib`](https://docs.python.org/3/library/pathlib.html) and [`os.environ`](https://docs.python.org/3/library/os.html#os.environ) — file paths and environment configuration.
- Python Software Foundation, [`venv`](https://docs.python.org/3/library/venv.html) — isolated project environments.
- Requests, [Quickstart](https://requests.readthedocs.io/en/latest/user/quickstart/) — headers, JSON bodies, timeouts, and status handling.
- Real Python, [Object-Oriented Programming in Python](https://realpython.com/python3-object-oriented-programming/) — classes, instances, and `self`.
