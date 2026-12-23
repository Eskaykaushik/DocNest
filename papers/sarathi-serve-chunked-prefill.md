# Sarathi-Serve: Chunked Prefill & Stall-Free Batching

```callout
**In one sentence:** instead of dedicating entire GPU pools to prefill and decode separately, **Sarathi-Serve** slices long prompt prefills into small fixed-size chunks and packs them alongside active decode tokens into uniform **hybrid batches**—eliminating decode stalls and lifting throughput up to **`2.6×–6.9×`** without cross-node KV transfers.
```

Published at OSDI 2024 alongside [DistServe](../papers/distserve-prefill-decode.md), **Sarathi-Serve** (Agrawal et al., Georgia Tech & Microsoft Research) introduced the **chunked-prefill + stall-free scheduling** design now used by default in vLLM and modern single-pool inference engines.

## Before you read

- **The colocated dilemma**: On a shared GPU pool, **prefill** saturates tensor cores (compute-bound) while **decode** leaves tensor cores nearly idle waiting on HBM memory reads (bandwidth-bound) — see [LLM Inference Internals](../tutorials/llm-inference-internals.md).
- **Why decode pauses hurt**: If a 4,000-token prompt prefill preempts ongoing decode steps, streaming users feel jagged **Time-Between-Tokens (TBT / TPOT)** pauses.

## The problem: scheduling bubbles and prefill-induced stalls

Before Sarathi-Serve, colocated engines faced a lose–lose choice:

1. **Prefill-prioritizing schedulers (e.g., early vLLM):** Pause active decodes to run a full incoming prompt prefill at once → huge **TBT/TPOT spikes** (`200ms–1s` generation freezes) whenever long prompts arrive.
2. **Decode-prioritizing schedulers (e.g., Orca-style caps):** Delay new prefills until decode slots open or limit batch sizes → severe **TTFT degradation** and underutilized GPU compute.
3. **Pipeline bubbles (multi-GPU PP):** Mixing huge 4,000-token prefill batches with tiny 32-token decode batches causes uneven stage execution times across Pipeline Parallel GPUs.

## Key idea: chunked prefills + token-budgeted hybrid batching

Sarathi-Serve exploits a key hardware observation: **during decode, the GPU is already loading model weights from HBM once per step—piggybacking ~256–512 prefill tokens onto that exact same forward pass computes them almost "for free" using idle tensor cores.**

```mermaid
graph TD
    IN[/Long prompt:<br/>2,048 tokens/] --> CH(Split into<br/>512-token chunks)
    DEC[/Active decodes:<br/>32 tokens/] --> HB(Hybrid batch<br/>token budget = 544)
    CH -->|chunk 1..4| HB
    HB --> GPU((Single fused<br/>GPU step))
    GPU -->|1 token each| OUT[/Smooth decode<br/>stream/]
    GPU -.->|next chunk| HB
```

Two rules power **stall-free scheduling**:

1. **Chunked Prefill:** Split any long prompt into chunks bounded by a **chunk size** (e.g., `512` tokens). Chunk 1 runs first, saving its KV blocks; Chunk 2 runs on the next step using causal attention over Chunk 1's KV blocks, and so on until the final chunk emits token 1.
2. **Token-Budgeted Hybrid Batching:** Every scheduler iteration packs **(a) 1 token for every active decode request**, plus **(b) as many prefill chunk tokens as fit inside a fixed `max_num_batched_tokens` budget** (say `512` or `1,024` tokens). Because every forward pass processes roughly the same total token count, **step latency stays flat and predictable**—no decode stalls and no pipeline bubbles.

````worked
title: Keeping TPOT smooth with a 512-token hybrid batch budget

### Problem
A GPU serves `32` concurrent streaming users (`32` decode tokens/step) when a new `2,000`-token RAG request arrives. Running a `2,000`-token monolithic prefill takes `220 ms` (busting the `50 ms` TPOT SLO). With a hybrid token budget of `512` tokens/step (where `512` tokens run in `38 ms`), how does Sarathi-Serve schedule the prompt without stalling the `32` active users?

### Given
Active decode tokens = `32`; incoming prompt = `2,000` tokens; iteration token budget `B = 512`; step time at `512` tokens = `38 ms`; TPOT SLO = `50 ms`.

### Find
Chunk allocation per iteration, number of steps to finish prefill, and resulting TPOT vs. TTFT.

### Step: Compute remaining prefill capacity per step
Each step reserves `32` tokens for active decodes, leaving `512 - 32 = 480` tokens per step for the incoming prefill.

### Step: Schedule chunks across iterations
- **Steps 1–4:** `4 × 480 = 1,920` prefill tokens + `32` decode tokens each (`512` total/step).
- **Step 5:** Final `80` prefill tokens + `32` decode tokens (`112` total) → emits the new request's **first token**!

### Step: Verify TPOT and TTFT
Every active user receives their next token every **`~38 ms`** (smoothly inside the `50 ms` TPOT SLO), while the new prompt finishes prefill in `5 × 38 ms ≈ 190 ms` TTFT!

### Answer
Zero decode stalls (`TPOT = 38 ms <= 50 ms`) and even slightly **faster** TTFT (`~190 ms`) using the exact same single GPU pool.

### Takeaway
Piggybacking bounded prefill chunks onto decode iterations turns wasted tensor-core idle time into free prefill compute while keeping step latency constant.
````

## Trade-offs vs. DistServe

| Dimension | Sarathi-Serve (Chunked Prefill) | DistServe (Disaggregated) |
| --- | --- | --- |
| **Cluster setup** | Single unified GPU pool; simple operations | Separate prefill & decode pools + KV transfer |
| **Network requirement** | Standard node setup; zero cross-node KV shipping | Needs fast NVLink / RDMA for KV transfer |
| **Compute overhead** | Slight overhead re-reading prefix KV across chunks for huge prompts | Zero chunk boundary KV re-reads |
| **Best fit** | 1–8 GPU deployments, general mixed traffic | Large clusters with extreme prompt/decode asymmetry |

## Results

- **Throughput under latency SLOs:** Up to **`2.6×` higher throughput** on Mistral-7B (single A100) and up to **`6.9×` higher throughput** on Falcon-180B (8× A100 with pipeline parallelism) compared to vLLM and Orca under strict TBT/TPOT SLOs.
- **Universal default:** Chunked prefill + token-budgeted batching (`--enable-chunked-prefill`) is now standard in vLLM and SGLang.

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does piggybacking 256–512 prefill tokens onto a 32-token decode step barely slow down the decode step?",
      "options": ["Prefill skips matrix multiplication", "Decode is memory-bandwidth bound loading model weights from HBM, so GPU tensor cores have idle compute capacity that processes extra tokens during the same weight load", "Chunked prefill deletes the KV cache", "Decode switches to INT1"],
      "answer": 1,
      "why": "Once the GPU pays the HBM bandwidth cost to read weights for the step, computing extra tokens in the same batch adds minimal latency up to the compute-bound knee."
    },
    {
      "q": "How does capping `max_num_batched_tokens` in Sarathi-Serve eliminate pipeline-parallelism bubbles?",
      "options": ["It turns off pipeline stages", "Every hybrid batch has nearly uniform token count and execution time across stages instead of wildly alternating between 32-token decode steps and 4,000-token prefills", "It runs all layers on GPU 0", "It removes causal attention"],
      "answer": 1,
      "why": "Uniform batch work keeps every pipeline stage busy at the same cadence."
    },
    {
      "q": "When might **DistServe** (disaggregation) still beat **Sarathi-Serve** (chunked prefill)?",
      "options": ["On a single laptop GPU", "On large RDMA/NVLink clusters with very long prompts where chunked prefill re-reads large KV caches across many chunks and you want independent prefill/decode parallelism", "When prompts are 5 tokens long", "When you have no KV cache"],
      "answer": 1,
      "why": "Splitting a 64K prompt into many chunks re-reads earlier KV blocks repeatedly; disaggregation avoids chunking overhead when fast KV transfer is available."
    }
  ]
}
```

## Read further

- Our tutorial: [GPU Serving, Scheduling & AI Workload Scaling](../tutorials/gpu-serving-and-scaling.md)
- Companion paper: [DistServe: Disaggregating Prefill and Decoding](../papers/distserve-prefill-decode.md)
- Companion paper: [vLLM & PagedAttention](../papers/paged-attention-vllm.md)
- Paper: [arXiv:2403.02310](https://arxiv.org/abs/2403.02310)

## Cite this

```text
@inproceedings{agrawal2024sarathi,
  title     = {Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve},
  author    = {Agrawal, Amey and Kedia, Nitin and Panwar, Ashish and Mohan, Jayashree and Kwatra, Nipun and Gulavani, Bhargav S. and Tumanov, Alexey and Ramjee, Ramachandran},
  booktitle = {18th USENIX Symposium on Operating Systems Design and Implementation (OSDI 24)},
  year      = {2024}
}
```
