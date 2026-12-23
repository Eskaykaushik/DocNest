# Transformers Explained

Every modern language model — GPT, Claude, LLaMA — is built on one architecture: the **Transformer**. Introduced in the 2017 paper *"Attention Is All You Need,"* it replaced the **recurrent neural networks** (older models that read text strictly one word at a time) that came before it. This tutorial explains what problem it solved, what **attention** actually does, and how the pieces stack together, without heavy algebra.

This is the deep learning bridge to **LLMs** (Large Language Models): by the end, "a stack of Transformer blocks" won't feel mysterious anymore.

## Before we start

You don't need linear algebra beyond two simple ideas from [Neural Networks from Scratch](../tutorials/neural-networks.md):
- **Vectors:** a word or **token** (a subword text piece) is represented as an ordered list of numbers called a vector.
- **Layers and training:** a neural network passes vectors through stacked layers of tunable numbers (**weights**) and adjusts those weights using gradients during training.

Everything specific to Transformers — Query, Key, Value, softmax, and residual blocks — is built step by step below.

## The problem: words are sequential, and that was slow

Before Transformers, language models used **recurrent neural networks (RNNs)** that processed text one word at a time, keeping a "memory" as they went. This had a fatal flaw: the memory had to carry everything through every step. By the time the model reached word 500, the information from word 5 was a faint, distorted echo. Long-range relationships — "the cat that we saw last week in the park is sleeping" needs to connect "cat" and "is" across many words — were hard to learn.

Even worse, processing was **sequential**: word 2 couldn't be handled until word 1 was done, so you couldn't use fast parallel hardware to its full potential. Training big RNNs was slow for this reason alone.

The Transformer's fix was radical: process *all* words at once, and let each word decide — directly, at any distance — which other words it should pay attention to.

## Attention: the core mechanism

**Attention** is the answer to one question: *given a word, which other words in the sentence matter for understanding it?*

In "The animal didn't cross the street because **it** was too tired," the word "it" needs to know it refers to "animal" (not "street"). Attention is the mechanism that lets "it" look at every other word, score how relevant each one is, and pull information from the relevant ones.

The mechanics, in one picture:

1. Every word gets three vectors: a **Query (`Q`)** (what am I looking for?), a **Key (`K`)** (what do I offer?), and a **Value (`V`)** (the information I carry).
2. For a given word, you match its Query against every word's Key to get a raw relevance score.
3. Scores are normalized with **softmax** — a formula that converts any list of scores into positive weights that add up to `1` (100%).
4. You blend the Values together using those weights — taking most of your update from the words that scored high.

```text
"it"                                 "animal"
query  = [?]  ————————————————→  key = [.…]  score = 0.89   ← very relevant
                     \                "street"
                      \——→            key = [….]  score = 0.11   ← barely relevant

  "it" pays 89% of its attention to "animal",
  and takes 89% of its updated meaning from "animal"'s value.
```

```mermaid
graph LR
    T[/"Tokens"/] --> Q("Query")
    T --> K("Key")
    T --> V("Value")
    Q --> S("Scores")
    K --> S
    S --> M("Softmax")
    M --> B("Blend")
    V --> B
    B --> O[/"Context"/]
```

Every word does this simultaneously — that's why it's called **self-attention** (words attending to words in their own sentence). Click **`it`** or any word below to see how one attention head links distant tokens across the sentence:

```kg
{
  "title": "Self-Attention Token Graph (Pronoun Head)",
  "height": 410,
  "types": {
    "Pronoun": { "color": 1, "badge": "PRO" },
    "Noun": { "color": 4, "badge": "NN" },
    "Verb": { "color": 3, "badge": "VB" },
    "Adj": { "color": 5, "badge": "ADJ" }
  },
  "nodes": [
    { "id": "animal", "label": "animal (pos 1)", "type": "Noun", "props": { "role": "referent" } },
    { "id": "cross", "label": "cross (pos 3)", "type": "Verb", "props": { "tense": "infinitive" } },
    { "id": "street", "label": "street (pos 5)", "type": "Noun", "props": { "role": "object" } },
    { "id": "it", "label": "it (pos 7)", "type": "Pronoun", "props": { "query": "who was tired?" } },
    { "id": "tired", "label": "tired (pos 10)", "type": "Adj", "props": { "cue": "living subject" } }
  ],
  "edges": [
    { "from": "it", "to": "animal", "label": "ATTN 0.89", "props": { "score": 0.89, "head": "coreference" } },
    { "from": "it", "to": "street", "label": "ATTN 0.11", "dashed": true, "props": { "score": 0.11, "reason": "roads aren't tired" } },
    { "from": "tired", "to": "it", "label": "ATTN 0.62", "props": { "score": 0.62 } },
    { "from": "tired", "to": "animal", "label": "ATTN 0.31", "props": { "score": 0.31 } },
    { "from": "cross", "to": "street", "label": "ATTN 0.74", "props": { "score": 0.74, "head": "verb-object" } }
  ]
}
```

Because every word can attend to every other word in a single step, the "fading memory" problem of RNNs simply disappears, and the whole thing runs in parallel on a **GPU** (Graphics Processing Unit — specialized hardware built for thousands of simultaneous matrix calculations).

## Multi-head attention: several questions at once

One set of Query/Key/Value gives the model one way to relate words. But relationships are multidimensional: "it" needs to know its referent, whether it's the subject, and its part of speech. So Transformers run **several attention mechanisms side by side** — multiple **attention heads** — each with its own Query/Key/Value weights.

Different heads learn different kinds of relationships: one tracks subject-verb agreement, another tracks pronoun referents, and another tracks position and rhythm. The results of all heads are **concatenated** (joined end-to-end) and mixed back together. It's the same attention mechanism, just run several times in parallel and combined — more perspectives, richer understanding.

## Position: the missing ingredient

Attention as described is *order-blind*: "the cat chased the dog" and "the dog chased the cat" contain the same words, and attention would treat them identically. That's fine for knowing *what's present* but useless for knowing *who did what to whom*.

The fix is **positional encoding**: before the network sees each word, it adds a vector that encodes where the word sits in the sequence. The model can then use both the word's meaning and its position. This is the ingredient that turns a bag of words into a sequence understanding machine.

## The block: how it all stacks

A Transformer is built by stacking **blocks**. Each block is:

```mermaid
graph LR
    I[/"Input"/] --> SA("Multi-Head<br/>Self-Attention")
    I -.->|"+ residual"| A1(("+"))
    SA --> A1
    A1 --> FFN("Feed-Forward<br/>Network")
    A1 -.->|"+ residual"| A2(("+"))
    FFN --> A2
    A2 --> O[/"Next block"/]
```

Stack a dozen or a hundred of these and you have the "deep" in deep learning — each layer builds on the abstractions of the one before, from nearby word relationships in the early layers to abstract concepts in the deepest ones.

## Encoders, decoders, and the two families

The original Transformer had two halves, and they became two model families with distinct trade-offs:

- **Encoder** — reads the *whole* input at once (**bidirectional attention**, meaning each token can look both left and right). Output: a rich numeric representation of the text. → **BERT** (*Bidirectional Encoder Representations from Transformers*) and embedding models (best for classification, search, and similarity; cannot generate open-ended prose natively).
- **Decoder** — generates text one token at a time, using **causal attention** (each token can only look backward at what was written so far, never ahead). → **GPT**, Claude, LLaMA (best for chat, code, and reasoning; must process prompts left-to-right).

When you talk to ChatGPT or Claude, you're using a decoder-only model: it writes one token, adds it to what it has, and writes the next. Because each step commits left-to-right, prompt ordering and sampling temperature directly shape the whole continuation.

## Modern LLM Transformers (2017 → today)

The high-level block diagram above still holds, yet almost every modern LLM (Llama, Qwen, Claude, GPT) swaps four parts of the 2017 design for better stability and lower memory use at 100K+ token contexts. In the table below, **FFN** is the *Feed-Forward Network* inside each block, **perplexity** measures how surprised a model is by the next token (lower is better), **FLOP** is one floating-point math operation, and **KV cache VRAM** is the GPU memory holding stored Keys and Values across tokens:

| 2017 Transformer | Modern LLM Choice | Why it replaced the original |
|---|---|---|
| Sinusoidal absolute positional encoding | **RoPE (Rotary Position Embeddings)** | Encodes *relative* token distance directly inside $Q$ and $K$ dot products; extrapolates smoothly to long windows |
| Post-LayerNorm (normalize *after* `+` residual) | **Pre-RMSNorm (Root Mean Square Normalization)** | Normalizes *before* attention/FFN to prevent early gradient spikes in 80-layer stacks; cheaper than standard LayerNorm |
| ReLU 2-layer FFN | **SwiGLU gated FFN** | Uses a smooth gating curve (Swish-Gated Linear Unit) for noticeably better perplexity per FLOP |
| Standard Multi-Head Attention (MHA) | **Grouped-Query Attention (GQA)** | Lets 4–8 query heads share 1 Key/Value head, cutting [KV cache VRAM](../tutorials/llm-inference-internals.md) by `4×–8×` |

```python
# Minimal causal self-attention in PyTorch (1 head) — what actually runs inside a decoder layer
import math, torch, torch.nn.functional as F

def causal_self_attention(x, Wq, Wk, Wv):
    # x: (batch, seq_len, d_model)
    Q, K, V = x @ Wq, x @ Wk, x @ Wv
    d_k = Q.shape[-1]
    scores = (Q @ K.transpose(-2, -1)) / math.sqrt(d_k)
    seq = x.shape[1]
    mask = torch.triu(torch.ones(seq, seq, device=x.device, dtype=torch.bool), diagonal=1)
    scores = scores.masked_fill(mask, float("-inf"))  # prevent peeking at future tokens
    return F.softmax(scores, dim=-1) @ V
```

## Common pitfalls

| Symptom / confusion | Likely cause | Fix |
|---|---|---|
| "Attention is magic" | Not breaking it into Q/K/V mechanics | Trace one word's attention as in this tutorial |
| Mixing up encoder vs. decoder | Not connecting architecture to use case | Encoders = understanding; decoders = generation |
| Why does it generate left-to-right? | Decoder attention is causal (one-directional) | Remember it can only see what it already wrote |
| Why so many "heads"? | One perspective isn't enough | Each head learns a different relationship type |
| Why residual connections? | Deep stacks are hard to train | Residues let gradients flow through the whole stack |

## Worked example

````worked
title: Choosing between an Encoder and a Causal Decoder

### Problem
A product team needs to power two features: (A) classify 5,000 incoming tickets into `billing / shipping / other`, and (B) draft a reply token-by-token from the ticket text. Should both use a causal decoder?

### Given
Task A reads an entire completed ticket to output 1 label; Task B generates new customer-facing sentences left-to-right.

### Find
Optimal attention pattern (bidirectional vs. causal) for each task.

### Step: Inspect Task A (classification / retrieval embeddings)
Reading `"I was charged twice; please refund"` works best when token 1 (`"charged"`) can also attend forward to token 6 (`"refund"`). A **bidirectional encoder** lets every token see the entire sequence.

### Step: Inspect Task B (drafting replies)
Writing a new reply sequentially requires preventing token 5 from peeking at future token 6 during training—this is **causal self-attention**, where an upper-triangular $-\infty$ mask enforces left-to-right generation.

### Answer
Use a **bidirectional encoder** (e.g., BERT / dense embedder) for Task A, and a **causal decoder** (e.g., GPT / Claude / Llama) for Task B.

### Takeaway
Encoders excel at reading and embedding completed inputs; causal decoders own open-ended generation (and keep past KV cache vectors reusable across steps).
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why did self-attention solve the long-range forgetting bottleneck of RNNs?",
      "options": ["Every token reads every other token in $O(1)$ hops instead of passing information sequentially step by step", "Transformers remove weights from the model", "RNNs cannot use softmax", "Attention drops all positional information"],
      "answer": 0,
      "why": "In an RNN, token 500 only hears from token 5 through 495 sequential updates. Self-attention connects any two positions directly in one matrix multiply."
    },
    {
      "q": "What happens to attention scores if you remove positional encodings from a Transformer?",
      "options": ["Training becomes faster", "\"the dog bit the man\" and \"the man bit the dog\" produce identical contextual vectors (order-blind)", "Only the last token receives gradients", "Causal masking stops working"],
      "answer": 1,
      "why": "Pure Q/K/V dot products are permutation-equivariant — without positional encodings added to embeddings, word order vanishes."
    },
    {
      "q": "Which architecture should you choose to classify existing support tickets into categories vs. draft free-form replies one token at a time?",
      "options": ["Decoder for classification, Encoder for replies", "Bidirectional Encoder (e.g. BERT) for classification, Causal Decoder (e.g. GPT) for replies", "Both require cross-attention decoders", "Neither uses self-attention"],
      "answer": 1,
      "why": "Classification benefits from bidirectional context across the entire ticket (Encoder), while generating new text token by token requires causal left-to-right masking (Decoder)."
    },
    {
      "q": "What role do the `+` residual connections play around self-attention and feed-forward sublayers?",
      "options": ["They shrink hidden vector dimensions", "They provide a direct gradient highway so deep stacks train without gradients vanishing", "They convert tokens into probabilities", "They replace multi-head attention"],
      "answer": 1,
      "why": "Adding the layer input directly to its output lets gradients flow cleanly back through dozens or hundreds of stacked blocks."
    }
  ]
}
```

## Glossary (for quick reference)

- **Self-attention** — every word attending to every other word in the same sequence.
- **Query / Key / Value** — the three vectors per word: what to find, what it offers, what it carries.
- **Softmax** — the step that turns raw relevance scores into a normalized weighting.
- **Multi-head attention** — several attention mechanisms run in parallel and combined.
- **Positional encoding** — position info added to each word so the model knows word order.
- **Residual connection** — adding a layer's input to its output to help training.
- **Encoder** — bidirectional reader; good for understanding. **Decoder** — left-to-right generator; good for writing.
- **Causal attention** — a decoder's attention that only sees past tokens.

## Wrapping up

The Transformer replaced slow sequential memory with direct, parallel attention — every word can reach every other word in one step, from any distance. Attention works by matching queries against keys and blending values; multi-head attention does this from several perspectives at once; and stacking attention + feed-forward blocks with residual connections is the entire architecture. This is the foundation the "How LLMs Actually Work" tutorial builds on next. A good next step: read the original "Attention Is All You Need" paper's diagrams (the figures are friendlier than the math), and try to identify each piece — Q/K/V, multi-head, residuals — in a picture of a Transformer block.
