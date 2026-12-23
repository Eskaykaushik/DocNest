# GATE DA: Probability & Statistics Notes

**Probability** measures how likely an uncertain outcome is on a scale from `0` (impossible) to `1` (certain). **Statistics** works in the opposite direction: it takes observed data samples and infers patterns, averages, or claims about the wider world.

Together they carry roughly **16 marks** in the GATE DA (Data Science and Artificial Intelligence) paper and show up again inside machine learning questions. This note turns those ideas into clean rules for **MCQ** (Multiple Choice), **MSQ** (Multiple Select), and **NAT** (Numerical Answer Type) questions.

```callout
**In one sentence:** a GATE probability question usually asks you to name the experiment, pick the right model, and apply one rule cleanly — not to do heroic algebra.
```

## Start with the core vocabulary

Every probability problem starts with a **random experiment** (a repeatable process with an uncertain result, like tossing a coin or testing a chip). We describe outcomes using these building blocks:

| Term | Plain-English meaning | GATE cue |
| --- | --- | --- |
| Sample space `S` | The set of all possible outcomes | "A die is rolled twice" → 36 ordered pairs |
| Event `A` | A subset of outcomes from `S` | "At least one six" is a set of pairs |
| Marginal `P(A)` | Probability of `A` occurring on its own | Ignore any other variable |
| Joint `P(A, B)` | Probability that **both** `A` and `B` occur | Look for the word "and" |
| Conditional `P(A\|B)` | Probability of `A` **assuming** `B` already occurred | Look for "given", "if", or "known" |
| Independent | Knowing `B` does not change `A`: `P(A, B) = P(A)P(B)` | Product rule applies directly |
| Mutually exclusive | `A` and `B` cannot happen together: `P(A, B) = 0` | Addition rule simplifies to `P(A) + P(B)` |

The most common trap is treating **mutually exclusive** and **independent** as synonyms. In practice they are opposites: if two non-zero-probability events cannot happen together, knowing one occurred guarantees the other did not, so they are **dependent**.

## Bayes' theorem: updating beliefs with evidence

**Bayes' theorem** is the rule for flipping a conditional probability: when you know how accurate a test is (`P(evidence | cause)`), it lets you compute how likely the underlying cause is given a test result (`P(cause | evidence)`).

```mermaid
graph TD
    P["Prior Belief<br/>P(A)"] --> D["Evidence Total<br/>P(B) = P(B|A)P(A) + P(B|A')P(A')"]
    L["Likelihood<br/>P(B|A)"] --> D
    D --> U("Bayes Update<br/>P(A|B) = P(B|A)P(A) / P(B)")
    U --> R[/"Posterior<br/>P(A|B)"/]
```

The formula is:

`P(A|B) = P(B|A) P(A) / P(B)`

When event `B` can happen through more than one route (for example, a positive test from a sick person or a false alarm from a healthy person), expand the denominator using the **law of total probability**:

`P(B) = P(B|A)P(A) + P(B|Aᶜ)P(Aᶜ)`

Before reading the example below, note two medical-testing terms that GATE frequently uses:

- **Sensitivity** (true positive rate): `P(+ | condition present)` — how often the test catches a real case.
- **Specificity** (true negative rate): `P(− | condition absent)` — how often the test clears a healthy case, so the false-alarm rate is `1 − Specificity`.

### Worked template: base rates beat test accuracy

Suppose a disease affects `1%` of a population (`P(D) = 0.01`). A screening test has `99%` sensitivity (`P(+|D) = 0.99`) and `95%` specificity (`P(+|Dᶜ) = 1 − 0.95 = 0.05`).

- Total positive rate: `P(+) = 0.99 × 0.01 + 0.05 × 0.99 = 0.0594`
- Updated probability: `P(D|+) = (0.99 × 0.01) / 0.0594 ≈ 0.167`

Even with a `99%`-sensitive test, a positive result means only a 1-in-6 chance of disease because healthy people (`99%`) far outnumber sick people (`1%`). Always check the **base rate** `P(D)` first.

## Random variables, distributions, and moments

A **random variable** (`X`) maps every outcome of an experiment to a number—for example, counting heads in 10 coin flips. A **probability distribution** describes how the total probability of `1` spreads across all values `X` can take:

- Discrete variables (counted integers) use a **PMF (Probability Mass Function)**, `p(x) = P(X = x)`.
- Continuous variables (measurements like height or wait time) use a **PDF (Probability Density Function)**, where probability equals area under the curve.
- Both share the **CDF (Cumulative Distribution Function)**, `F(x) = P(X ≤ x)`.

| Distribution | When to use it | Key parameters |
| --- | --- | --- |
| Bernoulli | One single yes/no trial | Success probability `p` |
| Binomial | Count of successes in `n` **independent** yes/no trials | `n`, `p` |
| Poisson | Count of rare events in a fixed time or space window | Average rate `λ` |
| Uniform | Every value in an interval `[a, b]` is equally likely | Endpoints `a`, `b` |
| Exponential | Waiting time until the next Poisson event | Rate `λ` |
| Normal (Gaussian) | Sums or averages of many small independent effects | Mean `μ`, variance `σ²` |

To summarize a distribution without listing every number, we compute **moments**—numerical summaries of its center, spread, and shape. The two most tested moments are the **expectation** `E[X]` (the probability-weighted average, or first moment) and **variance** `Var(X)` (average squared distance from the mean, measuring spread):

- **Linearity of expectation**: `E[aX + b] = aE[X] + b` (always holds, even if variables are dependent).
- **Scaling variance**: `Var(aX + b) = a²Var(X)` (shifting by `+b` moves the curve without stretching its spread).
- **Adding variances**: `Var(X + Y) = Var(X) + Var(Y)` holds **only** when `X` and `Y` are uncorrelated.
- **Covariance** `Cov(X, Y) = E[XY] − E[X]E[Y]` checks whether `X` and `Y` move together linearly.
- **Correlation** `Corr(X, Y) = Cov(X, Y) / (σ_X σ_Y)` scales covariance onto `[−1, +1]` so units cancel out.

## Estimation and hypothesis testing

Because we rarely observe an entire population, statistics estimates population values from a sample of size `n`. The **standard error** (`σ / √n`) measures how much a sample mean fluctuates from sample to sample—smaller than the raw data spread `σ` as `n` grows.

A **confidence interval** gives a range of plausible values around the sample mean `x̄`. For a large sample (or known `σ`), a `95%` confidence interval is roughly `x̄ ± 1.96 × (σ / √n)`.

**Hypothesis testing** turns sample data into a formal yes-or-no evidence check around two competing claims:

- **Null hypothesis (`H0`)**: the default "no effect" or "no difference" baseline.
- **Alternative hypothesis (`H1`)**: the claim you are testing for evidence of.
- **p-value**: the probability of observing data at least as extreme as yours *if `H0` were actually true*.
- **Significance level (`α`)**: your pre-chosen cutoff (often `0.05`) for deciding that a result is too unlikely under `H0`.

Follow this 5-step decision trace:

1. State `H0` and `H1` in terms of a population parameter (such as `μ`).
2. Pick the test statistic (`Z`, `t`, `χ²`, or `F`) and its distribution assuming `H0` is true.
3. Compute the test statistic from your sample.
4. Compare it with the critical threshold, or compare the `p`-value against `α`.
5. Conclude **"reject `H0`"** (if `p < α`) or **"fail to reject `H0`"**—never say "accept `H0`".

```callout
**Wording matters:** "fail to reject" means the sample lacked strong enough evidence against `H0`. In an MSQ, any option claiming a large p-value "proves H0 is true" is wrong.
```

## Regression and correlation

**Simple linear regression** fits a straight line `y = β0 + β1x + ε` to predict a target `y` from an input `x`, where `ε` is unexplained random error. The fitted slope is `β1 = Cov(x, y) / Var(x)`, and **`R²` (coefficient of determination)** reports the fraction of `y`'s total variance explained by the line.

Remember that correlation only measures *linear* association. Two variables can have zero correlation (`Cov(X, Y) = 0`) and still be strongly dependent—for example, `Y = X²` centered around zero.

## Trade-offs and when to use each tool

| Choice | Use when | Avoid when |
| --- | --- | --- |
| **Binomial** vs **Hypergeometric** | Use Binomial when draws are independent or **with replacement** | Use Hypergeometric when sampling **without replacement** from a small finite batch |
| **Poisson** vs **Binomial** | Use Poisson when `n` is huge, `p` is tiny, and only average count `λ = np` is fixed | Use Binomial when `n` is small and exact trial count matters |
| **Confidence interval** vs **p-value** | Use a CI when you need the **magnitude and uncertainty** of an effect | A p-value alone tells you surprise under `H0`, not practical size |
| **Z-statistic** vs **t-statistic** | Use `Z` when population `σ` is known or `n` is large | Use `t` when `σ` is unknown and sample size `n` is small (heavy tails) |

## Common pitfalls

- Using `P(A, B) = P(A)P(B)` before checking whether `A` and `B` are actually independent.
- Using Binomial when sampling without replacement changes the odds after every draw—that is Hypergeometric.
- Forgetting that `+b` inside `Var(aX + b)` drops out while `a` gets squared (`a²`).
- Rounding a NAT answer to two decimals early when the question asks for three decimals at the end.
- Treating a high p-value as proof that `H0` is true, or as `P(H0 | data)`.

## Worked example

````worked
title: Is a flagged message really spam?

### Problem
A spam filter flags about 5% of legitimate mail and catches 90% of spam. Only 2% of incoming mail is spam. What is the probability that a flagged message is actually spam?

### Given
$P(S)=0.02$, $P(F\mid S)=0.90$, and $P(F\mid\bar{S})=0.05$.

### Find
$P(S\mid F)$.

### Step: Account for every way a flag can happen
$$P(F)=P(F\mid S)P(S)+P(F\mid\bar{S})P(\bar{S})=0.90(0.02)+0.05(0.98)=0.067.$$

### Step: Apply Bayes' rule
$$P(S\mid F)=\frac{P(F\mid S)P(S)}{P(F)}=\frac{0.018}{0.067}\approx0.2687.$$

### Answer
About $27\%$. A filter that catches 90% of spam still flags mostly legitimate mail because spam is rare.

### Takeaway
The base rate sits in the denominator. Write $P(F)$ out in full before reaching for the Bayes formula.
````

## Practice questions

```quiz
{
  "questions": [
    {
      "q": "Events $A$ and $B$ have $P(A)=0.4$, $P(B)=0.5$, and are mutually exclusive. Which statement is true?",
      "options": ["$A$ and $B$ are independent", "$P(A\\cup B)=0.70$", "$P(A\\cap B)=0.20$", "$A$ and $B$ are dependent because knowing $A$ occurred makes $B$ impossible"],
      "answer": 3,
      "why": "Mutually exclusive means $P(A\\cap B)=0$. For independence we would need $P(A\\cap B)=P(A)P(B)=0.20\\ne 0$, so mutually exclusive non-zero events are always dependent."
    },
    {
      "q": "If random variable $X$ has mean $3$ and variance $4$, what is $\\text{Var}(2X - 5)$?",
      "options": ["$3$", "$8$", "$11$", "$16$"],
      "answer": 3,
      "why": "Using $\\text{Var}(aX+b)=a^2\\text{Var}(X)$, adding $-5$ changes nothing and $a=2$ scales variance by $2^2=4$, giving $4\\times 4=16$."
    },
    {
      "q": "A defect affects $2\\%$ of chips. An inspection test catches $90\\%$ of bad chips ($P(+\\mid D)=0.90$) and falsely flags $10\\%$ of good chips ($P(+\\mid \\bar{D})=0.10$). Roughly what is $P(D\\mid +)$?",
      "options": ["$0.155$", "$0.500$", "$0.818$", "$0.900$"],
      "answer": 0,
      "why": "$P(+)=0.90(0.02)+0.10(0.98)=0.018+0.098=0.116$, so $P(D\\mid +)=0.018/0.116\\approx 0.155$."
    },
    {
      "q": "A hypothesis test at $\\alpha=0.05$ returns a $p$-value of $0.42$. What is the correct conclusion?",
      "options": ["Accept $H_0$ as proven true", "Reject $H_0$ in favour of $H_1$", "Fail to reject $H_0$ due to insufficient evidence", "The probability that $H_0$ is true is $0.42$"],
      "answer": 2,
      "why": "Since $p=0.42 \\ge 0.05$, we fail to reject $H_0$. A $p$-value assumes $H_0$ holds; it neither proves $H_0$ nor equals $P(H_0\\mid \\text{data})$."
    }
  ]
}
```

## Glossary

- **CDF** — cumulative distribution function, `F(x) = P(X ≤ x)`.
- **PMF / PDF** — probability mass function for discrete variables; probability density function for continuous ones.
- **Moments** — summary measures of a distribution's shape, led by expectation (1st) and variance (2nd central).
- **Sensitivity** — `P(positive | condition present)`, the true positive rate.
- **Specificity** — `P(negative | condition absent)`, the true negative rate.
- **Standard error** — standard deviation of a sampling statistic (`σ / √n`), not of the raw data.

## Wrapping up

Practise in this order: Bayes' theorem, distributions, moments, confidence intervals, and hypothesis tests. Write the random experiment in one plain sentence before touching any formula—most wrong GATE answers come from picking the wrong model rather than making arithmetic mistakes. The same base-rate discipline pays off in [General Aptitude](../tutorials/gate-da-general-aptitude.md) percentage problems.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [Probability and Statistics — NPTEL](https://nptel.ac.in/courses/111107137)
- [Sheldon Ross, *A First Course in Probability*](https://www.pearson.com/en-us/subject-catalog/p/a-first-course-in-probability/P200000003277)
