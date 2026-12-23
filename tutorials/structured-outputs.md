# Structured Outputs

The first version of every LLM feature ends the same way: a regex trying to find the JSON object inside a reply that begins "Sure! Here's the JSON you asked for:" and ends with a friendly sign-off. Then a trailing comma breaks production at 2 a.m.

Structured outputs replace that with a contract. You describe the shape you want, the model is constrained to produce it, and your code receives something it can parse without prayer.

```callout
**In one sentence:** schema-constrained generation guarantees shape, not truth — it removes the parsing problem and leaves you with the validation problem.
```

## Fundamentals: tokens, JSON, and schemas

Three building blocks explain why structured outputs exist and where their guarantees stop:

- **Token:** the sub-word chunk an **LLM (Large Language Model)** reads and predicts one step at a time when writing a reply.
- **Regex (Regular Expression):** a brittle text-matching pattern teams used to write to extract data out of chatty prose replies.
- **JSON (JavaScript Object Notation):** a standard text format storing structured fields as `{"key": "value"}` pairs so software can parse them cleanly.
- **JSON Schema:** a formal blueprint defining exact key names, data types (`string`, `integer`, `boolean`), and allowed sets of values.

## Three levels of "please return JSON"

It helps to separate the approaches, because they promise very different things.

| Approach | How you ask | What you get | Typical failure |
| --- | --- | --- | --- |
| Prompt-only | "Respond with JSON matching this example" | Usually JSON | Prose wrappers, missing fields, trailing commas |
| JSON mode | `response_format: json_object` | Valid JSON | Valid JSON with the wrong keys |
| Schema-constrained | JSON Schema with strict mode | Valid JSON that follows the schema | Correct shape, wrong values |

Only the third one is a contract. JSON mode guarantees syntax; it does not know what fields you need. That distinction is why "we set JSON mode and it still breaks" is such a common complaint.

## What constrained generation does

The model still assigns probabilities to every possible next token, but the **decoder** (the component that selects the next token) masks out any token that would violate the schema at that position—a technique called **constrained decoding**. Once the model has emitted `{"status":`, only tokens that can begin a valid value for `status` remain eligible. For an **enum** (a closed list of allowed strings like `["paid", "pending"]`), only those exact choices are permitted.

The guarantee applies only to a *completed, non-refusal* output. OpenAI's documentation is precise about this boundary: Structured Outputs constrains completed, non-refusal output, and your application still has to handle safety refusals, incomplete responses, API errors, and business rules a schema cannot express.

```mermaid
graph TD
    R[/"Request<br/>+ schema"/] --> M(("Model"))
    M --> V{"Valid<br/>output?"}
    V -->|"yes"| O[/"Typed<br/>object"/]
    V -->|"refusal"| X[/"Refusal<br/>field"/]
    V -->|"truncated"| I[/"Incomplete<br/>status"/]
    O --> B("Validate<br/>rules")
```

That last box is the one people skip.

## The schema is a real schema

With OpenAI's implementation, strict mode supports a subset of JSON Schema and adds requirements:

- **All fields must be `required`.** Optionality is expressed as a **union with `null`** (allowing either a value or explicit `null`), not by omitting a field.
- **`additionalProperties: false` must be set** on every object to forbid unrequested keys.
- **Key order is preserved** in the output, matching the schema.
- **Composition keywords** like `allOf`, `not`, `if`/`then`/`else` are not supported.
- **Limits**: up to 5,000 object properties and 10 levels of nesting; up to 1,000 enum values across the schema.

The required-fields rule surprises people. It is also good discipline: a model that must always return `expires_at` has to decide whether it is `null`, instead of silently leaving it out.

## Defining the shape across providers (Python tabs)

Software Development Kits (SDKs) convert **Pydantic** models (Python classes with typed fields) into JSON Schemas automatically so your data contract and Python types stay in sync. Below are the two standard provider patterns side-by-side:

```python tabs
# OpenAI: Responses API strict schema parsing
from pydantic import BaseModel
from openai import OpenAI

class LineItem(BaseModel):
    sku: str
    quantity: int
    unit_price: float

class Invoice(BaseModel):
    vendor: str
    invoice_number: str
    currency: str
    line_items: list[LineItem]
    total: float
    notes: str | None

client = OpenAI()

response = client.responses.parse(
    model="gpt-4o",
    input=[
        {"role": "system", "content": "Extract the invoice fields exactly as printed."},
        {"role": "user", "content": invoice_text},
    ],
    text_format=Invoice,
)

invoice = response.output_parsed
```

```python tabs
# Anthropic: force a single strict tool schema cleanly via tool_choice
import anthropic
from pydantic import BaseModel

class Invoice(BaseModel):
    vendor: str
    invoice_number: str
    currency: str
    total: float
    notes: str | None

client = anthropic.Anthropic()
msg = client.messages.create(
    model="claude-sonnet-4-5",
    max_tokens=1024,
    tools=[{
        "name": "record_invoice",
        "description": "Emit extracted invoice fields.",
        "input_schema": Invoice.model_json_schema(),
    }],
    tool_choice={"type": "tool", "name": "record_invoice"},
    messages=[{"role": "user", "content": invoice_text}],
)
invoice = Invoice.model_validate(msg.content[0].input)
```

`output_parsed` is already a `Invoice` instance, or `None` if the model refused. No regex, no `json.loads` in a `try` block.

The equivalent raw request uses `text.format` with `type: "json_schema"`, `strict: true`, and your schema. The SDK path is preferable because it keeps the schema and the type in one place.

## Handle the three non-answers

A schema-constrained call can still fail to give you an object. There are three cases, and they need different handling.

**Refusal.** Safety systems can decline. OpenAI exposes this as a `refusal` content part rather than pretending it produced JSON. Check for it explicitly; a refusal is not a parse error.

**Incomplete.** If the response hits `max_output_tokens`, you get a truncated result with `status: "incomplete"`. With **reasoning models** (models that generate hidden thinking tokens before writing the answer), this can happen before any visible JSON starts, meaning you paid for tokens and got nothing.

**Valid but wrong.** The schema cannot know that `total` should equal the sum of `quantity × unit_price`. That is your job.

```python
if response.status == "incomplete":
    raise ValueError(f"truncated: {response.incomplete_details.reason}")

invoice = response.output_parsed
if invoice is None:
    raise ValueError("model refused")

computed = sum(i.quantity * i.unit_price for i in invoice.line_items)
if abs(computed - invoice.total) > 0.01:
    invoice = invoice.model_copy(update={"total": computed})
```

The last block is the part that makes the feature trustworthy. Schema validity is a syntax check; arithmetic is a semantic check.

## What the schema cannot say

A JSON Schema is good at shape and bad at meaning. Things it cannot express:

- **Cross-field rules** — end date after start date; total equals the sum of parts.
- **Referential integrity** — verifying that an ID like `customer_id` actually points to a real row in your database.
- **Domain truth** — the invoice number matches a real invoice.
- **Appropriateness** — the summary is faithful to the source.
- **Absence of hallucination** — every citation points to a real passage.

Keep the schema for structure, and put business rules in code or in an **evaluation** (an automated test suite checking accuracy). If a rule matters, assert it.

## Formatting has a cost

There is a real trade-off, and it is easy to miss because the JSON always looks fine. A 2024 study, *Let Me Speak Freely?*, evaluated models on reasoning and domain-knowledge tasks under free-form versus structured output. It found "a significant decline in LLMs reasoning abilities under format restrictions," and that stricter constraints generally caused greater degradation.

The mechanism is intuitive: the model must spend capacity satisfying the grammar while it solves the problem. The practical implications:

- **Do not force chain-of-thought into a JSON field.** Writing a `"reasoning"` string inside a rigid schema is not the same as letting the model think freely step by step.
- **Let it reason, then format.** Either use a reasoning model that thinks internally before emitting JSON, or make two calls: one to solve in free text, one to structure the solution.
- **Keep schemas small.** Every required field and enum is a constraint the decoder enforces.
- **Prefer a flat shape.** Deep nesting makes both generation and your own code harder.

**When to use strict schemas vs. skip them:** use strict mode whenever downstream software consumes the output (extraction, classification, database writes, UI cards). For open-ended prose or hard multi-step analysis, skip strict schemas on the thinking pass and apply formatting only as a final step.

## Design rules that hold up

| Rule | Why |
| --- | --- |
| Use enums for closed sets | Prevents invented categories and typos |
| Use `null` unions for optional values | Required-fields rule, explicit absence |
| Add a short `description` per field | The description is part of the prompt |
| Prefer `anyOf` with a discriminator over a bag of optional fields | Clear variants, easier validation |
| Keep one schema per task | Reused mega-schemas drift and confuse |
| Version the schema | Downstream code breaks when fields move |
| Validate before writing to a database | Shape is not integrity |

A **discriminated union**—a field that accepts one of several distinct shapes tagged by a fixed `Literal` constant such as `method`—is worth seeing once:

```python
from typing import Literal
from pydantic import BaseModel

class CardPayment(BaseModel):
    method: Literal["card"]
    last4: str
    network: str

class BankTransfer(BaseModel):
    method: Literal["transfer"]
    iban: str

class Payment(BaseModel):
    payment: CardPayment | BankTransfer
```

The `method` literal tells the model which branch it is in and tells your code how to route it.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `json.loads` fails | Prompt-only parsing, or JSON mode without a schema | Use schema-constrained output |
| Fields missing | Schema marked them optional | Make them required and nullable |
| Extra keys appear | `additionalProperties` not disabled | Set it to `false` everywhere |
| Schema rejected by the API | Unsupported keyword such as `allOf` or `if` | Simplify to the supported subset |
| Valid JSON, wrong values | No business-rule validation | Assert invariants after parsing |
| Truncated object | `max_output_tokens` too low | Raise the limit and handle `incomplete` |
| Quality drops on hard tasks | Format restrictions eating reasoning | Reason first, format second |
| Works in tests, breaks in prod | Schema changed without versioning | Version schemas and validate on read |

## A checklist

- Is this schema-constrained, or only JSON-shaped?
- Are all fields required, with `null` for genuine optionality?
- Is `additionalProperties: false` set on every object?
- Does the schema use only supported keywords?
- Are refusals and incomplete responses handled separately from parse errors?
- Are business rules checked after parsing?
- Is `max_output_tokens` large enough for the object plus reasoning?
- Have you compared quality against a free-form baseline on a hard task?
- Is the schema versioned and validated when read back?

## Worked example

````worked
title: Catching semantic contradiction inside valid JSON

### Problem
A marketplace indexes product reviews into a typed object (`Review`) so its dashboard can group by sentiment. Schema decoding passes cleanly, yet the model returns `"rating": 2, "sentiment": "positive"`. How do you enforce semantic consistency?

### Given
Input review: `"Aurora Headphones — 2 stars. Battery died after two days; please refund."`

### Find
Validated `Review` object aligning `rating` and `sentiment`.

### Step: Parse with strict schema first
JSON Schema guarantees all 4 keys exist with valid types and enum `sentiment in ["positive", "neutral", "negative"]`.

### Step: Assert business invariants in Python
```python
from typing import Literal
from pydantic import BaseModel

class Review(BaseModel):
    product: str
    rating: int
    sentiment: Literal["positive", "neutral", "negative"]
    refund_requested: bool

review = response.output_parsed
expected = "negative" if review.rating <= 2 else "positive" if review.rating >= 4 else "neutral"
if review.sentiment != expected and review.sentiment != "neutral":
    review = review.model_copy(update={"sentiment": expected})
```

### Answer
Initial output `sentiment="positive"` is deterministically corrected to `sentiment="negative"` before database storage.

### Takeaway
Structured Outputs guarantee **shape**, never **semantic truth**—cross-field consistency always belongs in deterministic code checks or evals.
````

````challenge
title: Why did moving a hard math eval into JSON drop accuracy 14%?
kind: Spot the architecture bug

### Prompt
An eval harness had an LLM solve word problems freely in prose and hit `89%` accuracy. To automate parsing, the team added a strict schema `{"final_number": float}` with `text_format=MathAnswer` and zero other changes. Accuracy plummeted to `75%`—even though every answer parsed cleanly! Why, and what is the 2-line fix?

### Hint
Look at what tokens constrained decoding allows at token #1 when `{"final_number":` begins!

### Solution
With `{"final_number": float}` as the **entire** output, the constrained decoder masks out all explanation tokens so the model must emit the final floating-point digits *immediately at step 1*—destroying chain-of-thought space. Either (1) use a two-step solve-then-format pass (reason in free text first, then parse into schema), or (2) use a reasoning model (`reasoning.effort: "medium"`) which thinks in internal tokens before generating the constrained JSON object.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "What is the key difference between basic JSON mode (`json_object`) and strict schema-constrained Structured Outputs?",
      "options": ["JSON mode forces strict keys; schema mode does not", "JSON mode guarantees valid syntax only, whereas strict Structured Outputs guarantees the keys, types, and enums match your JSON Schema", "Schema mode validates database foreign keys automatically", "There is no difference in Python"],
      "answer": 1,
      "why": "JSON mode ensures syntactically valid JSON, while strict schema-constrained decoding masks tokens to satisfy your schema's exact keys and allowed types."
    },
    {
      "q": "Under strict JSON Schema mode, how should you represent an optional `notes` string field on an object?",
      "options": ["Omit `\"notes\"` from the `required` array", "Keep `\"notes\"` in `required` and give it type `str | None` (nullable)", "Set `additionalProperties: true`", "Use `if`/`then` schema keywords"],
      "answer": 1,
      "why": "Strict mode requires all fields in `required`; optionality is modeled explicitly as nullable (`[\"string\", \"null\"]` / `str | None`)."
    },
    {
      "q": "Your invoice extractor passes strict JSON Schema checks, yet `invoice.total` doesn't equal the sum of `line_items`. Why?",
      "options": ["`additionalProperties: false` was ignored", "Schemas constrain syntax/shape, not cross-field arithmetic or semantic truth", "Pydantic strips floats", "Refusals only happen on lists"],
      "answer": 1,
      "why": "Constrained decoding enforces shape, not invariants like `total == sum(qty * price)`; always assert business rules in code after parsing."
    },
    {
      "q": "Why can adding heavy, deeply nested JSON schemas degrade performance on hard analytical reasoning tasks?",
      "options": ["Strict schemas prevent streaming altogether", "The model spends capacity satisfying strict token-level grammar constraints instead of reasoning freely first", "Enums disable attention heads", "Pydantic rejects nested lists"],
      "answer": 1,
      "why": "As *Let Me Speak Freely?* showed, tightly constraining generation while solving hard problems degrades reasoning; solve/reason first, then format."
    }
  ]
}
```

## Glossary

- **Structured Outputs** — constraining generation to a supplied JSON Schema.
- **JSON mode** — guarantees valid JSON syntax, not a particular shape.
- **Strict mode** — enables the schema guarantee and its schema restrictions.
- **Refusal** — a safety-based decline, exposed as a distinct content type.
- **Incomplete response** — generation stopped early, usually by a token limit.
- **Discriminated union** — a set of variants distinguished by a literal field.
- **Constrained decoding** — masking invalid tokens during generation.

## Wrapping up

Structured outputs solve the parsing problem completely and the correctness problem not at all. Use a schema for shape, require every field, handle refusals and truncation as their own cases, and validate the meaning in code. And when a task needs real reasoning, let the model think before you make it speak JSON.

## Sources

- OpenAI, [Structured model outputs](https://platform.openai.com/docs/guides/structured-outputs) — schema subset, required fields, `additionalProperties`, refusals, limits, Pydantic helpers.
- Tam et al., [Let Me Speak Freely? A Study on the Impact of Format Restrictions on Performance of Large Language Models](https://arxiv.org/abs/2408.02442), 2024 — reasoning degradation under format constraints.
- JSON Schema, [What is JSON Schema?](https://json-schema.org/overview/what-is-jsonschema) — the specification behind the format.
