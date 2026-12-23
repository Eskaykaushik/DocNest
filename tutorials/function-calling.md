# Function Calling with LLM APIs

**Function calling** (also called **tool calling**) is the mechanism that lets a **Large Language Model (LLM)** *request* a call to a function in your code—supplying **structured arguments** (cleanly formatted parameters)—instead of returning only plain text. It is the core building block underneath every **agent** (an AI program that repeatedly picks actions and inspects results in a loop); frameworks like **LangChain** package `@tool` decorators directly over this **API** (Application Programming Interface).

This tutorial builds that exact loop from scratch against the OpenAI API so you can see precisely what happens under the hood. Once you understand this loop, higher-level agent frameworks stop feeling like magic.

## Before you start: fundamentals & setup

If you have not built with LLM APIs before, three building blocks make function calling click:

- **Chat completion API call:** sending a list of conversation `messages` (tagged with roles like `"user"` and `"assistant"`) over the internet to a model endpoint such as `chat.completions.create` and receiving the model's reply.
- **JSON (JavaScript Object Notation):** a lightweight text format for nested key-value data—like `{"city": "Mumbai", "unit": "celsius"}`—that Python can parse cleanly with `json.loads()`.
- **JSON Schema:** a formal blueprint describing the exact field names, data types (`string`, `integer`), and allowed choices a JSON object must contain.

To run the code, you will need:

- Python 3.10+
- `pip install openai pydantic`
- An OpenAI (or compatible) API key — the same tool-calling pattern works across major providers

## Core concept: the request/response dance

Here's the thing to internalize: a model does not *call* your function. A model *asks permission to call it*, in a strictly formatted way, and your code decides whether to comply.

The loop has exactly two phases:

1. **Send** your messages plus a list of tool *definitions* (name, description, parameters).
2. **Receive** either a normal text reply or a `tool_calls` request with the function name and a JSON object of arguments. If it's a tool call, you run your function and append the result as a new message, then go back to step 1.

That loop — call, check for tool request, execute, feed the result back, repeat — is the entire "agent loop" you've read about.

```mermaid
graph TD
    U[/"Messages"/] --> M(("Model"))
    M --> C("Check<br/>Response")
    C -->|"text"| A[/"Answer"/]
    C -->|"tool_calls"| T{{"Tool"}}
    T --> R("Result")
    R -.->|"append"| U
```

## Step 1: Define a tool as a Python function

```python
import json

def get_weather(city: str, unit: str = "celsius") -> str:
    """Fake weather lookup — replace with a real API in production."""
    return json.dumps({"city": city, "temp": 22 if unit == "celsius" else 72})

print(get_weather("Bengaluru"))
# {"city": "Bengaluru", "temp": 22}
```

Nothing model-related yet. This is the function your system actually runs — the source of truth. The model never sees this code; it sees only the *description* you write for it next.

## Step 2: Describe the tool to the model

The model needs a schema, not your code. This is where the quality of your descriptions decides everything — the model uses them to pick the right tool and fill in correct arguments.

```python
tools = [
    {
        "type": "function",
        "function": {
            "name": "get_weather",
            "description": "Get the current temperature for a city.",
            "parameters": {
                "type": "object",
                "properties": {
                    "city": {
                        "type": "string",
                        "description": "City name, e.g. 'Bengaluru'.",
                    },
                    "unit": {
                        "type": "string",
                        "enum": ["celsius", "fahrenheit"],
                        "description": "Temperature unit. Defaults to celsius.",
                    },
                },
                "required": ["city"],
            },
        },
    }
]
```

Two rules that make tool definitions reliable:

- **Write the description like it's the only hint the model gets** — because it is. A vague description ("get weather") produces vague calls. "Get the current temperature for a city" plus the parameter descriptions produces good calls.
- **Mark fields `required` explicitly.** If `city` weren't listed in `required`, the model might omit it. Forgetting `required` is the most common reason tool calls arrive half-formed.

## Step 3: Run the loop

Now the full dance: send messages with the tool list, inspect what the model wants, execute, and loop back.

```python
from openai import OpenAI

client = OpenAI()

def ask_with_tools(user_message: str) -> str:
    messages = [{"role": "user", "content": user_message}]

    for _ in range(5):  # safety cap on loop iterations
        response = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=messages,
            tools=tools,
        )
        message = response.choices[0].message

        if not message.tool_calls:
            return message.content  # no tool requested — normal answer, done

        # The model wants tool calls. Execute each one.
        messages.append(message)
        for call in message.tool_calls:
            if call.function.name == "get_weather":
                args = json.loads(call.function.arguments)
                result = get_weather(**args)

            # Feed the result back as a "tool" message.
            messages.append({
                "role": "tool",
                "tool_call_id": call.id,
                "content": result,
            })

    return "Reached max tool-call iterations."

print(ask_with_tools("What's the weather in Mumbai right now?"))
```

Walk through what happens on "What's the weather in Mumbai right now?":

1. The model sees `get_weather` is available and returns a `tool_calls` list asking for `get_weather` with `{"city": "Mumbai"}` — it does **not** invent a temperature.
2. Your code executes the real function.
3. The result is appended as a `role: "tool"` message, linked to the call via `tool_call_id`.
4. The model reads the result and produces the final, grounded answer.

The `tool_call_id` link is the subtle but crucial detail: the model needs to know *which* tool request a given result belongs to, especially when a single response requests multiple tool calls.

## Why this is a loop, and why it can loop badly

The model can request a tool, see the result, and decide it needs *another* tool. That's the agent reasoning loop — and it's why the cap `for _ in range(5)` exists. Without it, a buggy tool or a confused model can bounce between tools forever, burning money. Real agent frameworks do exactly this loop internally; you just get it for free (with their own limits configured).

This is also where **evaluation** starts to matter: because the model decides which tools to call, a change to one tool's description can ripple through every downstream behavior. That's precisely the kind of regression the Evaluation tutorial teaches you to catch.

## Parallel calls and the `tool_call_id` rule

A single response may contain *multiple* `tool_calls`. When that happens, execute them all, and append one `tool` message per call with its matching `tool_call_id`. Returning results in the wrong order or mis-matched ids produces confusing failures that are hard to debug.

```python
# Note: results are linked by id, not by order.
messages.append({"role": "tool", "tool_call_id": call.id, "content": result})
```

## Hardening tools in production: `strict`, `tool_choice`, and repair

Three small upgrades turn fragile prototypes into dependable tool loops:

- **Enable strict tool schemas (`strict: true`).** Just like [Structured Outputs](../tutorials/structured-outputs.md), strict mode forces the model's token generator to obey your JSON Schema (with `additionalProperties: false` to forbid extra keys and all properties listed in `required`). Pair it with **Pydantic** (a Python library that generates schemas from typed classes) to eliminate `JSONDecodeError` crashes.
- **Control invocation explicitly with `tool_choice`.** Use `"auto"` by default, `{"type": "function", "function": {"name": "search_docs"}}` when step 1 *must* hit a lookup tool before answering, or `"none"` to forbid further calls on the final synthesis turn—keeping definitions intact for [prompt caching](../tutorials/prompt-caching-economics.md) (reusing saved computation for unchanged prompt prefixes)!
- **Return errors to the model instead of throwing.** If arguments fail Pydantic validation, return `{"error": "Missing or invalid unit; expected celsius or fahrenheit"}` as the `tool` message so the model self-corrects on the next turn.

```python tabs
# Auto-generate strict OpenAI tool schemas with Pydantic
import openai
from pydantic import BaseModel, Field

class WeatherArgs(BaseModel):
    city: str = Field(description="City name, e.g. 'Bengaluru'")
    unit: str = Field(default="celsius", description="celsius or fahrenheit")

tool_def = openai.pydantic_function_tool(WeatherArgs, name="get_weather", description="Get current weather.")
```

```python tabs
# Defensive execution + validation feedback loop
def safe_run_tool(raw_args: str) -> str:
    try:
        parsed = WeatherArgs.model_validate_json(raw_args)
    except Exception as exc:
        return json.dumps({"error": f"Invalid arguments: {exc}. Fix and retry."})
    return get_weather(parsed.city, parsed.unit)
```

## When to use function calling (and trade-offs)

Function calling connects an LLM to live data and real-world actions, but every tool definition you attach carries costs:

- **Use function calling** when the model needs dynamic facts (database rows, weather, order status), exact deterministic math, or permissioned actions (`create_ticket`).
- **Skip function calling** when a fixed pipeline suffices (for example, always running the same database lookup *before* calling the LLM once)—hardcoding deterministic steps saves an entire LLM round-trip of latency and input tokens.
- **Trade-offs:** every tool schema consumes input tokens on every turn, and letting the model choose tools introduces non-deterministic routing errors unless descriptions and schemas are sharp.

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| Model calls the wrong tool | Tool descriptions overlap or are vague | Make each description specific about what it does and when to use it |
| Tool call arrives with missing fields | Fields not listed in `required` | Add every mandatory field to `required` |
| `JSONDecodeError` on `call.function.arguments` | The model produced slightly malformed JSON | Parse defensively and ask the model to retry on failure |
| "Too many tool calls" loop | Tool keeps returning data that prompts another call | Raise your loop cap *and* fix the underlying prompt/tool logic |
| Results appear to belong to the wrong call | Mis-matched `tool_call_id` | Always echo `call.id` back in the matching `tool` message |
| Function works in chat, never gets invoked by the model | Description doesn't say *when* to use it | Add a "Use when…" clause to the description |

## Worked example

````worked
title: Resolving two parallel `tool_call_id` lookups cleanly

### Problem
A customer asks: *"Where are orders DN-1042 and DN-1087?"* The model returns two `tool_calls` in a single message (`call_1a` and `call_2b`). How do you execute both and return results without scrambling which order is which?

### Given
`response.choices[0].message.tool_calls` with `id="call_1a"` (`DN-1042`) and `id="call_2b"` (`DN-1087`).

### Find
Correct message trace appended before the second API turn.

### Step: Append the assistant message containing `tool_calls` once
Keep the assistant's `tool_calls` message directly in `messages` before emitting any `role: "tool"` messages.

### Step: Echo each `call.id` in `tool_call_id`
```python
def get_order_status(order_id):
    status = "shipped" if order_id == "DN-1042" else "packing"
    return json.dumps({"order": order_id, "status": status})

messages = [{"role": "user", "content": "Where are orders DN-1042 and DN-1087?"}]
response = client.chat.completions.create(model="gpt-4o-mini", messages=messages, tools=tools)
messages.append(response.choices[0].message)
for call in response.choices[0].message.tool_calls:
    result = get_order_status(**json.loads(call.function.arguments))
    messages.append({"role": "tool", "tool_call_id": call.id, "content": result})
```

### Answer
`"DN-1042 shipped on 2026-11-21; DN-1087 is still packing."` — `call_1a` matched `"shipped"` and `call_2b` matched `"packing"`.

### Takeaway
Parallel tool responses bind strictly by `tool_call_id`, never by array position—swapping two IDs silently swaps facts in the final reply.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "When the LLM responds with a `tool_calls` entry, who actually executes the Python function?",
      "options": ["The model executes it inside the API server", "Your application code runs the function and sends back a `role: \"tool\"` message", "JSON Schema executes it automatically", "The tokenizer runs it"],
      "answer": 1,
      "why": "The LLM only emits a structured call request (`name` + JSON `arguments`); your application code decides whether and how to execute it."
    },
    {
      "q": "When one response requests two parallel tool calls (`call_1` and `call_2`), how does the model know which result matches which call?",
      "options": ["By array index order only", "Each `role: \"tool\"` message explicitly carries `tool_call_id` matching `call.id`", "By sorting results alphabetically", "By repeating the user prompt"],
      "answer": 1,
      "why": "`tool_call_id` ties each returned result back to its originating request ID even when multiple tools run in parallel."
    },
    {
      "q": "The model repeatedly invokes `get_weather` without providing `city`, causing a crash. What is missing from the tool JSON Schema?",
      "options": ["A higher `temperature`", "`\"city\"` listed in `\"required\": [\"city\"]`", "More iterations in the `for` loop", "An async client"],
      "answer": 1,
      "why": "Omitting mandatory arguments from `required` signals to the model that those fields are optional."
    },
    {
      "q": "Why should an agent tool loop include a hard iteration cap (such as `for _ in range(5):`)?",
      "options": ["OpenAI charges extra after 5 messages", "To stop runaway loops if a failing or ambiguous tool keeps triggering more tool calls", "Because `json.loads` stops working on turn 6", "To disable parallel calls"],
      "answer": 1,
      "why": "A confused model or unhelpful tool output can cause infinite retry loops that burn tokens and stall requests unless bounded."
    }
  ]
}
```

## Glossary (for quick reference)

- **Function/tool calling** — the API pattern where a model requests a structured call to a user-provided function.
- **Tool definition** — the JSON schema (name, description, parameters) the model sees.
- **`tool_calls`** — the part of a model response requesting execution of one or more tools.
- **`tool` message** — a message carrying a tool's result back to the model, linked by `tool_call_id`.
- **Agent loop** — the repeated send → check tool calls → execute → feed back → send cycle.
- **`tool_call_id`** — the identifier linking a tool result to the specific call it answers.

## Wrapping up

Function calling is two steps you now own end to end: describing your functions to the model in a schema, and running the send-execute-feed-back loop until the model has what it needs. The `@tool` decorators in higher-level agent frameworks are nothing more than this loop wearing a friendlier coat. A good next step: add a second tool (say, a product lookup) to the loop above, give it an overlapping description with `get_weather`, and watch how much the quality of tool *selection* depends on how you write the descriptions.
