# GATE DA: Machine Learning Notes

**Machine Learning (ML)** teaches a computer to learn predictive rules directly from examples rather than following hand-written `if/else` instructions. Each example has input measurements called **features** (`x`) and, when known, a target answer called a **label** (`y`).

Machine Learning carries about **11 marks** directly in GATE DA, and its mechanics leak into probability, linear algebra, and Python questions too. This note covers model families, the **bias-variance trade-off**, leak-free validation, and evaluation metrics.

```callout
**In one sentence:** a model is only as useful as the question its metric actually answers — 90% accuracy on a skewed dataset can still be completely useless.
```

## Fundamentals: supervised, unsupervised, and hyperparameters

ML problems split into two broad modes depending on whether training data includes answer labels `y`:

- **Supervised learning** trains on `(x, y)` pairs to predict continuous numbers (**regression**) or discrete categories (**classification**).
- **Unsupervised learning** works on unlabeled `x` alone to discover natural groups (**clustering**) or compress correlated columns (**dimensionality reduction**).

During training, a model adjusts internal **parameters** (weights `w`, bias `b`) automatically from data. Before training starts, you choose **hyperparameters**—configuration knobs like regularization strength or tree depth that control model flexibility.

## The core model families

| Family | Examples | Plain-English GATE cue |
| --- | --- | --- |
| **Supervised regression** | Linear regression, polynomial regression | Predict a continuous number (price, temperature) |
| **Supervised classification** | Logistic regression, SVM, decision trees, `k`-NN, Naive Bayes | Predict a class label (spam/not spam) |
| **Unsupervised clustering** | `k`-means, hierarchical clustering | No labels; group similar points together |
| **Dimensionality reduction** | **PCA (Principal Component Analysis)** | Compress correlated features while keeping top variance directions |
| **Ensembles** | **Bagging** (Random Forests), **Boosting** | Combine many weak learners to slash variance or bias |

Here is how the three most-tested GATE equations work in plain terms:

- **Linear regression** fits a line or plane `ŷ = wᵀx + b` by minimizing the sum of squared errors `∑(yᵢ − ŷᵢ)²` (solved directly via normal equations `(XᵀX)⁻¹Xᵀy` when invertible, or via gradient descent). Adding **Ridge (`L₂`)** regularization penalizes `wᵀw` to shrink all weights smoothly; adding **Lasso (`L₁`)** penalizes `∑|wⱼ|` and drives weak weights to exact `0`, performing automatic feature selection.
- **Logistic regression** turns a linear score into a probability between `0` and `1` using the sigmoid curve `P(y = 1 | x) = 1 / (1 + e⁻⁽ʷᵀˣ⁺ᵇ⁾)`, trained by minimizing **binary cross-entropy (log loss)**.
- **SVM (Support Vector Machine)** finds the separating boundary with the widest **margin** (buffer street `2 / ‖w‖`) between classes. A **soft-margin SVM** allows a few points inside or across the margin using slack penalties controlled by hyperparameter `C` (larger `C` punishes mistakes more strictly, shrinking the margin and raising overfitting risk).
- **`k`-means clustering** splits points into `k` groups by repeating two steps—assign each point to its nearest cluster center (**centroid**), then move each centroid to the average of its assigned points—which assumes round clusters and depends on feature scaling and smart initialization (`k-means++`).

```callout exam-trap
**Classic GATE trap:** feature scaling matters for distance- and norm-based models (`k`-NN, SVM, PCA, `k`-means, Ridge/Lasso), because a feature in millimetres (`0–10,000`) overpowers one in metres (`0–10`). Decision trees and random forests are invariant to monotone scaling of individual features!
```

## Bias, variance, and overfitting

Any model's expected test error breaks down into three parts: **Bias² + Variance + Irreducible Noise**. **Bias** is error from overly rigid assumptions (a straight line trying to fit a curve), while **Variance** is error from being overly sensitive to noise in a specific training sample.

| Symptom | Likely diagnosis | Typical fix |
| --- | --- | --- |
| High train error, high test error | **Underfitting** (high bias) | Richer model, better features, reduce regularization |
| Low train error, high test error | **Overfitting** (high variance) | More data, **regularization** (`L₁`/`L₂`), prune trees, dropout |
| Train and test error both low | Good fit | Confirm once on a fresh held-out split |
| Strong CV score, weak deployment | **Data leakage** or distribution shift | Audit feature timestamps and split isolation |

Increasing model complexity lowers bias but raises variance—the **bias-variance trade-off**.

## Validation discipline and avoiding data leakage

**Data leakage** happens when information from the validation or test set sneaks into training, producing fake high scores that collapse on real data. Follow this strict pipeline order:

```mermaid
graph TD
    R[/"Raw Dataset"/] --> SP("Split Train / Test<br/>BEFORE touching values")
    SP --> TR["Training Set<br/>(and k-fold CV)"]
    SP --> TE["Held-Out Test Set<br/>(lock away)"]
    TR --> FIT("Fit Scalers, Imputers,<br/>and Model on Train Only")
    FIT --> TUN("Pick Hyperparameters<br/>via Stratified CV")
    TUN --> EV[/"Evaluate Once on Test<br/>With Task Metric"/]
    TE --> EV
```

Keep five validation habits automatic:

- Split into training, validation, and test sets **before** computing means, scalers, or encoders.
- Fit `StandardScaler`, imputers, and feature selectors strictly inside each training fold.
- Use **`k`-fold cross-validation (CV)** when data is small (train on `k − 1` folds, validate on the remaining fold, repeat `k` times).
- Use **stratified splits** on imbalanced labels so every fold keeps the same positive-class ratio.
- Evaluate on the test set **once** at the very end—never tune hyperparameters against test scores.

```callout
**Leakage test:** if a column would not exist at real prediction time, delete it. A post-event timestamp or outcome-derived note is a classic GATE trap.
```

## Choosing the right evaluation metric

Classification errors live in a **confusion matrix** with four counts: **TP** (True Positives: real positives caught), **FP** (False Positives: false alarms), **TN** (True Negatives: real negatives cleared), and **FN** (False Negatives: missed positives).

From those four counts come the exam-critical formulas:

- `Accuracy = (TP + TN) / (TP + TN + FP + FN)` — overall fraction correct.
- `Precision = TP / (TP + FP)` — out of everything flagged positive, how many truly are positive.
- `Recall = TP / (TP + FN)` — out of all real positives, how many the model caught.
- `F1 = 2 × Precision × Recall / (Precision + Recall)` — harmonic mean balancing Precision and Recall.

When choosing a metric for ranking probabilities across thresholds:

- **ROC-AUC** (Receiver Operating Characteristic – Area Under Curve) plots True Positive Rate vs False Positive Rate across all cutoffs—measuring overall ranking separation.
- **PR-AUC** (Precision–Recall Area Under Curve) plots Precision vs Recall across cutoffs—far more honest when positives are rare (`< 5%`), because true negatives `TN` do not inflate it.
- For regression: **MAE** (Mean Absolute Error) treats all errors linearly, **RMSE** (Root Mean Squared Error) penalizes large outlier mistakes heavily, and **`R²`** measures the share of target variance explained.

| Problem type | Metric to reach for | Why |
| --- | --- | --- |
| Balanced classification | Accuracy | Simple and directly interpretable |
| Imbalanced classification | Precision, Recall, `F1`, PR-AUC | Accuracy hides missed rare positives |
| Ranking / threshold-free separation | ROC-AUC | Summarizes ordering quality across all cutoffs |
| Regression | MAE, RMSE, `R²` | Matches outlier sensitivity and explained variance |
| Calibrated probabilities | **Log loss** (cross-entropy) | Punishes confident wrong predictions heavily |

## Trade-offs: choosing models and penalties

| Choice | When to use it | When to skip or switch |
| --- | --- | --- |
| **Lasso (`L₁`)** vs **Ridge (`L₂`)** | Use `L₁` to zero out useless features (sparse model) | Use `L₂` when many correlated features all contribute small signal |
| **Linear/SVM** vs **Decision Trees** | Use linear/SVM after scaling when boundaries are smooth or high-dimensional | Use trees/Random Forests for mixed unscaled features and non-linear interactions |
| **ROC-AUC** vs **PR-AUC** | Use ROC-AUC when both classes matter symmetrically | Use PR-AUC when positives are rare and false alarms are costly |
| **Bagging** vs **Boosting** | Use Bagging (Random Forest) to cut variance on noisy deep trees | Use Boosting (Gradient Boosting) to cut bias, watching carefully for overfitting |

## Common pitfalls

- Reporting **accuracy** when 90% of examples belong to one majority class.
- Mixing up rows and columns of a confusion matrix (swapping predicted vs actual labels flips Precision and Recall).
- Fitting `StandardScaler` on the full dataset before splitting train and test (**data leakage**).
- Tuning hyperparameters directly on the held-out test set.
- Assuming a high ROC-AUC guarantees low false alarms on a `0.5%`-prevalence positive class—check PR-AUC instead.

## Worked example

````worked
title: When 90% accuracy is a failing grade

### Problem
A fraud model is tested on 100 transactions: 90 legitimate and 10 fraudulent. It predicts “legitimate” for every case. Is the model ready?

### Given
$TP=0$, $FP=0$, $TN=90$, $FN=10$.

### Find
Accuracy, precision, recall and F1.

### Step: Accuracy hides the imbalance
$$\text{accuracy}=\frac{TP+TN}{100}=\frac{90}{100}=0.90.$$

### Step: The positive class is never found
$$\text{precision}=\frac{TP}{TP+FP}=0,\qquad \text{recall}=\frac{TP}{TP+FN}=0.$$

### Step: F1 collapses as well
$$F1=\frac{2PR}{P+R}=0,$$ because both $P$ and $R$ are zero.

### Answer
Accuracy $0.90$, but precision, recall and F1 are all $0$ — not ready.

### Takeaway
The model learned the majority class and nothing else. On skewed data, recall and F1 reveal what accuracy conceals.
````

````challenge
title: GATE numerical: Soft-margin SVM & regularization $C$
kind: Exam-style check

### Prompt
A linear soft-margin SVM is trained on a noisy 2D binary dataset where 3 outlier points sit slightly inside the margin. What happens to the **margin width** and **training/test variance** when the hyperparameter $C$ is increased from `0.1` to `1000`?

### Hint
In the SVM objective $\frac{1}{2}\|w\|^2 + C \sum_i \xi_i$, larger $C$ penalizes slack variables $\xi_i$ heavily!

### Solution
Raising $C$ from `0.1` to `1000` imposes a `10,000×` higher penalty on margin violations ($\xi_i$), forcing the hyperplane to classify those 3 noisy points cleanly. Result: the geometric margin **shrinks** ($\|w\|$ increases), **training error decreases** (lower bias), and **variance/overfitting risk rises** on unseen test points.
````

## Practice questions

```quiz
{
  "questions": [
    {
      "q": "A decision tree reaches $99\\%$ training accuracy but only $64\\%$ test accuracy. Which diagnosis and fix fit best?",
      "options": ["High bias (underfitting) — increase tree depth", "High variance (overfitting) — prune the tree, gather more data, or regularise", "Perfect fit — tune threshold on the test set", "Insufficient capacity — remove regularisation"],
      "answer": 1,
      "why": "A large gap between low training error and high test error signals high variance / overfitting; pruning, limiting depth, or adding regularisation reduces variance."
    },
    {
      "q": "Which step introduces data leakage in an ML pipeline?",
      "options": ["Fitting `StandardScaler` on all rows before running train/test split", "Fitting `StandardScaler` inside each training fold only", "Evaluating final metrics once on the held-out test split", "Using stratified k-fold CV on imbalanced labels"],
      "answer": 0,
      "why": "Computing global mean and standard deviation across the whole dataset leaks test-set distribution information into training features."
    },
    {
      "q": "A classifier produces $TP=20$, $FP=5$, $FN=5$, $TN=70$. What is its $F_1$ score?",
      "options": ["$0.20$", "$0.75$", "$0.80$", "$0.90$"],
      "answer": 2,
      "why": "Precision $= 20/(20+5)=0.80$, Recall $= 20/(20+5)=0.80$, and the harmonic mean $F_1 = 2(0.80)(0.80)/(0.80+0.80)=0.80$."
    },
    {
      "q": "For detecting a $0.5\\%$-prevalence positive event, which metric most faithfully exposes too many false alarms?",
      "options": ["Accuracy", "PR-AUC (Precision–Recall AUC)", "R²", "Training loss"],
      "answer": 1,
      "why": "Because true negatives dominate accuracy and can keep ROC false-positive rates low, Precision–Recall AUC focuses directly on positive predictions and missed positives."
    }
  ]
}
```

## Glossary

- **Bias** — error caused by overly rigid or simplistic model assumptions.
- **Variance** — error caused by high sensitivity to noise in the training sample.
- **Regularisation** — penalty added to model weights (such as `L₁` or `L₂`) to prevent overfitting.
- **Stratified split** — train/validation split that keeps class proportions equal across every fold.
- **`R²`** — fraction of target variance explained by a regression model.

## Wrapping up

Whenever you read a GATE ML question, ask three questions in order: what type of output is being predicted, which metric matches the cost of mistakes, and whether any test information leaked into training. Most wrong answers fail at one of those three checkpoints before any math even begins.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [Machine Learning fundamentals](../tutorials/ml-fundamentals.md)
- [Andrew Ng, Machine Learning — Stanford Online](https://www.coursera.org/learn/machine-learning)
