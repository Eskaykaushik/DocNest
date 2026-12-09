# Direct Preference Optimization (DPO)

```callout
**In one sentence:** RLHF needs a separate reward model plus finicky PPO reinforcement learning to align an assistant—DPO derives an exact mathematical equivalence showing the language model itself implicitly defines the reward, collapsing alignment into one stable binary cross-entropy loss.
```

This paper (Rafailov et al., NeurIPS 2023 Oral) radically simplified post-training alignment right after [InstructGPT (RLHF)](../papers/instructgpt-rlhf.md), making preference tuning fast, memory-light, and standard across open-weight LLMs.

## Before you read

- **The 3-stage RLHF pipeline**: SFT → separate Reward Model ($r_\phi(x, y)$) → PPO policy optimization with KL penalty ([InstructGPT paper](../papers/instructgpt-rlhf.md)).
- **Why RLHF is painful in practice**: Running PPO keeps **4 models** in VRAM simultaneously (policy, reference, critic/value, reward), involves brittle reward hacking, and tunes tricky RL hyperparameters.

## Key idea: your language model is secretly a reward model

Start from the exact RLHF objective—maximize expected reward minus a KL divergence penalty anchoring the new policy $\pi_\theta$ near the SFT reference $\pi_{\text{ref}}$:

$$\max_{\pi_\theta} \; \mathbb{E}_{x, y \sim \pi_\theta}\big[ r(x, y) \big] - \beta \, \mathbb{D}_{\text{KL}}\big[\pi_\theta(y|x) \,\|\, \pi_{\text{ref}}(y|x)\big]$$

Rafailov et al. noticed this optimization has a **closed-form optimal policy** $\pi^*$:

$$r(x, y) = \beta \log \frac{\pi^*(y|x)}{\pi_{\text{ref}}(y|x)} + \beta \log Z(x)$$

Plug that exact reparameterization of $r(x, y)$ into the **Bradley-Terry** pairwise preference formula (`chosen` $y_w$ preferred over `rejected` $y_l$), and the intractable partition function $Z(x)$ **cancels out completely**!

What remains is the **DPO loss**:

$$\mathcal{L}_{\text{DPO}}(\pi_\theta; \pi_{\text{ref}}) = -\mathbb{E}_{(x, y_w, y_l)} \left[ \log \sigma \left( \beta \log \frac{\pi_\theta(y_w|x)}{\pi_{\text{ref}}(y_w|x)} - \beta \log \frac{\pi_\theta(y_l|x)}{\pi_{\text{ref}}(y_l|x)} \right) \right]$$

```mermaid
graph LR
    P[(Preference Data<br/>prompt x, chosen y_w, rejected y_l)] --> POL(Trainable Policy π_θ)
    P --> REF(Frozen Reference π_ref)
    POL -->|log probs| D(DPO Log-Ratio Loss)
    REF -->|anchor log probs| D
    D -->|boost y_w, suppress y_l| POL
```

Intuitively, the gradient increases the log-probability margin of the **chosen** reply over the **rejected** reply (relative to the SFT anchor $\pi_{\text{ref}}$), weighted harder whenever the model currently mis-ranks them!

````worked
title: Computing DPO loss on one chosen/rejected preference pair

### Problem
Suppose $\beta = 0.1$, and for prompt $x$, the frozen reference gives $\log \pi_{\text{ref}}(y_w|x) = -20.0$, $\log \pi_{\text{ref}}(y_l|x) = -18.0$. After one update step, the policy shifts to $\log \pi_\theta(y_w|x) = -17.0$, $\log \pi_\theta(y_l|x) = -21.0$. Compute the DPO implicit reward margin and loss.

### Given
$\beta = 0.1$, chosen shift $\Delta_w = (-17.0) - (-20.0) = +3.0$, rejected shift $\Delta_l = (-21.0) - (-18.0) = -3.0$.

### Find
Implicit reward difference $\Delta \hat{r}$ and scalar DPO loss.

### Step: Compute implicit reward margin
$$\Delta \hat{r} = \beta(\Delta_w - \Delta_l) = 0.1 \times (3.0 - (-3.0)) = \mathbf{0.60}.$$

### Step: Apply binary logistic loss $-\log \sigma(\Delta \hat{r})$
$$\sigma(0.60) = \frac{1}{1 + e^{-0.60}} \approx 0.6457 \implies \mathcal{L}_{\text{DPO}} = -\log(0.6457) \approx \mathbf{0.437}.$$

### Answer
Reward margin = **`+0.60`**, loss = **`0.437`** (notice that if the model swapped preferences to `-0.60`, loss jumps to **`1.037`** and drives a stronger corrective gradient).

### Takeaway
Because `chosen` and `rejected` log-probabilities enter as ratios against $\pi_{\text{ref}}$, the frozen anchor stops the model from collapsing into degenerate short or repetitive text.
````

## Code: DPO loss in ~12 lines of PyTorch

```python
import torch
import torch.nn.functional as F

def dpo_loss(policy_chosen_logps, policy_rejected_logps, ref_chosen_logps, ref_rejected_logps, beta: float = 0.1):
    # Log-probability ratios against frozen SFT reference π_ref
    pi_logratios = policy_chosen_logps - policy_rejected_logps
    ref_logratios = ref_chosen_logps - ref_rejected_logps

    logits = beta * (pi_logratios - ref_logratios)
    return -F.logsigmoid(logits).mean()
```

## Results & limitations

- **Matches or beats PPO** on Anthropic HH dialogue, summarization (TL;DR), and sentiment steering with dramatically less tuning and zero separate reward model.
- **No online exploration**: Vanilla offline DPO trains strictly on static preference pairs $(x, y_w, y_l)$, whereas online PPO / GRPO explores fresh model completions and discovers sharper reasoning paths (later addressed by iterative/online DPO).

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "What key component of traditional InstructGPT RLHF does DPO eliminate completely?",
      "options": ["The SFT starting checkpoint", "Training an explicit separate reward model and running an unstable PPO RL loop", "Tokenization", "Human preference data"],
      "answer": 1,
      "why": "By reparameterizing the reward analytically in terms of $\\pi_\\theta / \\pi_{\\text{ref}}$, DPO directly optimizes policy weights with a simple supervised-style loss."
    },
    {
      "q": "Why does DPO still require keeping a frozen copy of the SFT reference policy $\\pi_{\\text{ref}}$?",
      "options": ["To tokenize prompts faster", "To anchor the KL penalty inside the log-ratio so weights don't collapse or exploit unnatural completions", "To convert logits to FP8", "Only for multi-turn chat"],
      "answer": 1,
      "why": "Measuring $\\log(\\pi_\\theta / \\pi_{\\text{ref}})$ enforces proximity to the pretrained/SFT distribution just like the PPO KL penalty."
    },
    {
      "q": "In DPO, what happens when the model already scores the rejected reply higher than the chosen reply?",
      "options": ["Gradients drop to zero", "The gradient weight increases so the optimizer pushes up $y_w$ and pushes down $y_l$ more strongly", "Beta flips sign automatically", "Training halts early"],
      "answer": 1,
      "why": "The derivative of $-\\log\\sigma(\\Delta\\hat{r})$ puts larger weight on mis-ordered pairs where $\\Delta\\hat{r} < 0$."
    }
  ]
}
```

## Read further

- Our paper: [InstructGPT: RLHF](../papers/instructgpt-rlhf.md)
- Our tutorial: [Adapting & Compressing Models](../tutorials/adapting-and-compressing-models.md)
- Paper: [arXiv:2305.18290](https://arxiv.org/abs/2305.18290)
- Code: [eric-mitchell/direct-preference-optimization](https://github.com/eric-mitchell/direct-preference-optimization)

## Cite this

```text
@inproceedings{rafailov2023dpo,
  title     = {Direct Preference Optimization: Your Language Model is Secretly a Reward Model},
  author    = {Rafailov, Rafael and Sharma, Archit and Mitchell, Eric and Ermon, Stefano and Manning, Christopher D. and Finn, Chelsea},
  booktitle = {Advances in Neural Information Processing Systems},
  year      = {2023}
}
```
