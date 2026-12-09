# QLoRA: Efficient Finetuning of Quantized LLMs

```callout
**In one sentence:** freeze the pretrained model in custom **4-bit NormalFloat (`NF4`)** storage, attach small trainable **BF16 LoRA adapters**, and page optimizer spikes cleanly to CPU RAM—letting you fine-tune a `65B` model on a **single `48 GB` GPU** with zero degradation relative to 16-bit full tuning.
```

Before QLoRA (Dettmers et al., NeurIPS 2023), fine-tuning a `65B` parameter LLM required **`>780 GB` of GPU memory** across multi-node A100 clusters. QLoRA democratized LLM adaptation onto single-GPU workstations and laptops, building directly on [LoRA](../papers/lora-low-rank-adaptation.md).

## Before you read

- **LoRA adapters**: freezing base weights $W_0$ and learning $W_0 + BA$ ([LoRA paper](../papers/lora-low-rank-adaptation.md)).
- **Quantization**: storing weights in `4`-bit integers instead of `16`-bit floats ([Adapting & Compressing Models](../tutorials/adapting-and-compressing-models.md)).
- **Why training memory explodes**: `65B` weights in 16-bit take `130 GB` *before* gradients (`130 GB`), Adam momentum/variance (`520 GB`), and activations.

## Key idea: 4-bit storage + 16-bit compute + paged optimizers

QLoRA preserves 16-bit fine-tuning accuracy by cleanly separating **storage dtype** (`NF4`) from **computation dtype** (`BF16`) via three technical innovations:

```mermaid
graph LR
    W4[(Frozen Weights<br/>4-bit NF4 + Double Quant)] -->|dequantize on-the-fly| BF(Compute Layer<br/>BF16 Matmul)
    X[/Input x/] --> BF
    X --> LO(Trainable LoRA<br/>BF16 A & B matrices)
    BF --> ADD((+))
    LO --> ADD
    ADD --> H[/Output/]
```

### 1. 4-bit NormalFloat (`NF4`)
Uniform `INT4` spaces quantization bins evenly (`-8..7`), wasting precision in the dense middle where pretrained neural weights cluster. Pretrained weights almost always follow a **zero-mean normal distribution** $\mathcal{N}(0, \sigma^2)$. `NF4` partitions the standard normal curve into `16` equal-probability quantile buckets so every 4-bit value carries **equal expected density**—proving information-theoretically optimal for normal weights!

### 2. Double Quantization
Block-wise 4-bit quantization needs one `FP32` scale factor per block of `64` weights, adding `32 / 64 = 0.5` bits per parameter overhead. QLoRA quantizes **those scale factors themselves** into `8`-bit floats (`FP8`) using blocks of `256` constants—cutting quantization metadata from `0.5` bits/param down to **`~0.127` bits/param** (`~3 GB` saved on a `65B` model).

### 3. Paged Optimizers
Long training examples trigger sudden memory spikes in gradient activations. Using NVIDIA unified memory paging, QLoRA automatically evicts optimizer states from GPU VRAM to CPU RAM during spikes and pages them back smoothly for the Adam update step—eliminating transient `CUDA out of memory` crashes.

````worked
title: Memory budget for fine-tuning LLaMA-65B under Full 16-bit vs. QLoRA

### Problem
Show why fine-tuning a `65B` LLM fails on a `48 GB` GPU with 16-bit AdamW yet fits comfortably under QLoRA.

### Given
Parameters $P = 65 \times 10^9$; AdamW needs `2B` weights + `2B` grads + `4B` master weights + `8B` optimizer states (`~16 bytes/param` with mixed precision).

### Find
Approximate memory footprint before activations in Full BF16 vs. QLoRA.

### Step: Full 16-bit mixed-precision tuning
`65B × 12–16 B/param ≈ 780+ GB` (weights + gradients + Adam states) → requires **10× 80 GB A100 GPUs**.

### Step: QLoRA 4-bit NF4 + Double Quant + BF16 LoRA (`~0.5–1%` trainable)
- Base frozen weights (`~0.52 B/param` w/ double quant): `~33.8 GB`
- LoRA adapters + Adam states (`~0.5%` trainable in BF16/FP32): `~3–5 GB`
- Activations (with gradient checkpointing): `~4–6 GB`

### Answer
**`780+ GB` → `~41–45 GB`**, fitting cleanly inside a **single `48 GB` A6000/A40 GPU**!

### Takeaway
Separating `4`-bit storage from `16`-bit compute (`y = x · dequant(W_NF4) + x A B`) shrinks static weight and optimizer memory dramatically without sacrificing gradient precision.
````

## Code: configuring QLoRA cleanly in Hugging Face

```python
import torch
from transformers import AutoModelForCausalLM, BitsAndBytesConfig
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training

bnb_config = BitsAndBytesConfig(
    load_in_4bit=True,
    bnb_4bit_quant_type="nf4",              # NormalFloat 4-bit quantiles
    bnb_4bit_use_double_quant=True,         # Quantize quantization constants too
    bnb_4bit_compute_dtype=torch.bfloat16,  # Dequantize to BF16 during forward/backward
)

model = AutoModelForCausalLM.from_pretrained("meta-llama/Llama-3.1-8B", quantization_config=bnb_config)
model = prepare_model_for_kbit_training(model)
model = get_peft_model(model, LoraConfig(
    r=64,
    lora_alpha=16,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    task_type="CAUSAL_LM",
))
```

## Results & key lesson

- **Guanaco-65B**: Trained for `24` hours on a single `48 GB` GPU using `OpenAssistant` (`~9K` clean examples), reaching **99.3% of ChatGPT performance** on the Vicuna benchmark!
- **All-Linear Matters**: The authors showed adapting **all linear layers** (attention + FFN) is required to match full 16-bit tuning; putting LoRA solely on `q_proj/v_proj` underperforms.
- **Data Quality > Size**: Small, curated instruction datasets (`~9K–10K`) beat noisy giant scrapes (`~450K`).

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does QLoRA introduce `NF4` (NormalFloat 4-bit) instead of standard uniform `INT4` for frozen base weights?",
      "options": ["`INT4` cannot run on GPUs", "Pretrained neural weights follow a normal distribution centered at 0, so equal-probability normal quantiles waste far less precision than uniform bins", "`NF4` eliminates bias terms", "`INT4` only works on text embeddings"],
      "answer": 1,
      "why": "NormalFloat spaces quantization levels densely near zero where most weights sit, minimizing expected quantization error."
    },
    {
      "q": "In QLoRA, which precision are matrix multiplications actually executed in during forward/backward passes?",
      "options": ["Pure 4-bit integer matmul", "Dequantized `BF16` (`bnb_4bit_compute_dtype`), keeping gradient precision intact", "FP64", "INT1"],
      "answer": 1,
      "why": "QLoRA separates `4`-bit *storage* from `BF16` *compute*, dequantizing block-by-block on the fly."
    },
    {
      "q": "What ablation did the QLoRA authors emphasize regarding `target_modules`?",
      "options": ["LoRA should only be attached to `q_proj`", "Adapting **all** linear transformer layers (including FFN `gate/up/down_proj`), not just attention `Q/V`, is essential to match full fine-tuning quality", "Freeze embedding norm layers in FP4", "Rank `r=1` beats all higher ranks"],
      "answer": 1,
      "why": "Targeting attention projections alone degrades final task accuracy even as you increase LoRA rank."
    }
  ]
}
```

## Read further

- Our paper: [LoRA: Low-Rank Adaptation](../papers/lora-low-rank-adaptation.md)
- Our tutorial: [Adapting & Compressing Models](../tutorials/adapting-and-compressing-models.md)
- Paper: [arXiv:2305.14314](https://arxiv.org/abs/2305.14314)
- Code: [artidoro/qlora](https://github.com/artidoro/qlora)

## Cite this

```text
@inproceedings{dettmers2023qlora,
  title     = {QLoRA: Efficient Finetuning of Quantized LLMs},
  author    = {Dettmers, Tim and Pagnoni, Artidoro and Holtzman, Ari and Zettlemoyer, Luke},
  booktitle = {Advances in Neural Information Processing Systems},
  year      = {2023}
}
```
