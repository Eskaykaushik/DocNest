# Under the Hood of LLM Inference: Tokenization, Context Windows, Sampling & KV Cache

Four everyday mysteries hit almost every team building with LLMs: why `"9.11"` vs `"9.9"` trips up arithmetic, why a "200K context window" model starts missing instructions at 80K tokens, why `temperature=0.8` + `top_p=0.9` can still loop weirdly, and why an 8B model explodes VRAM at 64K. All four live inside the **inference pipeline** between your string and GPU memory.

```callout
**In one sentence:** text is sliced into BPE token IDs inside a finite **context window** (input + reasoning + output), processed in two phases (compute-bound prefill, then KV-cache-bound autoregressive decode), and decoded token-by-token through `temperature` and `top-p`.
```

## Tokenization: what the model actually sees

A Transformer never reads characters or words. Before anything touches an embedding table, a **tokenizer** maps UTF-8 bytes into integer IDs from a fixed vocabulary (typically `50,000`–`128,000` tokens in modern models).

### How Byte-Pair Encoding (BPE) builds the vocabulary

Modern tokenizers (GPT's `cl100k_base` / `o200k_base`, Llama 3, Claude) use variants of **Byte-Pair Encoding (BPE)** over raw UTF-8 bytes:

1. Start with the `256` single-byte base tokens so **any** text or emoji can be encoded without `<UNK>` failures.
2. Scan a massive training corpus and repeatedly merge the most frequent adjacent pair of tokens into a new vocabulary entry.
3. Repeat until reaching the target vocabulary size (e.g., `128,000` merges).

Because merges follow training-corpus frequency, token lengths are deeply asymmetric:

- **Leading spaces attach to words.** `"Paris"` and `" Paris"` are different token IDs; adding a stray trailing space at the end of a prompt changes tokenization at the boundary!
- **Code & JSON expand.** Indentation, punctuation, and camelCase split aggressively unless your tokenizer includes common whitespace runs.
- **Non-English text costs more tokens.** English averages ~4 characters (~0.75 words) per token, while many non-Latin scripts fall back to 1–3 bytes per token and cost `2×–4×` more budget and latency.
- **Numbers split arbitrarily.** `"2026"` might be 1 token, while `"1948372"` splits into `["194", "837", "2"]` — hiding decimal alignment from single-step arithmetic.

```callout pitfall
**Trailing-space bug:** Never end a completion prompt with `"Answer: "` when you expect a clean continuation token. The tokenizer puts the trailing space into the prompt, forcing the model to start predicting tokens *without* leading spaces (often awkward fragments). Always end with `"Answer:"` and let the model emit `" Yes"`.
```

### Counting tokens accurately in code

Never estimate production limits with `len(text) / 4`. Measure exact tokens before hitting the API or truncating history:

```python tabs
import tiktoken

enc = tiktoken.get_encoding("o200k_base")

samples = [
    "Paris",
    " Paris",
    "DocNest",
    "9.11 vs 9.9",
    "नमस्ते दुनिया",
]

for text in samples:
    ids = enc.encode(text)
    pieces = [enc.decode([i]) for i in ids]
    print(f"{text!r:18} -> {len(ids):2d} tokens | {pieces}")
```

```javascript tabs
import { encoding_for_model } from "tiktoken";

const enc = encoding_for_model("gpt-4o");

for (const text of ["Paris", " Paris", "DocNest", "9.11 vs 9.9"]) {
  const ids = enc.encode(text);
  console.log(text, "->", ids.length, "tokens");
}
enc.free();
```

````worked
title: Why character counting ("how many r's in strawberry?") breaks

### Problem
A frontier text model asked `"Count the r's in strawberry"` without tools often answers `2` instead of `3`. Why does a model that can write Rust kernels miss third-grade counting?

### Given
Tokenization of `"strawberry"` under typical English BPE produces two subword integers: `["str", "awberry"]` (or `["st", "raw", "berry"]`), not `['s','t','r','a','w','b','e','r','r','y']`.

### Find
Why the embedding table hides character counts from self-attention.

### Step: Character boundaries disappear at step 0
Once `"strawberry"` becomes two integer IDs `[496, 6759]`, the network receives two learned dense vectors. Neither vector stores an explicit list of letters; each stores semantic and statistical associations of that chunk.

### Step: Guessing from pattern frequency instead of scanning
The model must reconstruct character spelling inside hidden states from memory while predicting the next token immediately. Unless it spells the word out first (one letter per token), attention has no per-character keys to count.

### Answer
BPE trades character-level visibility for `~4×` shorter sequences. Asking the model to list letters separated by spaces first restores per-character tokens and fixes counting.

### Takeaway
Any task depending on exact spelling, substring indexing, or digit-by-digit arithmetic is fighting subword tokenization — delegate it to a Python tool or split tokens deliberately.
````

---

## Context windows: total budget, physics, and effective length

A model's **context window** (e.g., `128,000` or `200,000` tokens) is the hard ceiling on **everything inside one inference pass**:

$$\text{System} + \text{Tools} + \text{Few-Shot} + \text{RAG / History} + \text{Reasoning Tokens} + \text{Visible Output} \le \text{Context Window}$$

Beginners often verify that their *prompt* is `120K` tokens against a `128K` model, send the request, and get surprised when a `10K` reasoning/output reply truncates (`finish_reason: "length"` or `status: "incomplete"`). Always reserve explicit output + reasoning headroom up front.

### Why context limits exist technically

1. **Positional range (RoPE extrapolation):** Models train on sequence lengths up to a calibrated RoPE rotation scale; pushing past that boundary causes attention scores between distant positions to degrade unless extended via YaRN / long-context post-training.
2. **Quadratic prefill work ($O(n^2)$):** Every prompt token compares against all earlier tokens during prefill—doubling context from `32K` to `64K` quadruples attention pair computations and drives TTFT sharply up.
3. **Linear KV cache VRAM ($O(n \times B)$):** As seen below, every extra token in the window permanently claims GPU memory per active user until generation finishes.

### Advertised window vs. effective window

A `200K` context badge means the API *accepts* `200K` tokens without throwing a `400` error—not that accuracy stays flat all the way to token `199,999`. Because attention distributes across so many competing keys:

- **Lost in the Middle:** Models follow a U-shaped recall curve—sharp on the very beginning (`system` rules) and the very end (latest user turn), weak on constraints buried in the messy middle.
- **Long-context stuffing vs. RAG:** Stuffing `80K` of stable policy docs with [Prompt Caching](../tutorials/prompt-caching-economics.md) works nicely when every rule matters; for dynamic multi-thousand-document corpora, targeted [RAG](../tutorials/rag.md) beats drowning the attention budget in distractors.

```mermaid
graph LR
    S[/System + Tools<br/>Always First/] --> H[/Retrieved Docs /<br/>Chat History/]
    H --> U[/Latest User Query<br/>Always Last/]
    U --> R(Reserve Budget:<br/>Reasoning + Output Tokens)
```

---

## Prefill vs. decode: the two phases of inference

Sending a prompt and streaming a reply look identical from the outside, yet on the GPU they have opposite bottlenecks.

```mermaid
graph LR
    P[/Prompt tokens<br/>e.g. 8,000/] --> PF(Prefill Phase<br/>parallel matrix multiplies<br/>COMPUTE-BOUND)
    PF -->|writes K and V tensors| KV[(KV Cache<br/>VRAM)]
    KV -->|reads all past K, V| DC(Decode Phase<br/>1 token per step<br/>MEMORY-BANDWIDTH-BOUND)
    DC -->|append new k_t, v_t| KV
    DC --> O[/Generated tokens<br/>TTFT then TPOT/]
```

1. **Prefill (sets Time-to-First-Token, TTFT):** All input tokens run through the Transformer *in parallel* in one giant pass. Because GPUs love big dense matrix multiplies, prefill saturates compute (`FLOP/s` bound) and populates the initial **KV cache** for every layer.
2. **Decode (sets Time-per-Output-Token, TPOT):** Generating token $t$ can only run *after* token $t-1$ is sampled. Each step processes just **1 query vector** against the entire stored history—moving gigabytes of model weights and KV vectors from GPU HBM into SRAM just to compute a tiny vector-matrix step. Decode is strictly **memory-bandwidth bound**.

---

## KV cache: what it stores and why VRAM blows up

Inside self-attention, every layer projects hidden states into **Query ($Q$)**, **Key ($K$)**, and **Value ($V$)**. When generating token $t+1$ cleanly in a causal decoder:

- Earlier tokens `1..t` **never change** their Keys and Values, because causal masking prevents them from attending to token $t+1$.
- Only the **new** token needs $q_{t+1}, k_{t+1}, v_{t+1}$ computed.
- Instead of recomputing $K_{1..t}$ and $V_{1..t}$ from scratch on every single output token (turning $O(n^2)$ work into catastrophic $O(n^3)$ generation), the serving engine **caches $K$ and $V$ in GPU memory**.

Notice why $Q$ is **not** cached: $q_{t+1}$ is only used once right now to score against $K_{1..t+1}$ and then discarded!

### Exact KV cache memory formula

With **Grouped-Query Attention (GQA)** (used in Llama 3, Qwen, Mistral — where multiple query heads share fewer $n_{kv}$ key/value heads), total KV cache bytes are:

$$\text{KV Bytes} = 2 \times L \times n_{kv} \times d_h \times S \times B \times b$$

where:
- **$2$**: one tensor for Keys + one for Values
- **$L$**: number of Transformer layers (blocks)
- **$n_{kv}$**: KV heads per layer
- **$d_h$**: dimension per head (commonly `128`)
- **$S$**: sequence length (prompt + generated tokens so far)
- **$B$**: concurrent batch size
- **$b$**: bytes per element (`2` for FP16/BF16, `1` for FP8, `0.5` for INT4)

```playground
{"type": "kv-cache"}
```

````worked
title: Calculating KV cache memory for a 32K batch

### Problem
An inference server runs a 70B GQA model ($L = 80$, $n_{kv} = 8$, $d_h = 128$) in BF16 ($b = 2$ bytes) at context length $S = 32,768$ for $B = 16$ concurrent users. How much VRAM does the **KV cache alone** consume?

### Given
$L = 80$, $n_{kv} = 8$, $d_h = 128$, $S = 32,768$, $B = 16$, $b = 2$.

### Find
Bytes per token, GB per user, and total batch KV VRAM.

### Step: Bytes per single token across all 80 layers
$$2 \times 80 \times 8 \times 128 \times 2\text{ B} = 327,680\text{ B} \approx 320\text{ KiB/token}.$$

### Step: Multiply by sequence length per user
$$327,680 \times 32,768 = 10.74 \times 10^9\text{ B} = 10.0\text{ GiB per user}.$$

### Step: Scale to 16 concurrent requests
$$10.0\text{ GiB} \times 16 = 160\text{ GiB of KV cache}.$$

### Answer
**160 GiB** — more than a 4-bit quantized 70B model's weights (~40 GiB) by `4×`!

### Takeaway
Long-context concurrency is bottlenecked by KV cache size, not parameter count. That is why engines use **PagedAttention** (virtual memory paging with zero fragmentation), **GQA**, and **FP8 KV quantization**.
````

Notice also how this directly connects to [Prompt Caching and Token Economics](../tutorials/prompt-caching-economics.md): **provider prompt caching literally saves prefill compute by reusing the stored KV cache blocks of your exact unchanged prefix across requests.**

---

## Sampling: Temperature, Top-p, Top-k & Min-p

Once the final layer outputs raw unnormalized **logits** $z \in \mathbb{R}^{|V|}$ over the vocabulary, the decoder transforms those scores into one concrete token choice.

### The exact order of operations matters

A standard sampler transforms logits cleanly before drawing a random choice:

1. **Repetition / presence penalty** (optional): nudges down logits of tokens that already appeared.
2. **Temperature scaling** ($z_i' = z_i / T$):
   - $T \to 0$ (greedy): picks $\arg\max z_i$. No randomness.
   - $0 < T < 1$: widens the gap between top candidates — higher confidence, lower creativity.
   - $T > 1$: flattens differences — boosts creative surprises *and* rare nonsense tokens.
3. **Top-k filtering** (optional): keeps only the $k$ highest-scoring tokens (say $k = 50$) and sets all others to $-\infty$.
4. **Softmax**: converts filtered logits into valid probabilities $p_i = \frac{e^{z_i'}}{\sum_j e^{z_j'}}$.
5. **Top-p (nucleus) filtering**: sorts probabilities descending and keeps the smallest prefix whose cumulative probability reaches $p$ (e.g., `0.90`). Dynamic: when the model is confident (`" Paris"` = `0.95`), nucleus shrinks to 1 token; when uncertain, it widens to dozens!
6. **Min-p filtering** (modern alternative): keeps tokens with probability $\ge p_{\text{min}} \cdot p_{\text{max}}$, scaling naturally with peak confidence without needing to sum tail noise.

```playground
{"type": "sampling"}
```

```callout tip
**Production rule:** Adjust **either** `temperature` OR `top_p` — almost never both aggressively at once. For extraction, routing, code diffs, and evals use `temperature=0` (or `0.1`). Even at `temperature=0`, floating-point batch scheduling and MoE routing on cloud APIs can leave minor non-determinism across runs, so pass `seed` when debugging if supported, and validate outputs in code.
```

### Minimal NumPy sampler (temperature + top-k + top-p)

```python
import numpy as np

def sample_token(logits: np.ndarray, temperature: float = 0.7, top_k: int = 0, top_p: float = 0.9) -> int:
    if temperature <= 0.0:
        return int(np.argmax(logits))

    scaled = logits / temperature
    if top_k > 0 and top_k < scaled.size:
        cutoff = np.partition(scaled, -top_k)[-top_k]
        scaled = np.where(scaled >= cutoff, scaled, -np.inf)

    shifted = scaled - np.max(scaled)
    probs = np.exp(shifted)
    probs /= np.sum(probs)

    if 0.0 < top_p < 1.0:
        order = np.argsort(-probs)
        sorted_probs = probs[order]
        cum = np.cumsum(sorted_probs)
        keep = cum - sorted_probs < top_p
        keep[0] = True
        mask = np.zeros_like(probs, dtype=bool)
        mask[order[keep]] = True
        probs = np.where(mask, probs, 0.0)
        probs /= np.sum(probs)

    return int(np.random.choice(len(probs), p=probs))
```

````challenge
title: Diagnose broken temperature + top-p sampling
kind: Predict the outcome

### Prompt
A developer wants *slightly deterministic* creative copy, so they set `temperature = 1.6` (hoping for flair) alongside `top_p = 0.2` (hoping `top_p` will force safety). Compare what happens when the model's top token originally had logit `5.0` and four mediocre tokens each have logit `4.2`.

### Hint
Trace the order: `temperature` flattens the logits **before** `softmax` computes the cumulative distribution that `top_p = 0.2` slices!

### Solution
Dividing by `T = 1.6` shrinks the logit gap from `0.8` to `0.5`, spreading probability mass broadly across all five tokens. If the top token drops to `~0.29`, `top_p = 0.2` still **always keeps at least rank-1** (`keep[0] = True`), collapsing `top_p = 0.2` into effectively **greedy decoding (`T = 0`)**! If the top token had `0.18`, only 2 tokens survive, chosen almost uniformly among whatever crept upward from the flattened distribution. High `T` + tiny `top_p` fight each other unpredictably — instead keep `top_p = 1.0` and dial `temperature` smoothly to `0.5–0.8`.
````

## Common pitfalls

| Symptom | Root cause | Fix |
|---|---|---|
| Prompt truncation hits `400` despite `word_count < limit` | Word count != token count (code/JSON/non-English inflates `2×–4×`) | Count exact tokens with `tiktoken` or provider token-count API |
| Weird fragments right after completion boundary | Trailing space inside prompt (`"Summary: "`) | Trim trailing whitespace (`"Summary:"`) so model emits leading-space token |
| First token takes 4s while later tokens stream fast | Prompt is large (compute-bound prefill phase) | Shorten prompt, move shared prefix first for KV cache hit |
| Self-hosted GPU runs OOM at 16 concurrent users | KV cache grows as `S × B` | Enable FP8 KV cache, cap `max_model_len`, use PagedAttention/vLLM |
| `temperature=0` results still wobble slightly | Hardware FP accumulation + sparse MoE dynamic batching | Keep strict schema parsing & tolerance in eval assertions |
| Sampling parameter ignored/400 error on API | Reasoning models often disable `temperature` / `top_p` | Check model docs; control `reasoning.effort` instead |

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does an API reject a 900-word dense JSON blob even when you estimated ~$900 \\times 1.3 \\approx 1,170$ tokens against a small context cap?",
      "options": ["JSON disables prompt caching", "Punctuation, braces, quotes, and keys split into far more subword tokens than plain English prose", "BPE removes all numbers", "Tokens are measured per line break only"],
      "answer": 1,
      "why": "Dense syntax symbols, UUIDs, and minified JSON keys fragment into many short tokens, inflating token count well past natural-language averages."
    },
    {
      "q": "In Transformer inference, which tensor(s) are stored inside the **KV cache**, and why is $Q$ excluded?",
      "options": ["$Q$ and $K$ are cached; $V$ is recomputed", "Past Keys and Values are cached because causal masking keeps earlier $K,V$ unchanged; $Q_t$ is computed only for the newly generated token", "Only final softmax probabilities are cached", "All layers share one global Key vector"],
      "answer": 1,
      "why": "Because earlier tokens cannot attend forward to future tokens, their $K$ and $V$ vectors stay constant across decoding steps, while only the new token issues a fresh Query."
    },
    {
      "q": "Which inference phase dominates **Time-to-First-Token (TTFT)** vs. **Time-per-Output-Token (TPOT)**?",
      "options": ["Prefill is compute-bound (dominates TTFT); decode is memory-bandwidth-bound (dominates TPOT)", "Both phases are single-token sequential loops", "Decode is compute-bound because weights double per step", "Tokenization takes 90% of GPU time"],
      "answer": 0,
      "why": "Prefill processes all prompt tokens simultaneously via dense matmuls (compute-bound), whereas decode steps sequentially one token at a time reading weights + KV cache from HBM (bandwidth-bound)."
    },
    {
      "q": "Halving KV cache precision from FP16 (`2` bytes) to FP8 (`1` byte) on an inference server directly achieves what?",
      "options": ["Doubles token generation vocabulary", "Cuts KV cache VRAM footprint in half, allowing roughly 2× longer contexts or higher concurrent batch size", "Removes the need for tokenization", "Forces `temperature=0`"],
      "answer": 1,
      "why": "Since KV bytes scale linearly with bytes per element $b$, moving from `2B` to `1B` halves KV memory pressure immediately."
    },
    {
      "q": "How does `top_p = 0.9` behave differently from `top_k = 10` when the model is 98% confident about the next token?",
      "options": ["`top_p` keeps only the `98%` token (1 token), whereas `top_k = 10` still leaves 9 noisy low-probability tail tokens eligible", "`top_k` becomes greedy while `top_p` samples uniformly", "They are mathematically identical", "`top_p` raises temperature to `1.9`"],
      "answer": 0,
      "why": "Nucleus (`top_p`) adapts dynamically to model entropy—narrowing to 1 token when peaked and widening only when the distribution is genuinely flat."
    },
    {
      "q": "A prompt contains `122,000` tokens on a model with a `128,000` context window, and `max_output_tokens = 12,000`. Why can the call fail or truncate early?",
      "options": ["System prompts don't count toward context limits", "The context window bounds Input + Reasoning + Output combined, leaving only `6,000` tokens of output space instead of `12,000`", "BPE automatically doubles context limits on output", "Output tokens come from a separate context window"],
      "answer": 1,
      "why": "Input prompt, hidden reasoning tokens, and generated output share the exact same sequence budget (`input + reasoning + output <= window`)."
    }
  ]
}
```

## Wrapping up

Inference isn't magic: **tokenization** determines what integer blocks enter the network and how much budget they burn; **prefill** turns your prompt into a **KV cache** at compute speed; and **decode** walks token by token under memory-bandwidth limits while **sampling** narrows logits into a concrete word.

Next: see how providers expose that exact cache over the wire in [Prompt Caching and Token Economics](../tutorials/prompt-caching-economics.md), or how to compress weights and KV footprints in [Adapting & Compressing Models](../tutorials/adapting-and-compressing-models.md).
