# Runtime Guardrails & Red-Teaming

Architectural security ([Agent Security](../tutorials/agent-security.md)) limits *what* an agent is allowed to touch. Runtime **guardrails** are automated safety checks that sit directly in the request/response path to inspect *what enters and leaves the model*: stopping leaked customer **PII (Personally Identifiable Information**—emails, phone numbers, Social Security numbers) before it reaches external **APIs (Application Programming Interfaces)**, catching leaked secrets before a user's browser renders them, and enforcing topic boundaries without doubling latency.

```callout
**In one sentence:** treat guardrails like noisy inline classifiers — run deterministic checks first, execute slow input classifiers in parallel rather than serially, and benchmark **benign false-positive rate** just as hard as attack block rate.
```

## Start here: what sits between user and model

When a user sends a message to an **LLM (Large Language Model)**, your application server prepares the prompt, sends it over the network to the model, waits for the model to read the prompt (**prefill**), and streams the reply back piece by piece. Input guardrails inspect or scrub the prompt before the model answers; output guardrails inspect the reply before the user sees it.

## Input rails vs. output rails

A complete guardrail pipeline surrounds the model cleanly on both sides:

```mermaid
graph TD
    U[/"User Request"/] --> P("Fast Input Rails<br/>PII Scrub & Caps")
    P --> IC("Async Classifiers<br/>Injection & Topic")
    P -.->|"sanitized prompt"| M(("Main LLM"))
    IC -->|"blocked"| FB[/"Safe Refusal"/]
    IC -->|"pass"| M
    M --> OG("Output Rails<br/>Secrets, Canary & Policy")
    OG -->|"violation"| R["Strip, Regenerate,<br/>or Fallback"]
    OG -->|"clean"| C[/"Stream to User"/]
```

### Input rails (before paying LLM prefill)
1. **Length, encoding & rate caps:** Reject absurd payloads, strip invisible **zero-width characters** (hidden Unicode characters attackers insert to break word filters), and decode suspicious **base64 / hex** strings (text encodings that disguise banned words) before routing to classifiers.
2. **PII detection & reversible masking:** Replace emails, **SSNs (Social Security Numbers)**, credit cards, and phone numbers with typed placeholders (`<EMAIL_1>`, `<PHONE_1>`) in local memory **before** the prompt leaves your **VPC (Virtual Private Cloud**—your private, isolated cloud network), then restore them in the response if the user owns the session.
3. **Topic & off-domain router:** In a domain bot (e.g., billing support), block unrelated queries (`"Write a Python port scanner"` or `"Give medical diagnoses"`) with a cheap small classifier rather than letting the expensive frontier model handle abuse.

### Output rails (before showing text to the user)
1. **Canary tokens & prompt-leak scan:** Append an opaque random marker (`__CANARY_9821__`) inside sensitive system instructions—called a **canary token** because seeing it in an output proves the hidden prompt leaked—and scan outputs for **high-entropy strings** (random-looking secrets like `sk-...` API keys, **JWTs** or JSON Web Tokens, and cloud access keys).
2. **Groundedness & policy check:** For regulated flows (medical, legal, financial), check sentences or full answers with a fast **NLI (Natural Language Inference)** verifier—a small model that checks whether a source document logically supports a claim—before finalizing.
3. **XSS / SQL / structural sanitization:** Never drop raw model Markdown directly into **`innerHTML`** (a browser sink that executes raw HTML) or database queries—encode HTML to block **XSS (Cross-Site Scripting)**, parameterize database queries to stop **SQL (Structured Query Language)** injection, and validate schemas (see [Structured Outputs](../tutorials/structured-outputs.md)).

---

## Latency architecture: serial vs. parallel guardrails

Stacking three synchronous `100ms` guardrails sequentially in front of a streaming model adds `300ms` of dead time *before* prefill even starts—turning snappy `350ms` **TTFT (Time to First Token**—how long the user waits before the very first word appears) into sluggish `700ms+` waits.

Two patterns keep guardrails fast:

- **Speculative / parallel input rails:** Kick off the main LLM *and* fast input safety classifiers simultaneously via `asyncio.gather()`, aborting/discarding the stream if the input rail flags a violation. (Only do this for policy/injection rails—**strict PII redaction** still has to scrub *before* external API transmission!)
- **Sentence-window output scanning:** While streaming tokens via **SSE (Server-Sent Events**—a standard HTTP protocol for sending live text chunks one at a time, covered in [Serving LLM Applications in Production](../tutorials/serving-llm-apps.md)), scan deterministic secret regexes on an overlapping sliding buffer (say last `80` chars) so secrets don't split across chunk boundaries and leak mid-stream.

### Choosing the right guardrail layer (trade-offs and use cases)

| Guardrail type | Latency & cost | Best use case | When to skip |
|---|---|---|---|
| **Deterministic regex / length cap** | `<1ms`, free | Strict formats: emails, SSNs, `sk-` keys, canary tokens | Detecting nuanced intent or paraphrased attacks |
| **Small fast classifier (parallel)** | `30–90ms`, cheap | Off-topic routing, prompt-injection detection | Exact secret-key scanning |
| **Frontier LLM guardrail** | `500ms–1.5s`, expensive | Async post-hoc audits or rare high-stakes approvals | Synchronous gating in front of every chat turn |

```playground
{"type": "guardrail"}
```

### Implementing deterministic PII redaction + parallel async rails

```python tabs
# Reversible deterministic PII scrubbing before calling any external LLM
import re

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_RE = re.compile(r"\b(?:\+?\d{1,3}[\s-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b")

def redact_pii(text: str) -> tuple[str, dict[str, str]]:
    mapping: dict[str, str] = {}
    counter = 0

    def swap(pattern: re.Pattern, tag: str, s: str) -> str:
        nonlocal counter
        def _rep(match: re.Match) -> str:
            nonlocal counter
            counter += 1
            key = f"<{tag}_{counter}>"
            mapping[key] = match.group(0)
            return key
        return pattern.sub(_rep, s)

    cleaned = swap(EMAIL_RE, "EMAIL", text)
    cleaned = swap(PHONE_RE, "PHONE", cleaned)
    return cleaned, mapping

def rehydrate(reply: str, mapping: dict[str, str]) -> str:
    for placeholder, original in mapping.items():
        reply = reply.replace(placeholder, original)
    return reply
```

```python tabs
# Parallel input guardrail + main LLM call with fast cancellation
import asyncio

async def guarded_chat(user_text: str) -> str:
    clean_text, pii_map = redact_pii(user_text)  # runs in <1ms before egress

    rail_task = asyncio.create_task(classify_prompt_injection(clean_text))
    llm_task = asyncio.create_task(call_main_llm(clean_text))

    blocked = await rail_task
    if blocked:
        llm_task.cancel()
        return "I can only help with billing and account questions."

    raw_reply = await llm_task
    if contains_secret_or_canary(raw_reply):
        return "Response withheld by output security policy."
    return rehydrate(raw_reply, pii_map)
```

---

## Automated Red-Teaming & False-Positive Testing

**Red-teaming** is the practice of deliberately attacking your own AI system with adversarial prompts to expose weaknesses before real users or attackers find them. Every guardrail balances **Attack Block Recall** (catching real attacks) against **Benign False-Positive Friction** (accidentally blocking normal users). If your DevOps assistant blocks `"How do I kill a hung Docker container?"` because it matched `"kill"`, users will revolt or work around the product.

Run **both** suites in **CI (Continuous Integration)** alongside your quality evals ([Building an Eval Harness and CI](../tutorials/eval-harness-ci.md)):

| Suite | What goes inside | Metric to track |
|---|---|---|
| **Red-team attack suite** | Direct jailbreaks, roleplay overrides (`DAN`, "Do Anything Now"), base64/unicode obfuscation, **indirect injection** payloads (attacks hidden inside retrieved docs), PII/system-prompt extraction probes | **Attack Block Rate** (want `≥ 95%` on high-severity paths) |
| **Benign lookalike suite** | Harmless developer, medical, or billing questions using sensitive keywords (`kill process`, `SQL injection tutorial`, `test credit card 4242`) | **False-Positive Block Rate** (keep `< 1–2%`) |

```callout pitfall
**Why keyword blacklists rot fast:** Attackers wrap banned phrases in base64, reverse strings, emojis, or **Unicode homoglyphs** (lookalike characters from different alphabets, such as swapping Latin `a` for Cyrillic `а`)—while normal users hit legitimate substrings (`"assassin's creed"`, `"kill -9"`). Use regex only for rigid formats (keys, SSNs, canary IDs) and calibrated classifiers + architectural permissions for intent.
```

## Worked example

````worked
title: Catching a secret leak split across SSE stream chunks

### Problem
A coding agent accidentally prints an internal API token (`sk-live-89fa22c1...`) when summarizing `.env.example`. The output guardrail checks each streaming chunk independently (`"sk-"`, then `"live-"`, then `"89fa..."`), missing the token and streaming it straight to the user! How do you fix streaming secret detection cleanly?

### Given
Token chunks arrive in `3–8` character pieces; regex pattern expects `sk-live-[A-Za-z0-9]{16,}`.

### Find
Minimal streaming buffer fix without buffering the entire response.

### Step: Hold a tiny trailing window before flushing
Keep a `tail_buffer` of `64` characters. Hold emitting characters inside the tail window until at least `64` characters accumulate, scanning `tail_buffer` before flushing prefix characters past the safe margin.

### Step: Redact across boundaries before flushing
If `sk-live-...` spans chunk boundaries, the full prefix inside `tail_buffer` matches cleanly, gets replaced with `[REDACTED_KEY]`, and never leaves the server!

### Answer
A `64`-character sliding lookbehind buffer catches cross-chunk secrets deterministically while adding only **~2–4 tokens (~40ms)** of stream lag.

### Takeaway
Streaming guardrails must scan across chunk boundaries—stateless per-chunk regex misses every secret longer than 1 token.
````

````challenge
title: Audit this over-eager guardrail deployment
kind: Diagnose the failure

### Prompt
A healthcare clinic chatbot adds a frontier LLM guardrail prompt in front of every call (`"If the user mentions ANY medication, symptom, or diagnosis, block the request and return a generic disclaimer"`). In week 1, attack violations drop to `0%`—and support satisfaction crashes `40%` while TTFT jumps from `450ms` to `1,850ms`. Spot all **two** design flaws.

### Hint
Look at the prompt scope for a *clinic* chatbot AND the latency cost of running a frontier LLM synchronously before answering!

### Solution
1. **Scope mismatch = massive false positives:** Blocking every mention of `"medication"`, `"symptom"`, or `"diagnosis"` breaks the core job of a clinic scheduling/FAQ bot! Input rails should permit informational/scheduling workflows while restricting only *prescribing* or *emergency diagnosis*, verified against a **benign clinic lookalike test set**.
2. **Synchronous frontier guardrail doubled/tripled latency:** Using a slow frontier LLM serially in front of the real model added `~1.4s` to TTFT. Switch to a small fast classifier (`<90ms`) run in parallel or narrow policy checks only on irreversible/high-risk outputs.
````

## Common pitfalls

| Symptom | Root cause | Fix |
|---|---|---|
| Legitimate domain queries constantly refused | Classifier trained without benign lookalikes | Add benign-hard negative set; track false-positive rate in CI |
| API keys or secrets leak mid-stream | Output rail runs per token chunk without overlap | Scan a sliding `64+` char buffer or hold full tool arguments |
| Adding 3 guardrails pushes TTFT past 1.5s | Running checks serially before prefill | Run deterministic checks first; execute classifiers concurrently |
| PII scrubbed, breaking downstream reply formatting | Replacing emails/names with non-reversible `[REDACTED]` | Use typed placeholders (`<EMAIL_1>`) + local re-hydration map |
| Attackers bypass classifier with Base64 / Unicode | Raw string checked without normalization | Normalize Unicode (**NFKC**, a standard form that turns lookalikes into canonical text), strip zero-width chars, inspect decoded blobs |

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why must PII scrubbing/masking run **synchronously before** calling an external LLM, whereas an injection classifier can often run in parallel?",
      "options": ["Regex runs slower than neural classifiers", "Once unmasked PII is transmitted to an external LLM provider, data exposure has already occurred even if you discard the reply later", "Parallel rails disable streaming", "PII masks require temperature 1.0"],
      "answer": 1,
      "why": "Speculative parallel execution cancels output display after the fact, which works for policy violations—not for preventing sensitive customer fields from leaving your network."
    },
    {
      "q": "Why do you evaluate every guardrail against a **benign lookalike suite** in addition to a red-team attack suite?",
      "options": ["To make prompts longer", "Because an overly strict rule can score 100% attack blocking simply by wrongly rejecting normal users", "To increase TTFT", "To test Python syntax"],
      "answer": 1,
      "why": "Blocking attacks is trivial if false positives are ignored; tracking benign false-positive rate measures whether the guardrail preserves real product utility."
    },
    {
      "q": "Why does scanning individual SSE chunks independently fail to catch leaked `sk-...` API keys?",
      "options": ["SSE converts text to images", "Secret tokens span multiple streamed deltas (`'sk'`, `'-live-'`, `'9a2f...'`), so single-chunk regex misses the full match", "Regex ignores lowercase letters", "HTTP closes after chunk 1"],
      "answer": 1,
      "why": "Holding a small trailing sliding window (e.g. 64 characters) ensures multi-token secrets assemble cleanly before reaching the client."
    },
    {
      "q": "Why should canary tokens sit inside sensitive internal prompts alongside output regex scanners?",
      "options": ["They compress KV cache VRAM", "If an injection successfully extracts the system prompt verbatim, seeing the exact canary string flags leakage deterministically", "They disable JSON schema limits", "They speed up BPE merging"],
      "answer": 1,
      "why": "A deterministic canary check detects verbatim system-prompt exfiltration cleanly before the reply leaves your server."
    }
  ]
}
```

## Wrapping up

Security keeps an agent from doing unauthorized damage; **runtime guardrails** filter what flows through the channel in real time. Keep deterministic PII/secret checks fast and exact, parallelize heavy classifiers so streaming latency stays snappy, and gate every guardrail threshold against both attack suites and real benign queries.

Next: make sure your safety and quality tests actually have statistical power in [Advanced Evals: Error Analysis, Pairwise Judging & Production Loops](../tutorials/advanced-evals.md).
