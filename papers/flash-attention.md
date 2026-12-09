# FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness

```callout
**In one sentence:** standard attention is slow not because GPUs lack multiply-add compute, but because reading and writing the massive $N \times N$ score matrix to off-chip GPU memory (HBM) saturates bandwidth—FlashAttention tiles $Q, K, V$ into tiny on-chip SRAM with online softmax to compute **exact** attention `2×–4×` faster in **$O(N)$ memory** instead of $O(N^2)$.
```

This paper (Dao et al., NeurIPS 2022) proved that **IO-awareness**—designing algorithms around GPU memory hierarchy—matters more than shaving floating-point operations (FLOPs). Nearly every modern long-context Transformer relies on FlashAttention kernels under the hood.

## Before you read

- **Scaled dot-product attention**: $\text{softmax}(QK^\top / \sqrt{d_k})V$ from [Attention Is All You Need](../papers/attention-is-all-you-need.md).
- **GPU memory hierarchy**: **HBM (High Bandwidth Memory)** is huge (40–80 GB) and relatively slow (`~1.5–3 TB/s`), whereas on-chip **SRAM** right next to compute cores is tiny (`~20 MB` total on A100) yet **`~10×` faster** (`~19 TB/s`).
- **Standard attention bottleneck**: Writing $S = QK^\top \in \mathbb{R}^{N \times N}$ and $P = \text{softmax}(S) \in \mathbb{R}^{N \times N}$ to HBM forces millions of slow memory reads/writes.

## The problem: FLOP-cheap, memory-IO starved

GPUs compute matrix multiplications dramatically faster than they can move tensors out of HBM. Standard PyTorch attention performs three separate HBM-bound passes:

1. Compute $S = QK^\top$ and write the full $N \times N$ matrix to **HBM**.
2. Read $S$ from **HBM**, compute $P = \text{softmax}(S)$, and write $P$ back to **HBM**.
3. Read $P$ and $V$ from **HBM**, multiply $O = PV$, and write $O$ to **HBM**.

At sequence length $N = 16{,}384$, one $N \times N$ half-precision matrix per head takes `512 MB`—across 32 heads, just saving intermediate attention maps for one layer explodes VRAM and stalls streaming multiprocessors waiting on memory bandwidth.

## Key idea: tiling + online softmax + recomputation

FlashAttention avoids ever writing $S$ or $P$ to HBM by fusing the entire attention equation inside one SRAM-resident GPU kernel:

```mermaid
graph LR
    H[(HBM<br/>Q, K, V blocks)] -->|load tiles| SR(On-Chip SRAM<br/>Compute QK^T + Online Softmax + Accumulate V)
    SR -->|only final O + stats m, l| OUT[(HBM<br/>Output O in O(N))]
```

Two tricks make block-wise softmax **mathematically exact**:

1. **Online Softmax with running statistics $(m, \ell)$:** Normal softmax needs the global row maximum $m(x) = \max_j x_j$ and global denominator $\ell(x) = \sum_j e^{x_j - m(x)}$ across the *whole* row before dividing. FlashAttention tracks the running max $m_{\text{new}} = \max(m_1, m_2)$ and rescales previous block accumulators on the fly:
   $$\ell_{\text{new}} = e^{m_1 - m_{\text{new}}}\ell_1 + e^{m_2 - m_{\text{new}}}\ell_2, \qquad O_{\text{new}} = \text{rescale}(O_{\text{old}}) + e^{\tilde{S} - m_{\text{new}}}V_j$$
2. **Backward recomputation (IO-aware):** Saving $O(N^2)$ attention probabilities for the backward pass would defeat the memory gain. Instead, FlashAttention stores only the $O(N)$ output $O$ and log-sum-exp vector $L = m + \log \ell$, then recomputes each small tile in fast SRAM during backpropagation. Doing *more* FLOPs actually finishes **faster** in wall-clock time!

````worked
title: Calculating memory savings on a 16K sequence

### Problem
Compare HBM storage required for the intermediate $N \times N$ attention matrix $P$ (FP16 = `2` bytes) across `32` query heads at sequence length $N = 16{,}384$ in standard attention vs. FlashAttention.

### Given
$N = 16{,}384$, $H = 32$ heads, element size = `2` bytes.

### Find
Standard attention HBM allocation vs. FlashAttention intermediate memory (`logsumexp` stats $L$ of shape `(H, N)` in FP32 = `4` bytes).

### Step: Standard attention saves $H \times N \times N$ in HBM
$$32 \times 16{,}384^2 \times 2\text{ B} = 17.18 \times 10^9\text{ B} \approx \mathbf{16.0\text{ GiB per layer}}.$$

### Step: FlashAttention saves only per-row statistics $L$
$$32 \times 16{,}384 \times 4\text{ B} \approx \mathbf{2.0\text{ MiB per layer}}.$$

### Answer
**16.0 GiB → 2.0 MiB** (an **`~8,000×`** reduction in attention map activation memory per layer), making 16K–128K training fit cleanly on standard GPUs.

### Takeaway
Reducing HBM memory traffic turns attention from bandwidth-bound to compute-bound while slashing peak activation VRAM from $O(N^2)$ to $O(N)$.
````

## Code: minimal NumPy block-wise online softmax forward pass

```python
import numpy as np

def flash_attention_1row(q, K, V, block_size=2):
    # q: (d,), K: (N, d), V: (N, d) — illustrates exact tiling over blocks of K, V
    scale = 1.0 / np.sqrt(q.shape[-1])
    m = -np.inf
    l = 0.0
    acc = np.zeros(V.shape[-1])

    for start in range(0, len(K), block_size):
        K_blk = K[start:start + block_size]
        V_blk = V[start:start + block_size]
        s_blk = (K_blk @ q) * scale                  # tile dot products in fast SRAM

        m_blk = np.max(s_blk)
        m_new = max(m, m_blk)
        exp_old = np.exp(m - m_new) if m != -np.inf else 0.0
        exp_blk = np.exp(s_blk - m_new)

        l_new = exp_old * l + np.sum(exp_blk)
        acc = (acc * (exp_old * l) + exp_blk @ V_blk) / l_new
        m, l = m_new, l_new

    return acc
```

## Results

- **Exact outputs**: Zero numerical approximation error vs. standard attention (unlike sparse/linear approximations).
- **Training speedups**: `15%` faster end-to-end on BERT-large (seq 512) over prior MLPerf records, **~`3×` faster** on GPT-2 (seq `1K`), and **`2.4×` faster** on Long-Range Arena (`1K–4K`).
- **Context breakthrough**: Enabled exact training at `16K–64K` tokens, solving Path-X (`16K`) and Path-256 (`64K`) cleanly where standard attention ran out of memory.

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does standard PyTorch attention stall even on high-TFLOP GPUs as sequence length grows?",
      "options": ["Softmax takes too many FLOPs", "Materializing and transferring the huge $N \\times N$ score/probability matrices to/from slow off-chip HBM bottlenecks memory bandwidth", "SRAM is slower than HBM", "Transformers cannot parallelize dot products"],
      "answer": 1,
      "why": "GPUs finish the matrix multiplies rapidly but stall reading and writing $O(N^2)$ intermediate matrices across HBM."
    },
    {
      "q": "Why does FlashAttention recompute attention weights on the fly during the backward pass instead of caching $P$ in HBM?",
      "options": ["Backward weights differ mathematically", "Saving $P$ consumes $O(N^2)$ HBM and saturates memory bandwidth, whereas recomputing inside fast SRAM drops memory to $O(N)$ and finishes faster", "Dropout forbids saving floats", "HBM is read-only during training"],
      "answer": 1,
      "why": "IO-aware design trades cheap extra SRAM FLOPs to eliminate slow $O(N^2)$ HBM reads/writes."
    },
    {
      "q": "Is FlashAttention an approximation (like sparse or sliding-window attention) or exact?",
      "options": ["Approximate up to rank 16", "Mathematically exact — online softmax rescaling gives identical outputs (within floating-point rounding) to full attention", "Only exact at `batch=1`", "Drops causal masking"],
      "answer": 1,
      "why": "Rescaling running `(max, sum)` statistics across blocks computes exact full-matrix softmax."
    }
  ]
}
```

## Read further

- Our tutorial: [Transformers Explained](../tutorials/transformers.md)
- Our paper: [Attention Is All You Need](../papers/attention-is-all-you-need.md)
- Paper: [arXiv:2205.14135](https://arxiv.org/abs/2205.14135)
- Code: [Dao-AILab/flash-attention](https://github.com/Dao-AILab/flash-attention)

## Cite this

```text
@inproceedings{dao2022flashattention,
  title     = {FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness},
  author    = {Dao, Tri and Fu, Daniel Y. and Ermon, Stefano and Rudra, Atri and R{\'e}, Christopher},
  booktitle = {Advances in Neural Information Processing Systems},
  year      = {2022}
}
```
