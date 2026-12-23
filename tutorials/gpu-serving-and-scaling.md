# GPU Serving, Scheduling & AI Workload Scaling

Calling a hosted **API (Application Programming Interface)** hides the **GPU (Graphics Processing Unit)** fleet behind a URL. The moment you self-host an open-weight **LLM (Large Language Model)**—for data privacy, predictable cost, or custom fine-tunes—you own the inference cluster: batching requests, managing memory across users, splitting large models across multiple GPUs, and autoscaling before latency spikes.

This tutorial connects the hardware basics from [LLM Inference Internals](../tutorials/llm-inference-internals.md) and [PagedAttention (vLLM)](../papers/paged-attention-vllm.md) to cluster-level serving and scaling.

```callout
**In one sentence:** LLM serving is two different workloads sharing one GPU—compute-bound prefill and memory-bandwidth-bound decode—so high throughput comes from continuous batching, KV-aware scheduling, and separating or routing those phases deliberately.
```

## Start here: what happens inside a GPU during inference

When a GPU runs an LLM, both the model's parameters (**weights**) and its working memory must live in **VRAM (Video RAM)**—specifically **HBM (High Bandwidth Memory)**, the ultra-fast memory chips stacked directly beside the GPU compute cores. During generation, the model runs two distinct phases:

- **Prefill:** the GPU reads your entire input prompt at once in parallel. Because it crunches a large matrix of tokens together, prefill is limited by raw math speed, measured in **FLOPs (Floating-Point Operations per second)**.
- **Decode:** the GPU generates output tokens one at a time in a loop. On every single token, it must read all model weights and a growing scratchpad called the **KV cache (Key-Value cache)**—stored attention math from earlier tokens so the model never recomputes old context from scratch—out of HBM, making decode limited by memory bandwidth.

To fit more concurrent users into VRAM, modern engines combine three tricks: **FP8 / INT8 quantization** (shrinking numbers from 16-bit to 8-bit so weights take half the memory), **GQA (Grouped-Query Attention)** (sharing key/value heads across multiple query heads to shrink the KV cache), and **PagedAttention** (splitting the KV cache into small fixed-size memory pages—like virtual RAM—instead of reserving one giant contiguous block per request).

## Why naive model serving collapses under load

A traditional web microservice finishes one request, returns bytes, and frees memory. An LLM server runs an iterative loop: one **prefill** pass over the prompt, followed by tens or hundreds of **decode** steps that touch HBM on every generated token.

Two bottlenecks fight each other on the same chip:

| Phase | Dominant bottleneck | What helps | What hurts |
| --- | --- | --- | --- |
| **Prefill** (prompt) | GPU FLOPs (compute-bound) | Chunked prefill, FP8/INT8 tensor cores | Long prompts stalling decode batches |
| **Decode** (tokens) | HBM bandwidth & KV VRAM (memory-bound) | Larger batches, PagedAttention, GQA, quantization | Low batch size, KV memory fragmentation |

If you serve requests one by one—or use **static batching** that waits for the longest reply in a group to emit its **`<EOS>` (End-of-Sequence)** stop token before starting the next group—most of the GPU sits idle while memory bandwidth is wasted on empty padding.

## Continuous batching and chunked prefill

Modern serving engines (vLLM, SGLang, TensorRT-LLM) schedule at the **iteration (token) level** rather than waiting for whole requests to finish:

```mermaid
graph TD
    Q[/"Incoming<br/>requests"/] --> SC("Iteration<br/>scheduler")
    SC --> CP("Chunked<br/>prefill")
    SC --> DB("Active<br/>decode batch")
    CP --> KV[("Paged<br/>KV pool")]
    DB --> KV
    KV --> GPU(("GPU<br/>worker"))
    GPU -.->|next token| SC
    GPU --> OUT[/"Streamed<br/>tokens"/]
```

Three scheduling rules keep tail latency predictable:

1. **Continuous (in-flight) batching.** As soon as one sequence finishes generating, a waiting request enters the batch on the very next decode step—no waiting for the slowest prompt in the group.
2. **Chunked prefill.** A 32,000-token **RAG (Retrieval-Augmented Generation)** prompt would normally freeze every active user's streaming reply for hundreds of milliseconds. Chunked prefill slices long prompts into small chunks (e.g., 512 tokens) and interleaves them with decode tokens, keeping **TPOT (Time Per Output Token**—the pause between each streamed token after the first one) smooth.
3. **Preemption when KV fills.** When concurrent replies run longer than expected and physical KV blocks run out, the scheduler pauses a low-priority or newest sequence—either **swapping** its KV blocks to host CPU RAM or **recomputing** them later—instead of crashing the entire batch with **OOM (Out of Memory)**.

## Prefill–decode disaggregation and KV-aware routing

At higher traffic, running prefill and decode on the exact same GPU causes **prefill interference**: a burst of long prompts spikes TPOT for everyone currently streaming, even while hurting **TTFT (Time to First Token**—wait time before the first token appears).

```mermaid
graph TD
    R[/"Request"/] --> RT("KV-aware<br/>router")
    RT -->|prefix match| P(("Prefill<br/>pool"))
    P -->|transfer KV| D(("Decode<br/>pool"))
    D --> S[/"Token<br/>stream"/]
```

- **Prefill–decode disaggregation** splits GPUs into a **prefill pool** (tuned for high FLOPs) and a **decode pool** (tuned for large batches and high HBM bandwidth). Once prefill computes the prompt's KV cache, it ships the KV state over a high-speed direct link (**NVLink** between GPUs on one machine, or **RDMA**, Remote Direct Memory Access, across servers) to a decode worker.
- **KV-aware (prefix-aware) routing** steers requests that share a system prompt or tool schema to the worker replica that already holds those prefix KV blocks in VRAM (**Automatic Prefix Caching**), turning repeated 4,000-token system prompts into instant cache hits.

**Trade-off (when to use which):** For small to mid-sized fleets (1–8 GPUs), **chunked prefill on a unified pool** is simpler and keeps utilization high without needing fast RDMA networking. **Prefill–decode disaggregation** pays off at larger scale when heavy long-context RAG traffic repeatedly causes TPOT spikes for streaming chat users.

Standard round-robin **load balancing (LB)** destroys prefix cache hit rates by scattering shared prefixes across every server. Consistent hashing on the prompt prefix (falling back to least-KV-utilization when a replica gets hot) preserves cache locality without overloading one GPU.

## Scaling across GPUs: TP, PP, and replicas

When a single GPU cannot hold the weights or meet latency targets, you combine three axes of parallelism:

| Strategy | What it splits | Best for | Communication cost |
| --- | --- | --- | --- |
| **Data parallelism (replicas)** | Independent full copies of the model | Raising total throughput in **RPS (Requests Per Second)** | Zero inter-GPU sync per token |
| **Tensor parallelism (TP)** | Splits each layer's math matrices across GPUs | Lowering TTFT/TPOT or fitting 70B+ weights on one node | High (`AllReduce` sync every layer — requires NVLink) |
| **Pipeline parallelism (PP)** | Assigns contiguous layer groups to different GPUs | Massive 400B+ models spanning multiple nodes | Moderate (passes activations between stages) |

Rule of thumb: **scale out with replicas first** when the model fits on 1–4 GPUs; **use TP inside a single NVLink node** to cut latency or fit larger weights; avoid cross-node TP over plain **TCP/Ethernet** (standard network cables), which is orders of magnitude slower than NVLink.

## GPU scheduling and autoscaling signals

Standard CPU-percentage autoscaling fails completely for LLMs. A GPU serving decode batches can show `95%` memory utilization and only `25%` **SM (Streaming Multiprocessor**—the GPU's actual compute cores) utilization while user latency is already degrading.

Scale GPU replicas on signals that match the actual bottlenecks:

| Signal | What it tells you | Action |
| --- | --- | --- |
| **KV cache utilization (`%`)** | How close the worker is to preemption / queueing | Scale out replicas before hitting `85%–90%` |
| **Waiting queue depth** | Requests blocked before prefill can start | Add capacity or shed non-critical traffic |
| **Prefill / decode TTFT & TPOT p95** | Real user latency budget consumption (slowest 5%) | Split prefill/decode pools or increase TP |
| **Preemption rate** | Requests swapped/recomputed per minute | Cap `max_model_len`, lower concurrency, or add VRAM |

Because pulling multi-gigabyte weights into GPU VRAM takes **30–180 seconds** (cold start), reactive scaling lags sudden spikes. Keep warm headroom on interactive pools, load weights from fast local **NVMe** (solid-state storage) or pre-warmed images, and route bursty background jobs to separate batch queues.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Token stream stutters randomly | Long prefill blocking decode steps | Enable chunked prefill or disaggregate prefill/decode |
| Throughput stalls at low concurrency | Static batching or contiguous KV waste | Switch to continuous batching + PagedAttention |
| Prefix cache hit rate stays near 0% | Round-robin LB scattering shared prefixes | Route by prefix hash / KV-aware router |
| Multi-node TP runs slower than 1 node | `AllReduce` running over slow TCP/Ethernet | Keep TP inside one NVLink node; replicate across nodes |
| Autoscaler reacts too late on spikes | Scaling on CPU% or waiting on 2-min cold starts | Scale on KV utilization + queue depth with warm buffer |
| Random OOMs under bursty prompt lengths | Unbounded `max_num_seqs` or `max_model_len` | Reserve KV headroom and set admission limits |

## A checklist

- Are you using continuous batching and paged KV allocation instead of static batching?
- Is chunked prefill enabled so long RAG prompts do not freeze streaming decode?
- Does your load balancer preserve prefix locality across replicas?
- Is tensor parallelism confined to high-bandwidth intra-node links (NVLink)?
- Are autoscaling rules driven by KV cache utilization, queue depth, and p95 TTFT/TPOT?
- Do interactive traffic and background batch jobs use separate queues or pools?

## Worked example

````worked
title: Sizing a self-hosted 70B FP8 serving cluster for peak traffic

### Problem
An internal coding assistant serves a `70B` parameter model quantized to `FP8` (`1` byte/param) with GQA (`0.25 MB` KV cache per token). Peak traffic is `24` concurrent users, each averaging `3,000` prompt tokens and `500` output tokens (`3,500` total tokens), requiring `TPOT <= 40 ms` and **HA (High Availability**—surviving a server failure). Can a single `80 GB` GPU serve this, or how should you size the cluster?

### Given
Model weights in `FP8` = `~70 GB`; single GPU VRAM = `80 GB`; KV footprint = `0.25 MB/token`; target concurrency = `24` requests × `3,500` tokens; activation + **CUDA** (NVIDIA GPU runtime) overhead = `~4 GB` per GPU.

### Find
Minimum GPU topology per replica and total cluster replicas for HA.

### Step: Check whether 1×80 GB GPU can hold weights + KV
`70 GB` weights + `4 GB` overhead = `74 GB`, leaving only `~6 GB` for KV cache.
Total KV needed at `24` concurrent requests: `24 × 3,500 × 0.25 MB = 21,000 MB ≈ 21 GB`.
One `80 GB` GPU cannot fit `70 GB + 21 GB` and would thrash with preemptions.

### Step: Apply TP=2 across two 80 GB GPUs (160 GB total VRAM)
Weights shard to `35 GB/GPU` + `~4 GB` overhead = `39 GB/GPU`, leaving `41 GB/GPU` (`82 GB` total) for KV cache.
`21 GB` active KV uses only `25.6%` of the KV pool, leaving huge headroom for bursts and prefix caching, while `TP=2` halves weight-load latency per decode step.

### Step: Add a second TP=2 replica for HA and prefill spikes
A single `TP=2` replica is a single point of failure and risks prefill stalls at peak. Running **2 replicas × TP=2 (`4×80 GB` GPUs total)** behind a KV-aware router keeps KV utilization near `~13%` per replica and survives a node loss.

### Answer
Deploy **2 replicas of `TP=2` on `4 × 80 GB` GPUs** with continuous batching, chunked prefill, and prefix-aware routing.

### Takeaway
Never size GPU VRAM for model weights alone—size for **weights + peak KV cache + headroom**, then replicate for availability and tail latency.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does chunked prefill matter when serving interactive chat alongside long-context RAG requests?",
      "options": ["It shrinks model weights to 4 bits", "It slices long prompt prefills into small chunks interleaved with decode steps so streaming users do not freeze", "It disables attention masks", "It removes the need for a KV cache"],
      "answer": 1,
      "why": "Without chunked prefill, a single 32K-token prompt monopolizes GPU compute for hundreds of milliseconds, stalling active decode streams."
    },
    {
      "q": "Why does round-robin load balancing hurt LLM fleets that rely on Automatic Prefix Caching?",
      "options": ["Round-robin disables FP8 tensor cores", "Each replica gets a different subset of requests, forcing every replica to recompute the same shared system prompt prefix instead of hitting cached KV blocks", "Round-robin increases TCP port exhaustion", "KV caches cannot be stored in VRAM"],
      "answer": 1,
      "why": "KV-aware / prefix-hash routing steers requests sharing a prefix to the replica that already cached its KV blocks."
    },
    {
      "q": "Which autoscaling metric best warns you that an LLM replica is about to degrade or preempt requests?",
      "options": ["Host CPU utilization %", "KV cache utilization % combined with waiting queue depth", "Disk read IOPS (storage input/output operations per second)", "Total HTTP 200 count"],
      "answer": 1,
      "why": "LLM workers run out of KV blocks and queue requests long before host CPU hits 100%."
    }
  ]
}
```

## Glossary

- **Continuous batching** — scheduling new requests into the decode batch on every token iteration as soon as slots free up.
- **Chunked prefill** — breaking long prompt prefills into fixed-size token chunks interleaved with decode iterations.
- **TPOT (Time Per Output Token)** — average interval between consecutive streamed tokens during decode.
- **Prefill–decode disaggregation** — running compute-bound prefill and bandwidth-bound decode on separate GPU pools.
- **Tensor parallelism (TP)** — splitting individual layer weight matrices across GPUs within a fast-interconnect node.
- **Pipeline parallelism (PP)** — assigning consecutive transformer layers across multiple GPUs or nodes.
- **Preemption** — pausing an active sequence and swapping or discarding its KV blocks when VRAM fills up.

## Wrapping up

Self-hosting LLMs is an exercise in matching hardware bottlenecks to traffic shape: use continuous batching and PagedAttention to eliminate memory waste, chunked prefill or disaggregation to protect streaming TPOT, prefix-aware routing to keep KV hits high, and KV-driven autoscaling with warm capacity. Pair this with [Serving LLM Applications in Production](../tutorials/serving-llm-apps.md) and [LLM Inference Internals](../tutorials/llm-inference-internals.md).

## Sources

- Kwon et al., [Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180), SOSP 2023 — PagedAttention, continuous batching, and preemption.
- Zhong et al., [DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving](https://arxiv.org/abs/2401.09670), OSDI 2024 — prefill–decode disaggregation and phase interference.
- Agrawal et al., [Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve](https://arxiv.org/abs/2403.02310), OSDI 2024 — chunked prefill and stall-free batching.
- vLLM Documentation, [Engine & Prefix Caching](https://docs.vllm.ai/) — automatic prefix caching, tensor/pipeline parallelism, and metrics.
