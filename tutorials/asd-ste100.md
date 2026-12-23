# ASD-STE100: Simplified Technical English for Unambiguous AI & Engineering Docs

Natural English is full of traps: one word wears three parts of speech (*run*, *check*, *light*), four nouns pile up without a preposition, and a single passive sentence hides who is responsible for acting. Humans guess from context — sometimes wrongly — and **LLMs (Large Language Models)** trained on messy prose mirror that ambiguity straight into tool calls, **RAG** (*Retrieval-Augmented Generation*, fetching external documents to ground AI answers) responses, and generated code.

**ASD-STE100 (Simplified Technical English)** is an international controlled-natural-language standard created to eliminate lexical and structural ambiguity in safety-critical engineering documentation. Its rules happen to double as one of the sharpest disciplines available for authoring **system prompts, agent specs (`AGENTS.md`), SOPs (Standard Operating Procedures), and RAG knowledge bases**.

```callout
**In one sentence:** ASD-STE100 shrinks English down to a strict ~900-word single-meaning core dictionary plus clear grammar limits — **one word = one meaning, active voice, max 3-noun clusters, max 20 words per step** — so neither human technicians nor AI models have to guess.
```

## Before we start

You don't need linguistics or aerospace experience to apply ASD-STE100. Three plain writing concepts cover everything below:
- **Controlled natural language:** a subset of English with a restricted vocabulary and strict sentence rules so every instruction has only one possible reading.
- **Parts of speech:** whether a word acts as a **noun** (a thing, like *a check*), a **verb** (an action, like *to check*), or an **adjective** (a modifier).
- **Active vs. passive voice:** active voice names the actor directly (*"Flush the cache"*), while passive voice hides who acts (*"The cache should be flushed"*).

## Origins and structure of ASD-STE100

Originally launched in the late 1970s/1980s by **AECMA** (now **ASD**, the Aerospace, Security and Defence Industries Association of Europe) and maintained by the **Simplified Technical English Maintenance Group (STEMG)**, ASD-STE100 evolved from aerospace maintenance manuals into an industry-wide specification used across aviation, defense, medical hardware, and industrial software. **Issue 8** arrived in 2021, and **Issue 9** (released **January 2025**) refined terminology recognition and technical-noun rules for digital checkers and automated authoring pipelines.

The specification is split into two tightly coupled parts:

| Part | What it defines | Key invariant |
| --- | --- | --- |
| **Part 1 — Writing Rules** | Grammar, sentence structure, punctuation, safety notices, procedural layout | Eliminates structural ambiguity (sentence caps, active voice, noun cluster limits) |
| **Part 2 — Dictionary** | ~900 approved general words + unapproved synonyms with prescribed replacements | **1 word = 1 part of speech = 1 meaning** (plus domain Technical Nouns & Technical Verbs) |

```mermaid
graph LR
    A["Raw Technical Prose"] --> B["Part 1: Writing Rules"]
    A --> C["Part 2: Dictionary"]
    B --> D{"Constraints Check"}
    C --> D
    D -->|"Words <= 20 / 25"| E["Unambiguous STE Text"]
    D -->|"1 Meaning / Active Voice"| E
    E --> F["Human Technicians<br/>&amp; Translation"]
    E --> G["Prompts, Specs &amp;<br/>RAG Pipelines"]
```

## Part 2: Controlled vocabulary ("one word, one meaning")

Standard English celebrates variety: *start*, *begin*, *commence*, *initiate*, *kick off*. In technical procedures and RAG documents, synonyms fragment retrieval and confuse non-native readers. Standard words also slip between verbs and nouns (*"Check the oil check"* or *"File the file"*).

ASD-STE100 enforces three lexical rules:

1. **No unapproved synonyms:** Only approved dictionary words are allowed for general concepts. Use **`start`**, not *commence*, *initiate*, or *begin*; use **`use`**, not *utilize*; use **`follow`**, not *adhere to*.
2. **One part of speech per word:** If a word is approved as a **noun** (*a crack*, *a test* vs. *to test*), do not invent verb or adjective uses outside the dictionary entry. For example, **`test`** is approved as a verb (and technical process) where specified, whereas **`close`** means *shut* (not *near*), eliminating **homograph** confusion (words spelled identically with unrelated meanings).
3. **Company Technical Nouns (TN) and Technical Verbs (TV):** Because ~900 base words cannot name every valve, **API** (Application Programming Interface) endpoint, or server role, authors may introduce domain **Technical Nouns** (`O-ring`, `token bucket`, `Kubernetes pod`, a deployable container unit) and approved **Technical Verbs** — provided each term belongs to an allowed category and is used consistently across every file.

## Part 1: Core writing rules and hard limits

ASD-STE100 removes guesswork with concrete, inspectable rules:

### 1. Hard sentence-length caps

Long compound sentences bury conditions and cause skipped steps.

| Sentence type | Max length | Structural rule |
| --- | --- | --- |
| **Procedural (instructions)** | **20 words** | Exactly **one instruction per sentence**; start with an imperative verb |
| **Descriptive (background)** | **25 words** | One topic/idea per sentence; split complex logic into vertical lists |

*(Note: Under STE word-counting rules, a hyphenated compound noun counts as **one word**, encouraging crisp hypenation when two words form a single unit.)*

### 2. Noun cluster cap (max 3 nouns)

Stacking modifiers forces parsers — human and LLM alike — to guess which noun modifies which. **Rule 2.1 limits consecutive nouns to at most three.**

| Unclear noun cluster | Why it breaks | STE rewrite |
| --- | --- | --- |
| `Aircraft engine fuel pressure indicator check` (6 nouns) | Reader cannot see modifier boundaries without domain guessing | `Check the fuel-pressure indicator of the aircraft engine.` |
| `Legacy token bucket rate limit config override` (7 nouns) | Retrieval and code-gen agents misread which noun owns `override` | `Override the rate-limit configuration for the legacy token bucket.` |

When a multi-word technical name is unavoidable, bind tight pairs with hyphens (`fuel-pressure`, `rate-limit`) or break the chain with prepositions (`of`, `for`, `in`).

### 3. Active voice over passive voice

Procedural instructions **must** use active voice with an explicit imperative actor:

- **Avoid:** *"The cache should be flushed after schema migration is completed."* (Who flushes it? When?)
- **STE:** *"Flush the cache after you complete the schema migration."*

Passive voice is restricted strictly to descriptive prose — and even then, only when the actor is unknown, unimportant, or irrelevant to the reader's action.

### 4. Restrict `-ing` words, keep articles, cut nominalizations

- **No progressive/continuous verb tenses:** Avoid *"is processing"*, *"was starting"*, *"will be validating"*. Use simple present, simple past, or simple future (*"processes"*, *"started"*, *"will validate"*). Uncontrolled `-ing` participles frequently create **dangling modifiers** (descriptive phrases that don't clearly attach to the right subject).
- **Never omit articles (`a`, `an`, `the`):** Shorthand notes (*"Open valve and press switch"*) cause machine-translation and LLM parsing errors. Keep articles in full sentences.
- **Avoid nominalizations:** Turning crisp verbs into heavy nouns adds filler without clarity. Write **`inspect`** instead of *"perform an inspection of"*, and **`configure`** instead of *"carry out configuration for"*.

### 5. Safety notices: `WARNING`, `CAUTION`, `NOTE`

ASD-STE100 separates operational risk levels cleanly — a pattern directly applicable to guardrails in agent runbooks and **CI** (Continuous Integration — automated checks on every code change) docs:

| Block | Scope | Required grammar |
| --- | --- | --- |
| **`WARNING`** | Risk of **injury or death** | Imperative command or clear statement naming the specific hazard first; state precondition before action (*"Before you touch X, disconnect Y."*) |
| **`CAUTION`** | Risk of **equipment or data damage** | Same strict imperative + specific consequence structure (never put physical-injury notices under Caution) |
| **`NOTE`** | Helpful **clarifying context** | Information only — **never contains a command or imperative verb** |

## Before and after: translating a real engineering runbook

Here is how ASD-STE100 turns typical internal documentation into crystal-clear instructions for engineers, incident responders, and AI agents:

| Before (typical docs) | After (ASD-STE100) | Rules applied |
| --- | --- | --- |
| *"Before initiating a primary database cluster failover validation test, ensure all active customer traffic sessions have been drained to secondary regions and verify no ongoing schema migration operations are running."* (31 words, passive, 5-noun cluster, synonym bloat) | *"Before you test primary failover: 1. Drain all active customer traffic to the secondary region. 2. Verify that no schema migration runs now."* (Split steps: 11 words + 7 words + 5 words) | Condition first; **start/begin/initiate → test**; vertical steps; active voice; simple tense; <= 20 words per procedural sentence |
| *"NOTE: Make sure you verify the SHA-256 checksum prior to deploying the artifact."* | *"NOTE: The deployment pipeline checks the SHA-256 checksum (file integrity fingerprint) automatically."* *(or move `"Verify the SHA-256 checksum before you deploy the artifact."` into a numbered step)* | **`NOTE` supplies facts, never commands**; active simple tense |

## Why ASD-STE100 matters for AI systems

1. **Higher-precision RAG & Hybrid Search:** When an enterprise replaces five synonyms (*"terminate"*, *"kill"*, *"shut down"*, *"decommission"*, *"halt"*) with one approved verb (*"stop"*), **BM25** (exact keyword-overlap search) and **embedding alignment** (semantic vector matching) stop fragmenting across documents.
2. **Tighter System Prompts & `AGENTS.md` Files:** Coding agents routinely misinterpret long, negative, multi-clause sentences (*"Try not to refactor files unless it's necessary for..."*). Writing rules in STE style (**one instruction per line, active voice, under 20 words, precondition first**) leaves far less room for model drift.
3. **Predictable Ontology & Entity Extraction:** Pairing ASD-STE100 (**human prose discipline**) with **Ontology-Driven Architecture** (a formal machine-readable schema of entity types and relationships) eliminates duplicate terms before unstructured docs even reach an extraction prompt.

## Automating checks: a lightweight STE-style linter in Python

Enterprise tools like HyperSTE or Acrolinx enforce the full ASD-STE100 Issue 9 dictionary and parse trees. You can already catch high-value violations — overly long procedural lines, banned passive auxiliaries, `-ing` continuous verbs, and common synonym bloat — in a small CI check for specs and `README`/runbook **PRs** (Pull Requests — proposed changes submitted for review):

```python
import re

SYNONYM_MAP = {
    "commence": "start",
    "initiate": "start",
    "utilize": "use",
    "terminate": "stop",
    "verify": "check",   # context-dependent technical noun/verb example
    "ensure": "make sure",
    "prior to": "before",
}

PASSIVE_RE = re.compile(r"\b(is|are|was|were|be|been|should be|must be)\s+\w+ed\b", re.I)

def lint_step(sentence: str) -> list[str]:
    issues = []
    words = re.findall(r"[A-Za-z0-9'-]+", sentence)
    if len(words) > 20:
        issues.append(f"Too long for a procedure ({len(words)} words > 20 max).")
    if PASSIVE_RE.search(sentence):
        issues.append("Possible passive voice; use imperative active voice.")
    lower = sentence.lower()
    for bad, preferred in SYNONYM_MAP.items():
        if re.search(rf"\b{re.escape(bad)}\b", lower):
            issues.append(f"Unapproved term '{bad}' -> consider '{preferred}'.")
    return issues

print(lint_step("Prior to starting, the panel should be removed and utilized carefully."))
```

````worked
title: Rewriting a noisy AI agent instruction block to ASD-STE100 rules

### Problem
You find this line in a production `AGENTS.md` file:
> *"When a database schema modification is being performed, make sure that you are validating any existing downstream migration tests before utilizing the deployment script."* (25 words)

Rewrite it to satisfy ASD-STE100 procedural rules.

### Given
Word count: `25` words (exceeds procedural `20`-word cap), uses passive + progressive tenses (`"is being performed"`, `"are validating"`), includes unapproved word `"utilizing"`, bundles a precondition plus two actions, and stacks `"downstream migration tests"`.

### Step: Put the precondition first and separate actions
1. Lead with the condition (`Before you change the database schema:`).
2. Put each instruction on its own imperative step under `20` words, swap `utilize -> use`, and use simple active verbs.

### Answer
> Before you change a database schema:
> 1. Run the downstream migration tests.
> 2. Use the deployment script after all tests pass.

### Takeaway
Splitting nested clauses into a precondition plus 1-action imperative steps under 20 words eliminates both human misreading and agent rule-skipping.
````

````challenge
title: Spot the hidden ASD-STE100 violations
kind: Rule check

### Prompt
Inspect these three short technical statements and name the exact ASD-STE100 violation in each:
1. `Engine oil temperature sensor harness bracket failure requires inspection.`
2. `NOTE: Disconnect the power cable before you remove the battery tray.`
3. `The worker node is processing the queued inference batch.`

### Hint
Check noun cluster length, `NOTE` grammar rules, and progressive `-ing` tenses.

### Solution
1. **Six-noun cluster + nominalization (`requires inspection`):** Split the noun stack with prepositions and convert nominalization into a direct verb (e.g., *"Inspect the bracket of the harness for the engine oil temperature sensor."* — or hyphenate approved multi-word technical names).
2. **Command inside a `NOTE`:** Notes must only give information, never commands. Move `"Disconnect the power cable before you remove the battery tray."` into a numbered procedural step (or a `CAUTION` if equipment damage is possible).
3. **Progressive tense (`is processing`):** ASD-STE100 prohibits continuous tenses. Rewrite in simple present: *"The worker node processes the queued inference batch."*
````

## Trade-offs: when to use vs. skip ASD-STE100

| Context | Apply STE strictly? | Why |
|---|---|---|
| **Procedures, safety rules, runbooks, `AGENTS.md`** | **Yes** | Eliminates skipped conditions, ambiguous pronouns, and agent misreads |
| **RAG knowledge bases & tool contracts** | **Yes** | One term per concept keeps keyword and embedding retrieval consistent |
| **Tutorials, blog posts, marketing copy** | **No** (borrow clarity only) | Narrative writing needs varied rhythm and tone; strict 900-word STE sounds robotic |
| **Creative or brainstorming prompts** | **No** | Strict lexical limits restrict style exploration |

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| Readers or agents skip a prerequisite | Condition buried at the end of a long sentence | Put the condition first (*"Before you X, do Y."*) and split steps at ≤ 20 words |
| Action hidden inside a `NOTE` block | Using `NOTE:` as a mini-instruction | Keep `NOTE` strictly factual; move commands into numbered steps or `CAUTION` |
| Retrieval misses docs for the same concept | Synonym drift (*stop*, *halt*, *terminate*, *kill*) | Pick one approved term across every file and enforce it in CI |
| Long unparseable compound names | Stacking 4+ consecutive nouns | Cap clusters at 3 nouns; break chains with prepositions (`of`, `for`) or approved hyphens |
| Telegraphic, robotic commands fail translation | Dropped articles (`a`, `an`, `the`) or continuous `-ing` verbs | Keep full articles and simple present/imperative verbs (*"processes"*, not *"is processing"*) |
| Over-restricting product/domain names | Trying to rewrite domain terms with base words | Register stable **Technical Nouns** (`Kubernetes pod`, `KV cache`) and keep them consistent |

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "What are the maximum word limits per sentence in ASD-STE100 for procedural vs. descriptive sentences?",
      "options": [
        "10 words procedural / 15 words descriptive",
        "20 words procedural / 25 words descriptive",
        "30 words procedural / 50 words descriptive",
        "No fixed word limits exist"
      ],
      "answer": 1,
      "why": "ASD-STE100 caps procedural instructions at 20 words (1 instruction per sentence) and descriptive sentences at 25 words."
    },
    {
      "q": "What is the maximum number of consecutive nouns allowed in an ASD-STE100 noun cluster?",
      "options": [
        "2 nouns",
        "3 nouns",
        "5 nouns",
        "Unlimited if all words are in the dictionary"
      ],
      "answer": 1,
      "why": "Rule 2.1 limits noun clusters to at most 3 nouns; longer chains must be broken up with prepositions or hyphens where appropriate."
    },
    {
      "q": "Which rule governs a `NOTE` block in ASD-STE100?",
      "options": [
        "It must contain at least one imperative verb",
        "It supplies clarifying information only and must never contain a command",
        "It warns about fatal physical hazards",
        "It must be written exclusively in passive voice"
      ],
      "answer": 1,
      "why": "Commands and hazard actions belong in procedural steps, WARNING (injury/death), or CAUTION (equipment damage); NOTE provides factual context only."
    },
    {
      "q": "How does Part 2 (the Dictionary) of ASD-STE100 prevent lexical ambiguity?",
      "options": [
        "It bans all Technical Nouns",
        "It restricts each approved general word to a single part of speech and a single meaning, banning unapproved synonyms",
        "It forces every sentence into past tense",
        "It removes articles (a, an, the) from sentences"
      ],
      "answer": 1,
      "why": "One word = one part of speech = one meaning eliminates synonym drift and homograph ambiguity; articles must always remain intact."
    },
    {
      "q": "Why does authoring RAG manuals and system prompts in ASD-STE100 improve AI reliability?",
      "options": [
        "It compiles text directly into binary weights",
        "Single approved terms stop synonym fragmentation in retrieval, and short active imperative steps reduce LLM instruction misinterpretation",
        "It increases context window size in GPUs",
        "It bypasses the need for API keys"
      ],
      "answer": 1,
      "why": "Consistent terminology tightens both BM25/embedding matching, while short, active, condition-first steps leave little ambiguity for models to misparse."
    }
  ]
}
```

## Wrapping up

ASD-STE100 proves that clarity is an engineering constraint, not just good taste. By bounding sentence length (`20`/`25` words), capping noun stacks at `3`, enforcing **active imperative steps**, and pinning every word to **one meaning**, you build manuals, specs, prompts, and RAG sources that both engineers and AI models read the same way on the first pass.

Next: pair controlled natural language with machine-readable domain rules in [Ontology & Ontology-Driven Architecture](../tutorials/ontology-driven-architecture.md) or apply concise instruction craft to [Briefing Your Agent: AGENTS.md and CLAUDE.md](../tutorials/agents-md.md).

## Sources

- ASD / STEMG, [ASD-STE100 Simplified Technical English Official Site](https://www.asd-ste100.org/) — specification governance, Issue 8 (2021) and Issue 9 (January 2025) overview, Part 1 Writing Rules, and Part 2 Dictionary structure.
- ASD-STE100 Specification Summary & Rules Reference — sentence limits (20 words procedural, 25 words descriptive), Rule 2.1 (max 3-noun clusters), active vs. passive restrictions, progressive `-ing` rules, mandatory articles, and Section 7 `WARNING`/`CAUTION`/`NOTE` distinctions.
