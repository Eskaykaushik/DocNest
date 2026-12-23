# How LLMs Actually Work

Chatbots feel like they understand you. They don't — not the way you or I understand a conversation. An **LLM (Large Language Model)** is a very large neural network that has learned one statistical task extremely well: *predict the next **token*** (the next word or subword text piece). Everything impressive — and everything misleading — about these models follows from that single fact.

This tutorial connects Transformers, neural networks, and training into a complete mental model of what happens when you send a prompt and get an answer.

## Before we start

No code is required here — this is a concepts page. Two foundational ideas from earlier tutorials are all you need:
- **Neural networks learn by adjusting weights:** a model stores patterns inside millions or billions of tunable numbers (**weights**) adjusted during training.
- **Transformers relate tokens via attention:** a Transformer processes a sequence of text pieces in parallel and uses **attention** to figure out which earlier tokens matter for predicting the next one.

Everything else — tokenization, logits, training phases, and sampling — is explained step by step below.

## Tokenization: the model doesn't read words

The first thing to internalize: the model doesn't see characters or whole words. It sees **tokens** — pieces of text of varying length, produced by a **tokenizer** (the splitter that converts text into integer IDs and back).

```text
"DocNest is a study place for AI enthusiasts"
→  ["Doc", "Nest", " is", " a", " study", " place", " for", " AI", " enthusiasts"]
```

"DocNest" is rare, so it splits into two common pieces. Common words often stay whole. Each token maps to a number, and that number becomes the input to the network. Two consequences follow:

- **The context window is measured in tokens**, not words. The **context window** is the maximum number of tokens the model can hold in view at once — so "DocNest" costing 2 tokens means rare vocabulary eats your budget faster than plain prose.
- **Rare words are split into pieces the model knows well.** This is why the model can write about topics never spelled out in its training data — it's assembling known fragments.

## The core operation: predict the next token

At its heart, an LLM does one thing, one token at a time:

```text
input:    "The capital of France is"
output:   " Paris"     (probability 0.62)
          " paris"     (probability 0.18)
          " Paris?"    (probability 0.03)
          ...
```

```mermaid
graph TD
    P[/"Prompt"/] --> TK("Tokenize")
    TK --> E("Embed")
    E --> L(("Transformer<br/>Layers"))
    L --> G("Logits")
    G --> S("Sample")
    S --> N[/"Next<br/>Token"/]
    N -.->|"append"| TK
```

Each token ID is first looked up in an **embedding** table (turning the ID into a vector of numbers), passed through Transformer layers, and turned into **logits** (raw, unnormalized scores for every token in the vocabulary — typically 50,000–100,000 options). Softmax turns those logits into a **probability distribution**, and the sampler picks one token.

Everything else is built on this loop:

- **Generation** — write the predicted token, append it to the input, predict the next, repeat. This is the decoder loop from the Transformers tutorial.
- **Your whole conversation** — every message you've sent is in the input; the model just keeps predicting the next token, including all the words in its replies.

## Why it sounds so smart: training on the internet

A model with random weights would predict garbage. LLMs learn the next-token distribution by training on an enormous **corpus** (a massive collection of text from books, code, and the public web). The training loop is the same gradient-descent loop from Neural Networks, run at epic scale in two stages:

- **Pretraining** — predict the next token over trillions of tokens, adjusting weights to improve the prediction. This is where the model's vast "knowledge" is stored — not in a database, but *in the weights*.
- **Post-training** — after pretraining, the model is tuned further on curated Q&A examples and human or AI feedback so it becomes helpful, honest, and safe instead of just auto-completing web pages.

That second step is why the model *behaves* like an assistant. But underneath, it never stopped being a next-token predictor.

## The consequences: hallucination and the knowledge problem

Understanding "it's a next-token predictor" explains every famous failure mode:

- **Hallucination.** The model isn't retrieving a fact from a database — it's generating the *most statistically plausible* continuation. If a plausible-sounding claim is common in its training data, or if the pattern fits, it will produce it with total confidence. It has no internal "check the facts" step.
- **No real knowledge of your world.** Its knowledge froze at the end of pretraining. New products, recent events, and your internal documents do not exist in the weights — which is why **RAG (Retrieval-Augmented Generation)** exists: look up the real facts first and paste them into the prompt instead of expecting the model to remember them.
- **Length and repetition.** Because it commits token by token, a wrong early decision compounds — the model can go down a confident, wrong path and never correct itself.

None of this makes LLMs less useful. It just means the correct mental model is: *an extremely capable text-pattern engine, not a truth engine.* You verify its facts, and you give it the data it needs — the way every reliable LLM application does.

## Sampling: why the same prompt gives different answers

Prediction returns a probability distribution. How do you pick a token from it? Three common strategies:

- **Greedy** — always pick the most likely token. Deterministic, but robotic and repetitive.
- **Temperature** — divide the logits by a temperature before taking probabilities. Low temperature (≈0) sharpens the distribution → predictable, near-greedy. High temperature flattens it → varied, creative, occasionally nonsense.
- **Top-p (nucleus)** — pick randomly, but only among the smallest set of tokens whose combined probability exceeds `p`. A practical randomness dial.

This is why setting `temperature=0` during **evals** (automated model evaluations) matters — it removes randomness so test runs can be compared fairly.

## Trade-offs: when to use an LLM vs. plain code

| Task | Use an LLM when | Skip an LLM when |
|---|---|---|
| **Language & synthesis** | Summarizing tickets, drafting replies, extracting fields from messy prose | Exact deterministic templates or fixed string formatting suffice |
| **Facts & arithmetic** | Combined with **RAG** or calculator/database tools that supply real values | You need guaranteed exact math or private live facts from memory alone |
| **Routing & classification** | Categories depend on nuance and phrasing | Simple keyword, regex, or classical ML rules already solve it at 100× lower cost |

## The map of everything you've learned

You now have the whole stack in one line: **tokens in → a big stack of Transformer blocks, trained by next-token prediction → a probability distribution → one token sampled → repeat.** Each tutorial you've done maps onto it:

- Transformers — the blocks in the middle
- Neural Networks — how those blocks learned
- Machine Learning — the train/test discipline that made the learning reliable
- Prompt Engineering — how to shape the input so the next-token prediction lands where you want
- RAG — giving the model the facts it doesn't actually know
- Agents — wrapping the loop with tools so it can *do* things, not just predict

## Common pitfalls

| Mistake | Why it happens | Fix |
|---|---|---|
| Trusting model statements as fact | It's a pattern generator, not a truth engine | Verify outputs; give it sources (RAG) |
| "Why does it not know about X?" | Knowledge frozen at pretraining | Provide the context in the prompt |
| Confusing token limits with word limits | Context is counted in tokens | Budget context in tokens |
| Repetitive, robotic output | Greedy sampling | Raise temperature slightly |
| Random results during testing | Temperature > 0 | Set temperature=0 for evals |

## Worked example

A support lead asks a chatbot for yesterday's ticket count — a number that lives in DocNest's ticket system, not in the model's weights.

**Input:** "How many support tickets did DocNest close on 2026-11-22?"
**Output:** "DocNest closed 42 support tickets on 2026-11-22." — invented, not retrieved.

```text
prompt: "How many support tickets did DocNest close on 2026-11-22?"
step 1  next token " 42"       p=0.37  sampled
step 2  next token " support"  p=0.61  sampled
step 3  next token " tickets"  p=0.94  sampled
step 4  next token "."         p=0.88  sampled
final   "DocNest closed 42 support tickets on 2026-11-22."
```

Nothing in that loop checks a database; "42" is just the most probable-looking continuation. RAG fixes it by putting the real count in the prompt before the first token is sampled.

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does an LLM count context limits in tokens rather than words or characters?",
      "options": ["Every word always equals one token", "The tokenizer splits text into common subword fragments; rare words cost multiple tokens", "Tokens compress images into text", "Browsers enforce token limits"],
      "answer": 1,
      "why": "Subword tokenizers keep frequent words whole and split rare words into multiple fragments, directly affecting both context length and cost."
    },
    {
      "q": "Why does a chatbot confidently invent a number like `42` when asked about private internal tickets?",
      "options": ["Its database lookup timed out", "It generates statistically plausible continuations from weights without checking facts", "Its temperature was too low", "Tokenization corrupted the number"],
      "answer": 1,
      "why": "Without retrieval (RAG) or tool calls providing the facts in context, the model simply samples the most likely continuation from pretraining patterns."
    },
    {
      "q": "For reproducible automated evaluations, what sampling setting should you use?",
      "options": ["High temperature (e.g. `1.2`)", "Temperature `0` (or near-greedy sampling)", "No system prompt", "Always pick the lowest probability token"],
      "answer": 1,
      "why": "Raising temperature flattens the probability distribution and introduces run-to-run randomness; `temperature=0` makes evaluations repeatable."
    },
    {
      "q": "How does a stateless LLM API remember turn 1 of a chat when answering turn 4?",
      "options": ["It modifies its weights during the chat", "Your client sends the previous turns back inside the prompt every call", "It reads your browser cookies", "It saves tokens inside embeddings automatically"],
      "answer": 1,
      "why": "The model does not store memory inside weights between requests; your application re-sends the conversation transcript each turn."
    }
  ]
}
```

## Glossary (for quick reference)

- **Token** — the text fragment the model actually processes; context is counted in tokens.
- **Next-token prediction** — the single task an LLM is trained to do.
- **Probability distribution** — the model's score for every possible next token.
- **Pretraining** — learning next-token prediction over a huge corpus; where "knowledge" lives in the weights.
- **Post-training** — tuning the model to be a helpful, safe assistant.
- **Sampling** — choosing the actual next token from the distribution (greedy, temperature, top-p).
- **Temperature** — a knob that sharpens or flattens the sampling distribution.
- **Hallucination** — confident, plausible, and wrong generations.

## Wrapping up

Everything an LLM does reduces to one loop: tokenize, predict the next token, sample, append, repeat. The knowledge is in the weights, the behavior comes from training, and the failures come from being a pattern engine asked to behave like a fact engine. Carry that model forward and the entire rest of the curriculum — prompting, RAG, agents, evaluation — becomes engineering around a next-token predictor.

A good next step: explore **Byte-Pair Encoding (BPE)** merges and **Key-Value (KV) cache** GPU memory (**VRAM**) math in [Under the Hood of LLM Inference](../tutorials/llm-inference-internals.md), or tackle confabulation defenses in [Hallucinations & Reliability](../tutorials/hallucinations-and-reliability.md).
