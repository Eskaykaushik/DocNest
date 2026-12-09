# GATE DA: Machine Learning Notes

Machine Learning carries about 11 marks in the GATE DA paper, but its ideas leak into probability, linear algebra, and programming questions too. This subject note covers the exam-facing core: model families, the bias-variance trade-off, validation, and metrics.

```callout
**In one sentence:** a model is only as good as the question its metric answers — accuracy on a skewed dataset can be 90% and completely useless.
```

## The model families

| Family | Examples | GATE cue |
| --- | --- | --- |
| Supervised regression | Linear regression, polynomial regression | Predict a number |
| Supervised classification | Logistic regression, SVM, decision trees, kNN, Naive Bayes | Predict a label |
| Unsupervised clustering | k-means, hierarchical clustering | No labels; find groups |
| Dimensionality reduction | PCA | Compress features while keeping variance |
| Ensembles | Bagging, boosting, random forests | Reduce variance or bias |

Linear regression fits $\hat{y} = w^\top x + b$ by minimizing squared residuals $\sum_i (y_i - \hat{y}_i)^2$ (exact normal equations $(X^\top X)^{-1} X^\top y$ when invertible, else gradient descent). Ridge ($L_2$) shrinks weights smoothly while keeping them non-zero; Lasso ($L_1$) drives weak weights to exact `0` for feature selection.

Logistic regression predicts probability $P(y=1 \mid x) = \sigma(w^\top x + b) = \frac{1}{1 + e^{-(w^\top x + b)}}$ and minimizes binary cross-entropy loss. Hard-margin SVMs maximize geometric margin $\frac{2}{\|w\|}$; soft-margin SVMs add hinge-loss slack controlled by $C$ (larger $C \implies$ narrower margin, lower bias, higher variance). $k$-means minimizes within-cluster sum of squares by alternating nearest-centroid assignment and mean recomputation—so it assumes convex spherical clusters and depends on feature scaling and initialization (`k-means++`).

```callout exam-trap
**Classic GATE trap:** Scaling matters for distance- and norm-based models ($k$-NN, SVM, PCA, $k$-means, Ridge/Lasso regression), because a feature measured in millimetres (`0–10,000`) dominates one in metres (`0–10`). Decision trees and random forests are invariant to monotone scaling of individual features!
```

## Bias, variance, and overfitting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| High train error, high test error | Underfitting / high bias | Richer model, better features, less regularisation |
| Low train error, high test error | Overfitting / high variance | More data, regularisation, pruning, dropout |
| Train and test error both low | Good fit | Validate on a fresh split |
| Good CV, poor production | Leakage or distribution shift | Audit feature availability and time ordering |

Expected test error decomposes into bias² + variance + irreducible noise. A more flexible model lowers bias but raises variance.

## Validation discipline

- Split into train/validation/test before fitting anything.
- Fit scalers, imputers, and feature selectors on the training fold only.
- Use k-fold cross-validation when the dataset is small.
- Use stratified splits for imbalanced classification.
- Touch the test set once, at the end.

```callout
**Leakage test:** if a feature would not be available at prediction time, delete it. A timestamp that encodes the label after the event is the classic GATE trap.
```

## Choosing a metric

| Problem | Metric to reach for | Why |
| --- | --- | --- |
| Balanced classification | Accuracy | Simple and interpretable |
| Imbalanced classification | Precision, recall, F1, PR-AUC | Accuracy hides the minority class |
| Ranking | ROC-AUC | Measures separation across thresholds |
| Regression | MAE, RMSE, R² | Different penalties for large errors |
| Probabilities | Log loss | Rewards calibrated confidence |

From a confusion matrix:

- `Precision = TP / (TP + FP)`
- `Recall = TP / (TP + FN)`
- `F1 = 2 × Precision × Recall / (Precision + Recall)`
- `Accuracy = (TP + TN) / (TP + TN + FP + FN)`

## Common pitfalls

- Reporting accuracy when 90% of cases belong to one class.
- Computing the confusion matrix with predicted and actual labels swapped.
- Standardising the whole dataset before splitting.
- Tuning hyperparameters on the test set.
- Assuming a high ROC-AUC means good performance on rare positives — check PR-AUC.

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

- **Bias** — error from overly simple assumptions.
- **Variance** — error from sensitivity to the training sample.
- **Regularisation** — penalty on complexity, such as L1 or L2.
- **Stratified split** — preserves class proportions in each fold.
- **R²** — proportion of target variance explained by the model.

## Wrapping up

When you meet an ML question, ask three things in order: what is being predicted, what metric is being optimised, and what information was available at prediction time. Most wrong answers fail at one of those three gates.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [Machine Learning fundamentals](../tutorials/ml-fundamentals.md)
- [Andrew Ng, Machine Learning — Stanford Online](https://www.coursera.org/learn/machine-learning)
