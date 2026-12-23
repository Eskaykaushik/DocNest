# DistServe: Disaggregating Prefill and Decoding for LLM Serving

```callout
**In one sentence:** running prompt **prefill** (compute-bound) and token **decode** (memory-bandwidth-bound) on the same GPU forces them to steal compute and parallelism from each other—**DistServe** places prefill and decode on separate GPU pools and transfers KV caches between them, raising goodput within strict TTFT and TPOT SLOs by **`2×–4.5×`**.
```

This paper (Zhong et al., OSDI 2024) formalized why modern production LLM clusters split prefill and decode instead of forcing one GPU pool to satisfy two conflicting latency objectives.

## Before you read

- **Two phases of inference**: **Prefill** processes all input tokens in parallel (high arithmetic intensity, determines **TTFT**); **Decode** generates one token per step (memory-bandwidth bound, determines **TPOT**) — see [LLM Inference Internals](../tutorials/llm-inference-internals.md).
- **Goodput vs. raw throughput**: Raw tokens/sec ignores whether users actually received responses inside their latency SLOs (`TTFT` and `TPOT` deadlines). **Goodput** counts only requests per second that meet **both** SLOs.

## The problem: colocation creates prefill–decode interference

In standard colocated serving (even with continuous batching from [PagedAttention / vLLM](../papers/paged-attention-vllm.md)):

1. **Prefill stalls ongoing decode:** A burst of 4,000-token RAG prompts consumes GPU compute for hundreds of milliseconds, causing streaming users in the decode phase to miss their **TPOT** SLOs (`<50ms/token`).
2. **Decode slows down incoming prefill:** Interleaving decode steps or throttling prefill chunks hurts **TTFT** (`<500ms`) for new requests.
3. **Conflicting parallelism needs:** Prefill benefits from **tensor parallelism** (splitting FLOPs across GPUs to cut TTFT), while decode benefits from **large batching + pipeline/data parallelism** to maximize HBM bandwidth efficiency. Colocating forces one rigid GPU layout onto both.

## Key idea: separate pools + asynchronous KV cache transfer

DistServe assigns each GPU node to either a **Prefill Instance** or a **Decode Instance**, optimized independently:

```mermaid
graph LR
    R[/Request<br/>prompt/] --> P((Prefill<br/>pool<br/>compute-opt))
    P -->|compute KV cache| KV[(KV transfer<br/>NVLink / RDMA)]
    KV --> D((Decode<br/>pool<br/>bandwidth-opt))
    D --> T[/Streamed<br/>tokens/]
```

1. **Prefill pool** runs a prompt once, produces the initial **KV cache** and the first output token (meeting **TTFT**), and ships the KV blocks over fast interconnect (NVLink intra-node or RDMA InfiniBand cross-node).
2. **Decode pool** receives the pre-computed KV cache, batches many sequences together with PagedAttention, and streams tokens smoothly without ever being interrupted by a long prompt prefill (**protecting TPOT**).
3. **Independent scaling & placement:** You scale prefill GPUs independently for prompt-heavy workloads (e.g., long RAG/summarization) and scale decode GPUs independently for generation-heavy workloads (e.g., reasoning or code gen).

````worked
title: Seeing why disaggregation rescues goodput under long-prompt bursts

### Problem
A colocated `8`-GPU cluster serves requests averaging `2,048` input tokens and `128` output tokens under strict SLOs: `TTFT <= 400 ms` and `TPOT <= 50 ms`. A single `2,048`-token prefill takes `180 ms` on one GPU, and active decode batches normally take `22 ms/step`. What happens when `3` long prompts arrive back-to-back on the colocated node vs. a disaggregated `4`-prefill + `4`-decode split?

### Given
Prefill time = `180 ms`; decode step = `22 ms`; SLOs = `TTFT <= 400 ms`, `TPOT <= 50 ms`; KV transfer over NVLink/RDMA for `2,048` tokens (`~250 MB` at `50 GB/s`) = `~5 ms`.

### Find
Whether `TPOT` and `TTFT` SLOs hold in colocated vs. disaggregated scheduling.

### Step: Colocated execution under burst
When `3` prefills run ahead of or interrupt decode steps, active streaming users pause for `180 ms` (or `3 × 180 = 540 ms` if queued together). `TPOT` spikes from `22 ms` to `180+ ms`, violating the `50 ms` SLO for every streaming user in the batch.

### Step: Disaggregated execution (4 prefill + 4 decode)
The `3` prompts execute on the `4`-GPU prefill pool (`180 ms` each → `TTFT ≈ 185 ms` including `~5 ms` KV transfer, well under `400 ms`). Meanwhile, the `4`-GPU decode pool runs uninterrupted decode batches at `~22 ms/step`, keeping `TPOT` cleanly under `50 ms`.

### Answer
Disaggregation keeps **both** `TTFT (~185ms <= 400ms)` and `TPOT (~22ms <= 50ms)` inside SLO, turning failed colocated requests into valid **goodput**.

### Takeaway
When KV transfer latency (`~5–15ms` over NVLink/RDMA) is tiny compared to prefill duration (`150–500ms`), separating prefill and decode eliminates phase interference almost for free.
````

## When disaggregation helps—and when it doesn't

```python
# Conceptual goodput check: is KV transfer cheap enough to disaggregate?
def should_disaggregate(prefill_ms: float, kv_bytes: int, bandwidth_gbps: float) -> bool:
    transfer_ms = (kv_bytes * 8) / (bandwidth_gbps * 1e6)
    # Worth it when KV transfer overhead is small relative to prefill interference
    return transfer_ms < 0.15 * prefill_ms
```

- **Big win:** Long prompts (RAG, coding agents, summarization), strict `TTFT + TPOT` SLAs, and clusters equipped with **NVLink** or **RDMA (InfiniBand / RoCE)**.
- **Not worth it:** Short prompts with tiny prefill cost, single-GPU deployments, or clusters connected only over slow `10 Gbps` Ethernet where shipping gigabytes of KV cache bottlenecks the network.

## Results

- **Goodput gains:** Across ShareGPT, Chatbot Arena, and LongBench traces on A100 clusters, DistServe achieves **`2.0×–4.48×` higher goodput** (requests/sec meeting strict TTFT + TPOT SLOs) than vLLM and DeepSpeed-FastGen, or meets `1.8×–3.4×` tighter latency SLOs at identical throughput.
- **Industry adoption:** Disaggregated prefill–decode became a standard production architecture across major inference stacks (vLLM, SGLang, Dynamo/TensorRT-LLM).

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does DistServe optimize for **goodput** rather than raw output tokens per second?",
      "options": ["Goodput ignores model accuracy", "Raw throughput counts tokens even when TTFT or TPOT SLOs were badly breached; goodput measures only request rate that actually satisfies both latency SLOs", "Goodput deletes KV caches", "Goodput assumes batch size 1"],
      "answer": 1,
      "why": "A system churning out high batch throughput while stalling streams for 500ms delivers unusable user latency."
    },
    {
      "q": "What hardware capability is critical for disaggregated prefill–decode to scale across nodes?",
      "options": ["High-speed interconnect (NVLink or RDMA) to ship KV cache blocks with millisecond overhead", "Mechanical hard drives", "CPU L1 cache size", "Disable GQA"],
      "answer": 0,
      "why": "Prefill workers must transfer computed KV states to decode workers quickly so transfer latency does not eat the TTFT budget."
    },
    {
      "q": "How does disaggregation let you tune parallelism separately for prefill vs. decode?",
      "options": ["It forces identical TP on both pools", "Prefill pools can use higher Tensor Parallelism to cut TTFT while decode pools use larger batch sizes and pipeline/data parallelism for HBM efficiency", "Decode runs on CPU only", "Prefill disables attention"],
      "answer": 1,
      "why": "Compute-bound prefill and bandwidth-bound decode have opposite scaling sweet spots."
    }
  ]
}
```

## Read further

- Our tutorial: [GPU Serving, Scheduling & AI Workload Scaling](../tutorials/gpu-serving-and-scaling.md)
- Companion paper: [Sarathi-Serve: Chunked Prefill & Stall-Free Batching](../papers/sarathi-serve-chunked-prefill.md)
- Companion paper: [vLLM & PagedAttention](../papers/paged-attention-vllm.md)
- Paper: [arXiv:2401.09670](https://arxiv.org/abs/2401.09670)

## Cite this

```text
@inproceedings{zhong2024distserve,
  title     = {DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving},
  author    = {Zhong, Yinmin and Liu, Shengyu and Chen, Junda and Hu, Jianbo and Zhu, Yibo and Liu, Xuanzhe and Jin, Xin and Zhang, Hao},
  booktitle = {18th USENIX Symposium on Operating Systems Design and Implementation (OSDI 24)},
  year      = {2024}
}
```
