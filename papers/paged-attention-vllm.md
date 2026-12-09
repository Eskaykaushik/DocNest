# vLLM & PagedAttention: Efficient Memory Management for LLM Serving

```callout
**In one sentence:** pre-allocating contiguous GPU memory for each request's maximum KV cache wastes `60%–80%` of VRAM to fragmentation—PagedAttention applies OS-style **virtual memory paging** to KV blocks, cutting waste below **`4%`** and lifting serving throughput **`2×–4×`**.
```

This paper (Kwon et al., SOSP 2023) created **vLLM**, turning KV cache bottlenecks ([LLM Inference Internals](../tutorials/llm-inference-internals.md)) from a static VRAM ceiling into high-throughput production serving.

## Before you read

- **KV cache growth**: every active request caches Keys and Values per token per layer ([LLM Inference Internals](../tutorials/llm-inference-internals.md)).
- **Why decode throughput tracks batch size**: decoding `1` token is memory-bandwidth-bound, so loading model weights from HBM once to serve `32` concurrent users in parallel costs nearly the same latency as serving `1`—*if* their KV caches fit in VRAM!

## The problem: contiguous pre-allocation wastes 60%–80% of VRAM

Before vLLM, inference frameworks allocated one **contiguous chunk** of VRAM sized to `max_seq_len` (say `2,048` or `8,192` tokens) per incoming request—even if the user only sent `120` tokens and generated `60`! Three forms of waste crushed concurrency:

1. **Internal fragmentation**: Reserved space for `max_seq_len` stays unused because the request finishes early.
2. **External fragmentation**: Varying pre-allocated chunk sizes leave unusable gaps across VRAM.
3. **Zero sharing**: Parallel samples (`n=5` completions or beam search) or shared system prefixes couldn't share KV blocks across requests because buffers were rigid contiguous arrays.

Measured across real workloads, **only `20%–38%` of allocated KV memory stored actual tokens!**

## Key idea: OS virtual memory paging for KV blocks

PagedAttention borrows the exact trick operating systems invented for RAM: decouple **logical token sequence** from **physical GPU memory blocks**.

```mermaid
graph LR
    L[Logical Sequence<br/>Block 0: prompt tokens<br/>Block 1: reply tokens] --> PT(Block Table<br/>Logical -> Physical map)
    PT -->|non-contiguous lookup| P1[(Physical KV Block 7)]
    PT -->|non-contiguous lookup| P2[(Physical KV Block 2)]
    SH[Shared System Prompt<br/>RefCount = 2] -.->|Copy-on-Write| P1
```

Three huge wins emerge immediately:

1. **Allocate physical blocks (e.g. `16` tokens/block) purely on demand.** At step `1`, a sequence claims only the blocks its prompt occupies—leaving waste capped below 1 partial block (`<4%`)!
2. **No external fragmentation.** Every physical block is identical fixed size and can sit anywhere in VRAM via the per-request **Block Table**.
3. **Copy-on-Write (CoW) sharing.** When `5` parallel samples share a `2,000`-token prompt (or self-consistency sampling runs `k=8` branches), all requests point to the **same physical KV blocks** (`refcount = 5`) and copy only the diverging final block when writing new output tokens!

````worked
title: Seeing how PagedAttention rescues wasted VRAM on 4K bursts

### Problem
A server reserves `16 GB` solely for KV cache on a model where each token's KV footprint is `0.5 MB` (`16`-token block = `8 MB`). Each request uses `max_seq_len = 4,096`, yet actual lengths average `512` tokens (`256` MB). Compare **contiguous pre-allocation** vs. **PagedAttention** concurrency.

### Given
KV pool = `16,384 MB`; contiguous reservation = `4,096 × 0.5 MB = 2,048 MB/request`; actual average = `512 × 0.5 MB = 256 MB/request` (plus up to `<8 MB` partial block).

### Find
Max concurrent batch size before preemption under contiguous vs. paged KV.

### Step: Naive contiguous allocation
`16,384 MB / 2,048 MB = 8` concurrent requests max — even though `14 GB` (`87.5%`) sits empty!

### Step: PagedAttention dynamic block allocation
Each request allocates only ~`32` blocks (`256 MB`) as needed:
`16,384 MB / ~260 MB ≈ 63` concurrent requests!

### Answer
Batch concurrency rises from **`8` → `63` simultaneous requests (`~7.9×` higher)** on identical GPU hardware.

### Takeaway
Because decode throughput scales almost linearly with batch size until compute-saturated, eliminating KV fragmentation directly multiplies GPU tok/s!
````

## Code: conceptual block-table mapping inside PagedAttention

```python
class KVPagedAllocator:
    def __init__(self, num_physical_blocks: int, block_size: int = 16):
        self.block_size = block_size
        self.free_blocks = list(range(num_physical_blocks))
        self.block_tables: dict[str, list[int]] = {}  # seq_id -> physical block IDs

    def append_token(self, seq_id: str, total_tokens: int) -> int:
        table = self.block_tables.setdefault(seq_id, [])
        needed_blocks = (total_tokens + self.block_size - 1) // self.block_size
        while len(table) < needed_blocks:
            if not self.free_blocks:
                raise MemoryError("Preempt or swap sequence — KV pool full")
            table.append(self.free_blocks.pop())
        return table[-1]  # physical block storing the new token
```

## Results

- **Near-zero KV waste**: Cuts KV cache waste from **`60%–80%` down to `<4%`**.
- **Serving throughput**: Delivers **`2×–4×` higher throughput** than FasterTransformer and Orca at the same latency SLOs (and up to **`24×`** over baseline unoptimized Hugging Face generation), powering modern continuous batching & Automatic Prefix Caching (`--enable-prefix-caching`).

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why did pre-vLLM LLM serving engines waste `60%–80%` of GPU KV cache memory?",
      "options": ["FP16 weights duplicated per batch", "Reserving rigid contiguous memory buffers sized for `max_seq_len` left most space unused when requests finished earlier", "Tokenizers ran on GPU", "GQA had too many heads"],
      "answer": 1,
      "why": "Output length is unknown at request arrival, so contiguous allocators had to over-reserve up to `max_seq_len` for every active user."
    },
    {
      "q": "How does PagedAttention let parallel sampling (`n=4` outputs for one prompt) cut KV memory dramatically?",
      "options": ["It shares the same physical prompt KV blocks via reference counting + Copy-on-Write instead of duplicating prompt KV 4 times", "It disables attention on the prompt", "It compresses output logits to INT1", "It runs sequentially"],
      "answer": 0,
      "why": "Multiple sequences point to the exact same physical prefix blocks in the Block Table until their generated tokens diverge."
    },
    {
      "q": "What happens during PagedAttention when a sequence runs out of physical blocks because concurrent requests spike?",
      "options": ["Weights corrupt permanently", "The scheduler preempts a low-priority sequence via swapping to CPU RAM or recomputation, freeing blocks for active sequences", "Temperature switches to 0", "Attention switches to RNN mode"],
      "answer": 1,
      "why": "Virtual block tables enable clean preemption/recomputation when demand briefly exceeds physical KV blocks."
    }
  ]
}
```

## Read further

- Our tutorial: [Under the Hood of LLM Inference: Tokenization, Context Windows, Sampling & KV Cache](../tutorials/llm-inference-internals.md)
- Our tutorial: [Prompt Caching and Token Economics](../tutorials/prompt-caching-economics.md)
- Paper: [arXiv:2309.06180](https://arxiv.org/abs/2309.06180)
- Code: [vllm-project/vllm](https://github.com/vllm-project/vllm)

## Cite this

```text
@inproceedings{kwon2023vllm,
  title     = {Efficient Memory Management for Large Language Model Serving with PagedAttention},
  author    = {Kwon, Woosuk and Li, Zhuohan and Zhuang, Siyuan and Sheng, Ying and Zheng, Lianmin and Yu, Cody Hao and Gonzalez, Joseph E. and Zhang, Hao and Stoica, Ion},
  booktitle = {Proceedings of the 29th Symposium on Operating Systems Principles (SOSP)},
  year      = {2023}
}
```
