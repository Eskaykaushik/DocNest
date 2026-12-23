# Adapting & Compressing Models: Fine-Tuning, LoRA, Quantization & Distillation

Sooner or later every AI builder hits the wall: your prompt has grown to `6,000` **tokens** (sub-word text chunks) of edge cases, **latency** (response wait time) on a large **frontier model** feels sluggish, and someone suggests, *"Should we just fine-tune a smaller model?"* Answering that cleanly requires understanding four connected techniques: **when prompting beats training**, **LoRA/QLoRA** for cheap adaptation, **Quantization** for shrinking GPU memory (**VRAM**), and **Distillation** for transferring frontier capability into fast small models.

```callout
**In one sentence:** always climb the adaptation ladder in order — Prompting → Few-shot → RAG → SFT/LoRA → Quantize for serving → Distill when you have volume and locked-in evals.
```

## Fundamentals: weights, VRAM, and the adaptation ladder

Before comparing techniques, make sure these core terms are clear in plain English:

- **Model weights:** the billions of learned numbers inside a neural network that control how it responds.
- **VRAM (Video RAM):** the fast working memory inside a GPU (graphics card) where model weights must fit during training and serving.
- **Few-shot prompting:** putting `2–5` example input/output pairs directly inside your prompt so the model copies the pattern without changing any weights.
- **RAG (Retrieval-Augmented Generation):** looking up relevant facts from an external index at query time and pasting them into the prompt.
- **SFT (Supervised Fine-Tuning):** updating a model's weights on curated `(input, ideal_output)` pairs so it internalizes a new format, tone, or specialized skill.
- **LoRA & QLoRA:** **LoRA (Low-Rank Adaptation)** freezes the base model weights and trains tiny sidecar adapter matrices instead; **QLoRA (Quantized LoRA)** compresses the frozen base weights to 4 bits so an `8B`-parameter model can be fine-tuned on a single `24 GB` GPU.
- **Quantization:** storing model weights in lower-precision numbers (like `8-bit` or `4-bit` instead of `16-bit`) to cut VRAM usage and speed up serving.
- **Distillation:** training a small, fast "student" model to imitate the verified answers of a large, expensive "teacher" model.
- **Golden eval set:** a fixed, human-checked test suite used to verify whether a change actually improves accuracy.

## Fine-tune vs. Prompt vs. RAG: the decision ladder

Fine-tuning is the most over-prescribed fix in AI engineering. Most teams think fine-tuning injects facts cleanly; in practice, **RAG** injects facts and **fine-tuning** reshapes *behavior, style, formatting, and latency*.

```mermaid
graph TD
    S[/"What is failing?"/] --> K{"Missing or changing<br/>facts?"}
    K -->|"yes"| R("Use RAG or Tools<br/>facts update in seconds")
    K -->|"no"| F{"Style, format, or<br/>domain tone wrong?"}
    F -->|"yes"| P("Try Prompt +<br/>Few-Shot + Schema first")
    P --> E{"Still misses after<br/>solid golden evals?"}
    E -->|"no"| W[/"Stop — ship prompt"/]
    E -->|"yes"| T{"Latency or cost at<br/>high scale matters?"}
    T -->|"yes"| L("SFT, LoRA, or<br/>Distill small model")
    T -->|"moderate"| L
```

### When each approach wins

| Dimension | Prompt + Few-Shot | RAG (Retrieval) | Fine-Tuning (SFT / LoRA) |
|---|---|---|---|
| **Best for** | Instructions, logic, fast iteration | Mutable facts, private docs, citations | Compact prompts, consistent tone, ultra-low latency |
| **Knowledge freshness** | Context-only | Instant (re-index docs) | Frozen at training run (poor for live facts!) |
| **Upfront data needed** | `0–5` examples | Existing docs + chunker | `200–5,000+` curated `(input, ideal_output)` pairs |
| **Hallucination behavior** | Follows context if grounded | Best with citations + abstention | Does **not** stop confabulation on unknown facts |
| **Inference cost edge** | Higher input tokens (long prompt) | + Retrieval latency + chunk tokens | Short prompt possible; smaller tuned model = huge `$` savings |

```callout warning
**Don't fine-tune without a golden eval set:** If you cannot measure pass rate *before* and *after* fine-tuning on 100+ held-out examples, a smaller fine-tuned model will quietly overfit formatting while getting dumber on edge cases. See [Designing Golden Datasets for Evals](../tutorials/eval-golden-datasets.md).
```

---

## Practical LoRA & QLoRA: adapting without rewriting the model

In [our LoRA paper breakdown](../papers/lora-low-rank-adaptation.md), we saw the core linear algebra trick: keep the pretrained matrix $W_0 \in \mathbb{R}^{d \times k}$ frozen and train only two tiny low-rank matrices $B \in \mathbb{R}^{d \times r}, A \in \mathbb{R}^{r \times k}$:

$$h = W_0 x + \frac{\alpha}{r} B A x$$

Putting LoRA into practice adds three engineering decisions the original paper doesn't shout about:

1. **Target all linear layers, not just `q_proj` and `v_proj`.** Modern QLoRA recipes adapt **attention projections** (`q, k, v, o`—the layers that mix information across tokens) **plus MLP layers** (`gate_proj, up_proj, down_proj`—the feed-forward blocks holding most per-token transformation capacity). Restricting to attention alone saves minimal VRAM while noticeably hurting reasoning capacity.
2. **Choose rank $r$ and scaling $\alpha$ systematically.** **Rank $r$** controls the inner width (capacity) of the tiny adapter matrices, and **scaling $\alpha$** controls how strongly the adapter update influences the base layer. Start with `r = 16`, `lora_alpha = 32` (so $\alpha/r = 2.0$), `lora_dropout = 0.05`. Formatting/classification works fine at `r = 8`; coding/reasoning style transfers prefer `r = 32–64`. Higher rank almost never rescues noisy training data.
3. **QLoRA pairs 4-bit NormalFloat (NF4) frozen weights with BF16 adapters.** **NF4** is a 4-bit number format spaced to match the bell-curve distribution of neural weights, while **BF16 (Brain Float 16)** is a 16-bit training format. You quantize the frozen base model to `~4.5` GB for an 8B model, keep **AdamW** optimizer states (the momentum statistics tracked during gradient updates) only for the tiny `~1–2%` LoRA weights in BF16, and train a full 8B model comfortably on a **single 24 GB GPU**.

### Training a QLoRA adapter vs. prompting (Python tabs)

```python tabs
# Fine-tuning path: Hugging Face PEFT + 4-bit QLoRA
import torch
from transformers import AutoModelForCausalLM, BitsAndBytesConfig
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training

bnb = BitsAndBytesConfig(
    load_in_4bit=True,
    bnb_4bit_quant_type="nf4",
    bnb_4bit_use_double_quant=True,
    bnb_4bit_compute_dtype=torch.bfloat16,
)

base = AutoModelForCausalLM.from_pretrained("meta-llama/Llama-3.1-8B-Instruct", quantization_config=bnb)
base = prepare_model_for_kbit_training(base)

lora_cfg = LoraConfig(
    r=16,
    lora_alpha=32,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    lora_dropout=0.05,
    task_type="CAUSAL_LM",
)
model = get_peft_model(base, lora_cfg)
model.print_trainable_parameters()
# trainable params: ~41.9M || all params: ~8.07B || trainable%: 0.52%
```

```python tabs
# Prompt-only baseline to beat BEFORE training a LoRA
from openai import OpenAI
client = OpenAI()

# Test 100 golden cases with system + 3 curated few-shot examples first.
# Fine-tuning is only worth shipping if tuned small-model accuracy >= baseline at lower $/latency.
resp = client.chat.completions.create(
    model="gpt-4o-mini",
    temperature=0,
    messages=[
        {"role": "system", "content": "Classify ticket priority strictly as P0, P1, or P2."},
        {"role": "user", "content": ticket_text},
    ],
)
```

---

## Quantization: shrinking memory and unlocking speed

Weights and activations normally train in **BF16** (`2` bytes per number). Wait—do inference matrix multiplies really need 16 bits of floating-point precision? No: most weights tolerate compressing to **8 bits** or **4 bits** cleanly if you scale blocks carefully.

### How affine integer quantization works

A tensor block of weights $W$ is compressed to whole integers $q$ using a step **scale** $s$ and optional offset **zero-point** $z$ (so continuous decimal numbers map evenly into integer buckets):

$$q = \text{clamp}\left(\text{round}\left(\frac{W}{s}\right) + z, \, q_{\min}, \, q_{\max}\right), \qquad \hat{W} = s (q - z)$$

Instead of storing `float16` across an entire matrix, modern schemes like **group-wise INT4 (`g128`)** compute one `fp16` scale per group of `128` weights (`0.5 B` data + `~0.06 B` scale metadata = **~0.56 bytes/param**).

### Comparing popular formats

Quality loss is often measured in **PPL (Perplexity)**—a metric of how surprised a model is by held-out text (lower is better; tiny shifts mean faithful quality):

| Format | Bits | Typical quality loss | Hardware / engine fit | Best use case |
|---|---:|---|---|---|
| **BF16 / FP16** | `16` | Baseline (`0%`) | Everything (training & baseline) | Training, frontier accuracy |
| **FP8 (E4M3 — 8-bit float)** | `8` | Near-zero (`<0.1` PPL) | H100, L40S, Ada (native FP8 tensor cores) | Fast production serving (`~2×` VRAM & throughput) |
| **INT8 (W8A8 / SmoothQuant — 8-bit weights & activations)** | `8` | Very small | A100, CPUs | Cutting memory in half without FP8 hardware |
| **AWQ / GPTQ (W4A16 — 4-bit GPU formats)** | `4` | Small (`~0.3–1%` drop) | vLLM, TensorRT-LLM (GPUs) | High-concurrency single-GPU serving |
| **GGUF (`Q4_K_M` / `Q5_K_M` — local quantized file format)** | `4–5` | Small | `llama.cpp`, Ollama, Apple Silicon | Local laptops / CPU+GPU hybrid |

Notice the famous **activation outlier problem**: weights are smooth, yet a tiny fraction (`~0.1%`) of activation channels spike `20×–100×` higher than the rest during inference, stretching the quantization range and crushing precision across the remaining `99.9%` of normal values! **AWQ (Activation-Aware Weight Quantization)** preserves the `1%` of salient weights linked to large activations at higher effective precision; **SmoothQuant** migrates that scaling difficulty smoothly from activations into weights, and **GPTQ** calibrates weights against sample inputs to minimize rounding error.

```playground
{"type": "quantization"}
```

```callout tip
**Size beats bit-width rule of thumb:** A **4-bit 32B** model (~`18 GB` weights) almost always crushes a **FP16 8B** model (`16 GB` weights) on reasoning, instruction following, and coding at nearly the same VRAM footprint! Never shrink parameter count to fit FP16 when a quantized larger model fits.
```

---

## Distillation: transferring frontier intelligence into small models

Once a prompt-engineered workflow with a frontier model passes your evals at `95%` accuracy—but costs too much or takes `4 seconds` per call—**knowledge distillation** transfers that behavior into an `8B` or `3B` student model.

Two flavors exist in practice:

1. **White-box logit distillation (matching soft targets):** Requires access to teacher **logits** (the raw next-token scores across the entire vocabulary before choosing a word) so the student learns the teacher's full probability distribution (e.g., `" Paris": 0.85, " Lyon": 0.08`) via **KL divergence** (a mathematical measure of distance between two probability distributions) rather than single hard labels alone.
2. **Black-box synthetic SFT distillation (the practitioner workhorse):** Generate thousands of inputs from production logs (or synthetic coverage grids), run your **frontier teacher** with **rejection sampling** (running validators or unit tests to keep only verified outputs, including step-by-step reasoning traces!), and fine-tune a small open model (`Llama-8B` / `Qwen-7B`) via LoRA on those pairs.

```mermaid
graph LR
    U[/"Production inputs<br/>or synthetic grid"/] --> T(("Frontier Teacher<br/>Model"))
    T --> G["Candidate answers<br/>+ reasoning traces"]
    G --> V{"Deterministic<br/>validator / test?"}
    V -->|"fail"| D["Reject sample"]
    V -->|"pass"| DS[("Distillation<br/>Dataset")]
    DS --> ST("Small Student<br/>SFT or LoRA")
    ST --> Q("4-bit Quantize<br/>& Serve fast")
```

Notice why **rejection sampling** is the secret ingredient: without filtering teacher errors via unit tests, schema validators, or cross-checking, your student dutifully learns the teacher's mistakes! This exact teacher-trace filtering technique is how small `7B–14B` reasoning models match frontier models from just a year earlier.

````worked
title: Calculating the ROI of distilling a 10M-call classifier/extractor

### Problem
A batch pipeline runs `10,000,000` invoice extractions/month on a frontier model costing `$2.00 / 1M` input tokens (`1,200` tokens/call incl. prompt & few-shot examples) and `$8.00 / 1M` output tokens (`150` tokens/call). Distilling into an 8B LoRA student cuts prompt instructions to `300` tokens and runs on a self-hosted 4-bit GPU or `$0.15 / $0.60` fast-tier model. Compare monthly cost.

### Given
$N = 10^7$ calls/month; Teacher: $1,200$ in (`$2/1M`), $150$ out (`$8/1M`). Student: $300$ in (`$0.15/1M`), $150$ out (`$0.60/1M`).

### Find
Monthly spend before and after distillation + engineering threshold.

### Step: Teacher monthly spend
$$\text{In} = 10 \times 1200 \times \$2 = \$24,000, \quad \text{Out} = 10 \times 150 \times \$8 = \$12,000 \implies \$36,000/\text{mo}.$$

### Step: Distilled student spend (prompt compressed 4× + cheaper weights)
$$\text{In} = 10 \times 300 \times \$0.15 = \$450, \quad \text{Out} = 10 \times 150 \times \$0.60 = \$900 \implies \$1,350/\text{mo}.$$

### Answer
Monthly inference spend drops from **$36,000** to **$1,350** (**96.2% savings**), paying back one-time teacher labeling (`~$50`) + GPU training (`~$30`) within hours.

### Takeaway
Only pay the engineering cost of distillation and fine-tuning once you have high volume (`>100K–1M` calls/mo), stable requirements, and a locked golden eval that proves the student matches teacher accuracy.
````

````challenge
title: Should this team fine-tune right now?
kind: Architecture triage

### Prompt
A healthcare support team complains their RAG bot quotes outdated copay limits from last year and sounds slightly too formal. They want to scrape 1,200 old support emails and fine-tune Llama 3 8B on Friday to "update the bot's policy knowledge and fix the tone." Critique this plan.

### Hint
Separate the *mutable facts problem* (outdated copay limits) from the *style problem* (tone), and check what stale emails actually teach a model!

### Solution
1. **Fine-tuning will fail the facts goal:** Training on last year's 1,200 tickets bakes *old* copays deeper into weights without making updates easy next month. Copay numbers belong strictly in **RAG chunks + metadata filtering**.
2. **Fix the tone with prompts first:** Changing formality from "too stiff" to "warm & concise" takes 3 lines in the system prompt + 2 few-shot replies—zero training required.
3. **Only consider LoRA/distillation later** once RAG retrieval hits >95% recall on fresh docs and scale justifies compressing prompts onto an 8B model.
````

## Common pitfalls

| Symptom | Root cause | Fix |
|---|---|---|
| Fine-tuned model forgets general instructions | Learning rate too high or zero general-chat replay mix | Lower LR (`1e-4`–`2e-4` for LoRA), mix `10–20%` general instruction pairs |
| QLoRA hurts math/coding quality | LoRA placed only on `q_proj/v_proj` | Add `k_proj, o_proj` + MLP (`gate/up/down`) linear projections |
| Quantized model outputs garbage on edge prompts | Activation outliers crushed by naive `INT4` scaling | Switch to `AWQ`, `GPTQ`, or `Q4_K_M`/`Q5_K_M` with calibration set |
| Distilled student inherits subtle edge-case errors | Trained on unfiltered teacher generations | Add deterministic test/schema/judge rejection sampling before SFT |
| Fine-tuning fails to teach private rapidly changing catalog | Weights are slow, non-exact knowledge storage | Move changing facts into RAG or tool calls |

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Your company updates product pricing weekly and needs accurate citations in customer replies. Should you solve this with RAG or fine-tuning?",
      "options": ["Fine-tune weights weekly on new PDFs", "Use RAG over versioned documents with citations; reserve fine-tuning for style or routing efficiency", "Increase LoRA rank to `r = 256`", "Apply INT4 quantization"],
      "answer": 1,
      "why": "Weights update slowly and don't cite sources natively; RAG handles mutable facts cleanly by swapping indexed chunks."
    },
    {
      "q": "On a fixed 24 GB GPU budget, which usually delivers higher accuracy for complex reasoning?",
      "options": ["An FP16 8B model (`~16 GB` weights)", "A 4-bit AWQ/Q4 32B model (`~18 GB` weights)", "An INT1 binary 7B model", "Raising temperature on a 1B model"],
      "answer": 1,
      "why": "Parameter scale dominates low-bit quantization loss down to 4 bits — a well-quantized 32B model comfortably outperforms a full-precision 8B model."
    },
    {
      "q": "Why do modern QLoRA recipes adapt MLP layers (`gate_proj`, `up_proj`, `down_proj`) alongside attention (`q, k, v, o`)?",
      "options": ["MLP layers hold most of the network's transformation capacity and adapting all linear layers matches full fine-tuning much more closely", "Attention layers cannot use gradients", "MLP quantization forces `B = 1`", "It disables gradient checkpointing"],
      "answer": 0,
      "why": "While attention mixes context across positions, the MLP blocks carry most capacity for behavioral and domain adaptation at minimal extra LoRA parameter cost."
    },
    {
      "q": "What makes **rejection sampling** critical in black-box synthetic distillation from a frontier teacher to a small student?",
      "options": ["It cuts GPU VRAM usage during decoding", "It filters out incorrect or invalid teacher outputs using tests/validators so the student only trains on verified traces", "It converts weights into INT8 automatically", "It removes the need for an evaluation set"],
      "answer": 1,
      "why": "Even strong teachers make mistakes on ~5–20% of hard prompts; filtering with verifiers stops errors from poisoning student training."
    }
  ]
}
```

## Wrapping up

Treat model weights as the **last optimization step**, not the first hammer. Start with prompts, few-shot examples, and RAG; move to **QLoRA** only when golden evals prove behavior/format gaps remain; shrink serving VRAM with **FP8/AWQ/GGUF quantization**; and use **verified distillation** once volume turns frontier API bills into your top engineering lever.

Next: inspect the original low-rank derivation in [our LoRA paper breakdown](../papers/lora-low-rank-adaptation.md), or benchmark your model's serving budget with [LLM Inference Internals](../tutorials/llm-inference-internals.md).
