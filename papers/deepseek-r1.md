# DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning

```callout
**In one sentence:** pure outcome-based reinforcement learning (**GRPO**, without human step-by-step reasoning traces) can teach a base LLM to self-verify, backtrack, and spend test-time thinking tokens—and those verified reasoning traces can then be **distilled** straight into tiny `7B–32B` dense models.
```

Published in January 2025 by DeepSeek-AI (`arXiv:2501.12948`), DeepSeek-R1 cracked open how test-time reasoning models ([Reasoning Models](../tutorials/reasoning-models.md)) work under the hood, pairing RL-discovered thought chains with open weights.

## Before you read

- **Chain-of-thought & RLHF**: prompting step-by-step ([Chain-of-Thought](../papers/chain-of-thought-prompting.md)) and PPO post-training ([InstructGPT](../papers/instructgpt-rlhf.md)).
- **The hidden cost of PPO**: Traditional PPO trains an entire second large LLM as a **Critic (Value Model)** to estimate per-token baselines—doubling memory overhead during RL.

## Key idea: RL-emergent reflection (`R1-Zero`) + Critic-free GRPO + Distillation

DeepSeek-AI split the story into two shocking experiments:

### 1. `DeepSeek-R1-Zero`: RL without SFT reasoning data
Starting directly from base `DeepSeek-V3-Base`, they skipped supervised reasoning demonstrations entirely and trained purely with **outcome rewards**:
- **Accuracy reward**: deterministic pass/fail on verifiable domains (compiled unit tests for coding, exact final boxed math answers).
- **Format reward**: simply require thinking inside `<think> ... </think>` before emitting the final answer.

As training progressed, the model spontaneously learned **test-time compute scaling**: response lengths grew naturally from hundreds to thousands of tokens, exhibiting **"aha moments"** (*"Wait, let me re-check step 2..."*) with zero human process supervision!

### 2. GRPO (Group Relative Policy Optimization)
To run RL stably without a giant Critic model in VRAM, **GRPO** samples a group of $G$ outputs $\{o_1, \dots, o_G\}$ for the same prompt $q$, scores each with verifiable rule-based rewards $\{r_1, \dots, r_G\}$, and uses the **group mean & std** as its advantage baseline:

$$A_i = \frac{r_i - \text{mean}(\{r_1, \dots, r_G\})}{\text{std}(\{r_1, \dots, r_G\})}$$

```mermaid
graph LR
    Q[/"Verifiable Prompt q"/] --> G("Sample Group of G<br/>Thinking Rollouts")
    G --> R("Deterministic Verifier:<br/>Math Check & Unit Tests")
    R --> A("Group-Relative Advantage<br/>No Critic Model Needed")
    A -->|"GRPO policy update"| P(("LLM Policy"))
    P -->|"filter clean traces"| D[("Distill into<br/>Qwen or Llama 7B–32B")]
```

### 3. `DeepSeek-R1`: Fixing readability & distilling to small models
Because pure `R1-Zero` occasionally mixed languages (`Chinese + English`) inside `<think>`, **DeepSeek-R1** added a tiny cold-start SFT stage (`~thousands` of clean examples) → reasoning RL (GRPO) → rejection sampling + general capabilities SFT → alignment RL. Crucially, they showed that **distilling `R1`'s curated reasoning traces via pure SFT** into small `Qwen` and `Llama` models (`7B`, `14B`, `32B`) crushed running pure RL directly on small models!

````worked
title: Computing GRPO advantage without a Value/Critic model

### Problem
For a math prompt $q$, the policy samples a group of $G = 4$ rollouts (`<think>...</think> + answer`). Deterministic checkers assign binary scores `[1.0, 0.0, 1.0, 0.0]` (`2` right, `2` wrong). Compute each rollout's GRPO advantage $A_i$.

### Given
Rewards $r = [1, 0, 1, 0]$.

### Find
Group mean $\mu$, standard deviation $\sigma$, and normalized advantage $A_i$.

### Step: Compute group mean and standard deviation
$$\mu = \frac{1 + 0 + 1 + 0}{4} = 0.5, \qquad \sigma = \sqrt{\frac{(0.5)^2 \times 4}{4}} = 0.5.$$

### Step: Normalize each rollout against its own group
- Correct rollouts ($r_i = 1$): $A_i = (1 - 0.5) / 0.5 = \mathbf{+1.0}$ (reinforced)
- Wrong rollouts ($r_i = 0$): $A_i = (0 - 0.5) / 0.5 = \mathbf{-1.0}$ (suppressed)

### Answer
Rollouts 1 & 3 receive advantage **`+1.0`**; rollouts 2 & 4 receive **`-1.0`**—zero learned Critic network required.

### Takeaway
Sampling multiple attempts for one verifiable problem gives a self-normalizing baseline that scales cleanly across math and code tasks.
````

## Code: GRPO group-relative advantage calculation

```python
import torch

def grpo_advantages(group_rewards: torch.Tensor, eps: float = 1e-6) -> torch.Tensor:
    # group_rewards: (batch_prompts, group_size)
    mean = group_rewards.mean(dim=-1, keepdim=True)
    std = group_rewards.std(dim=-1, unbiased=False, keepdim=True)
    return (group_rewards - mean) / (std + eps)
```

## Results

- **Frontier open-weight reasoning**: DeepSeek-R1 reached **`79.8%` Pass@1 on AIME 2024** and **`97.3%` on MATH-500**, matching `OpenAI o1-1217` across math and coding competitions.
- **Distillation beats small-model RL**: `DeepSeek-R1-Distill-Qwen-32B` (`72.6%` AIME 2024, `94.3%` MATH-500) vastly outperformed training pure RL directly on `Qwen-32B` (`47.0%` AIME 2024)—proving small models benefit more from imitating verified frontier thought traces than exploring from scratch.

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "How does **GRPO** reduce GPU memory overhead compared to standard **PPO** during reasoning RL?",
      "options": ["It freezes all attention weights", "It drops the separate Critic/Value model and computes advantages relative to a sampled group of outputs for the same prompt", "It skips tokenization", "It trains at temperature 0"],
      "answer": 1,
      "why": "Normalizing rewards within each prompt's sampled group replaces an entire LLM-sized value estimator."
    },
    {
      "q": "What surprised researchers about `DeepSeek-R1-Zero`, trained without human reasoning trajectories?",
      "options": ["It forgot how to output English completely", "Verifiable outcome rewards alone triggered emergent self-verification, backtracking, and longer reflection chains inside `<think>` tags", "It ran in 1 token per query", "It failed arithmetic on 2+2"],
      "answer": 1,
      "why": "Rewarding only final correctness in math/code incentivized the model to allocate more thinking tokens and check its own steps."
    },
    {
      "q": "What did DeepSeek-R1 prove about small `7B–32B` reasoning models?",
      "options": ["Pure RL from scratch beats distillation on `32B`", "SFT distillation from verified frontier R1 reasoning traces outperforms running RL directly on smaller `32B` models", "Small models cannot use `<think>` tags", "Quantization breaks CoT"],
      "answer": 1,
      "why": "Distilling strong teacher traces gives small models valid reasoning patterns immediately rather than struggling to discover them via small-model exploration."
    }
  ]
}
```

## Read further

- Our tutorial: [Reasoning Models](../tutorials/reasoning-models.md)
- Our tutorial: [Adapting & Compressing Models](../tutorials/adapting-and-compressing-models.md)
- Paper: [arXiv:2501.12948](https://arxiv.org/abs/2501.12948)
- Code: [deepseek-ai/DeepSeek-R1](https://github.com/deepseek-ai/DeepSeek-R1)

## Cite this

```text
@article{deepseek2025r1,
  title   = {DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning},
  author  = {DeepSeek-AI},
  journal = {arXiv preprint arXiv:2501.12948},
  year    = {2025}
}
```
