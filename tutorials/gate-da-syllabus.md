# GATE AI & Data Science: the syllabus map

**GATE** (Graduate Aptitude Test in Engineering) is India's national graduate-level entrance exam for postgraduate programs and public-sector technical roles. Its **Data Science and Artificial Intelligence** paper (code **DA**) is a dedicated exam track introduced for data and AI roles—not a renamed Computer Science (**CS**) paper.

```callout
**Short version:** study the DA syllabus, not a CS syllabus with the same keywords. A strong CS prep plan overweights operating systems, networks, and architecture; DA spends that time on probability, SQL, model evaluation, and search.
```

## What the paper tests and why its structure matters

Every GATE DA exam runs for 3 hours on a computer and adds up to **100 marks across 65 questions**. Those marks split into two sections: **15 marks** for **General Aptitude (GA)**—a common section testing language, everyday math, and logic—and **85 marks** for the **DA subject paper**.

Understanding this layout early prevents wasted study hours. Instead of guessing what to read next, you can match your weekly effort directly to how marks are distributed across the paper.

## Paper pattern at a glance

Before reading the weightage table, learn the three question formats you will face:

- **Multiple Choice Question (MCQ)** — four options with exactly one right answer; wrong guesses subtract **1/3 mark** on 1-mark questions and **2/3 mark** on 2-mark questions.
- **Multiple Select Question (MSQ)** — four options where one or more may be right; you earn credit only if you select the **exact** right set, with **zero negative marking**.
- **Numerical Answer Type (NAT)** — no options at all; you type a number using an on-screen keypad, with **zero negative marking** and a strict rounding tolerance.

| Item | Detail |
| --- | --- |
| Mode | Computer-based test |
| Duration | 3 hours |
| Total marks | 100 |
| Questions | 65 |
| General Aptitude (GA) | 15 marks |
| Subject paper (DA) | 85 marks |
| Question types | MCQ, MSQ, NAT |
| Negative marking | Applies to MCQs only |

The mix matters for exam strategy. MSQs reward thoroughness, NATs punish sloppy rounding, and MCQs make wild guessing expensive—so practise all three formats rather than drilling multiple-choice questions alone.

## How the eight blocks connect

The DA syllabus builds in layers: core mathematics and programming feed directly into machine learning, artificial intelligence, and databases.

```mermaid
graph TD
    P["Probability &<br/>Statistics (16)"] --> ML["Machine<br/>Learning (11)"]
    LA["Linear Algebra<br/>(10)"] --> ML
    CO["Calculus &<br/>Optimization (8)"] --> ML
    DSA["Programming &<br/>DSA (21)"] --> ML
    DSA --> AI["Artificial<br/>Intelligence (11)"]
    DSA --> DB["DBMS &<br/>Warehousing (8)"]
    ML --> E("100-Mark<br/>GATE DA Paper")
    AI --> E
    DB --> E
    GA["General Aptitude<br/>(15)"] --> E
```

The indicative mark split below comes from the released DA syllabus and early paper analyses. Always treat the official exam notification as the final authority for your exam year.

| Block | Indicative marks | What it really tests |
| --- | --- | --- |
| General Aptitude | 15 | Grammar, reading comprehension, arithmetic, and logical puzzles |
| Probability & Statistics | 16 | Bayes' theorem, distributions, estimation, testing, and regression |
| Programming, Data Structures & Algorithms | 21 | Python, runtime analysis, sorting, hashing, and graphs |
| Machine Learning | 11 | Model training, evaluation metrics, and overfitting control |
| Artificial Intelligence | 11 | State-space search, heuristics, formal logic, and constraints |
| Linear Algebra | 10 | Matrices, rank, eigenvalues, and vector spaces |
| Calculus & Optimization | 8 | Derivatives, curvature, extrema, and constrained optimization |
| Database Management & Warehousing | 8 | Data modelling, SQL queries, normalization, and warehouses |

Programming and probability are the two blocks you cannot defer. Together they make up roughly **37% of the paper**, and both reappear inside Machine Learning questions.

## What each block asks (plain-English guide)

### General Aptitude

Tests **verbal ability** (grammar, vocabulary, reading comprehension), **numerical ability** (percentages, ratios, speed, work), and **reasoning** (series, analogies, syllogisms). The questions are short, and the 15 marks are the easiest to protect through short daily drills.

### Probability & Statistics

Covers counting rules, **sample spaces** (sets of all possible outcomes), **Bayes' theorem** (updating probabilities after seeing new evidence), and **moments** such as **expectation** (long-run average) and **variance** (how widely outcomes spread). It also tests common probability **distributions**, **confidence intervals** (plausible ranges for an unknown value), **hypothesis testing** (deciding whether sample data supports a claim), and **linear regression** (fitting a line to predict a numeric output).

### Linear Algebra & Calculus

Linear Algebra focuses on **matrices** (grids of numbers), **vector spaces** (collections of vectors you can scale and add), **rank** (number of independent directions in a matrix), and **eigenvalues** (how much a matrix stretches special directions). Calculus & Optimization covers **derivatives** and **partial derivatives** (rates of change), **extrema** (minimum and maximum values), **gradient descent** (stepping downhill to reduce error), and **Lagrange multipliers** (optimizing a function while obeying an equality rule).

### Programming, Data Structures & Algorithms

Focuses on **Python** fundamentals, **Big-O complexity** (how runtime or memory grows as input size `n` increases), and core **data structures** (arrays, linked lists, stacks, queues, trees, **hash tables** for fast lookup, and **graphs**). It also tests sorting, searching, recursion, and classic graph traversals such as **BFS** (Breadth-First Search) and **DFS** (Depth-First Search).

### Database Management & Warehousing

Covers **ER (Entity-Relationship) models** (diagrams of real-world objects and links), **relational algebra** (formal set operations on tables), **SQL (Structured Query Language)** for querying tables, **functional dependencies** and **normalization** (splitting tables to remove duplicate data), **ACID transactions** (safe all-or-nothing database updates), and **data warehousing** (storing historical records for business analytics).

### Machine Learning

Tests **supervised learning** (learning from labeled examples for regression or classification) and **unsupervised learning** (finding clusters or compressing features via **PCA**, Principal Component Analysis). You will also be tested on the **bias-variance trade-off** (balancing underfitting against overfitting), **cross-validation** (testing on held-out folds), and metrics such as **ROC-AUC** (ranking quality across classification thresholds).

### Artificial Intelligence

Focuses on classical problem-solving rather than modern chatbots. Expect **state-space search** (exploring steps from start to goal), **heuristics** (rules of thumb estimating remaining distance), **adversarial search** (two-player game trees), **propositional and first-order logic**, and **CSPs (Constraint Satisfaction Problems)** such as scheduling or map coloring.

```callout
**Overlap with DocNest:** the [machine learning fundamentals](../tutorials/ml-fundamentals.md) and [Python data essentials](../tutorials/python-data.md) tutorials cover the intuition behind several DA topics. These subject notes add the exam-facing layer: definitions, traps, and numerical answer discipline.
```

## Study and exam strategy trade-offs

Every study plan trades off depth, breadth, and speed. Use this table to decide what fits your current preparation stage.

| Choice | When to use it | When to skip or avoid it |
| --- | --- | --- |
| Weight study hours by marks | Throughout preparation, especially with limited weeks left | Only if one core prerequisite (like basic Python) blocks everything else |
| Reuse GATE CS prep material | For shared topics: SQL, relational algebra, sorting, BFS/DFS | Never for CS-only systems topics (OS, networks, compilers, digital logic) |
| Guess on a question | On **NAT** or **MSQ** when you have a reasoned estimate (0 penalty) | On **MCQ** when guessing blindly between 3–4 plausible options |
| Depth-first vs daily mixed practice | Depth-first to learn a block from scratch | Avoid single-subject binges in the last month; switch to mixed mocks |

## Subject-wise notes

Each GATE DA subject has its own note. Work through them in order from foundations to applications, or jump straight to a block you are revising.

| # | Subject note | Marks | Use it for |
| --- | --- | --- | --- |
| 1 | [Syllabus map](../tutorials/gate-da-syllabus.md) | — | Boundaries, pattern, allocation |
| 2 | [Probability & Statistics](../tutorials/gate-da-probability-statistics.md) | 16 | Bayes, distributions, testing |
| 3 | [Linear Algebra](../tutorials/gate-da-linear-algebra.md) | 10 | Matrices, rank, eigenvalues |
| 4 | [Calculus & Optimization](../tutorials/gate-da-calculus-optimization.md) | 8 | Gradients, extrema, constraints |
| 5 | [Programming, DSA & Complexity](../tutorials/gate-da-programming-dsa.md) | 21 | The largest subject block |
| 6 | [DBMS & Warehousing](../tutorials/gate-da-dbms-warehousing.md) | 8 | SQL, normalization, warehousing |
| 7 | [Machine Learning](../tutorials/gate-da-machine-learning.md) | 11 | Metrics, bias-variance, validation |
| 8 | [Artificial Intelligence](../tutorials/gate-da-artificial-intelligence.md) | 11 | A*, logic, constraint solving |
| 9 | [General Aptitude](../tutorials/gate-da-general-aptitude.md) | 15 | Verbal, numerical, reasoning |

Give General Aptitude fifteen focused minutes a day instead of a last-minute cram.

## How to use these notes

Every subject note follows the same rhythm: plain-English definitions first, compact reference tables, trade-offs, mistakes that cost marks, and a worked numerical example. Treat each worked example as a reusable template—GATE numerical questions usually test the same core rule with fresh numbers.

## Common pitfalls

- **Preparing from CS questions only** — DA shares math and programming with CS, but drops systems topics and adds ML, statistics, and warehousing.
- **Ignoring NAT precision** — rounding intermediate values early shifts your final answer outside the accepted tolerance window.
- **Memorising formulas without conditions** — `P(A|B)` requires `P(B) > 0`; Binomial requires independent trials; taking a gradient requires differentiability.
- **Studying AI as only deep learning** — the DA paper tests classical search, formal logic, and CSPs, not transformer architectures.
- **Treating General Aptitude as optional** — 15 marks is larger than any single DA subject block except Programming and Probability.

## Worked example

````worked
title: Allocate 70 hours by marks, not by comfort

### Problem
A candidate has 70 hours left and wants to split them across the eight GATE DA blocks in proportion to marks.

### Given
GA 15, Probability 16, Programming 21, ML 11, AI 11, Linear Algebra 10, Calculus 8, DBMS 8 — 100 marks in total.

### Find
Hours to spend on each block.

### Step: Turn marks into hours
Each mark is worth $70/100=0.7$ hours, so

$$h_i=0.7\,m_i.$$

### Step: Apply the share to every block
```python
weights = {"GA": 15, "Probability": 16, "Programming": 21,
           "ML": 11, "AI": 11, "Linear Algebra": 10,
           "Calculus": 8, "DBMS": 8}
print({name: round(70 * marks / 100, 1) for name, marks in weights.items()})
```

### Answer
GA 10.5h, Probability 11.2h, Programming 14.7h, ML 7.7h, AI 7.7h, Linear Algebra 7h, Calculus 5.6h, DBMS 5.6h.

### Takeaway
Time follows marks: the 21-mark programming block gets more hours than the 8-mark DBMS block even if DBMS feels easier.
````

## Practice questions

```quiz
{
  "questions": [
    {
      "q": "In GATE DA, which question format carries negative marking for wrong answers?",
      "options": ["MCQ, MSQ, and NAT equally", "Only MCQ", "Only NAT", "MCQ and MSQ"],
      "answer": 1,
      "why": "Negative marking applies only to Multiple Choice Questions (MCQs). MSQs and NATs have zero negative marking, though MSQs award partial credit for nothing less than all correct options."
    },
    {
      "q": "Together, Programming/DSA (~21 marks) and Probability & Statistics (~16 marks) make up roughly how much of the 100-mark paper?",
      "options": ["About 15%", "About 25%", "Over a third (~37%)", "Exactly 50%"],
      "answer": 2,
      "why": "21 + 16 = 37 marks out of 100 — more than a third of the paper, and both topics feed directly into Machine Learning questions."
    },
    {
      "q": "Which subject group belongs in GATE CS prep rather than the GATE DA syllabus?",
      "options": ["SQL, relational algebra, and warehousing", "Adversarial search and propositional logic", "Operating systems, computer networks, and digital logic", "Eigenvalues, rank, and Lagrange multipliers"],
      "answer": 2,
      "why": "GATE DA drops OS, networks, compiler design, and hardware architecture in favour of statistics, Python/DSA, DBMS/warehousing, ML, and classical AI."
    },
    {
      "q": "Why does standard accuracy often mislead when studying a GATE DA syllabus topic numerically?",
      "options": ["NAT answers do not tolerate early rounding — wait until the final step", "NAT answers are always integers", "General Aptitude has negative marks on NAT", "You cannot use Python rules in DA"],
      "answer": 0,
      "why": "On Numerical Answer Type (NAT) questions there are no options to sanity-check against; rounding intermediate decimals shifts the final number outside the accepted tolerance window."
    }
  ]
}
```

## Glossary

- **MCQ** — multiple-choice question; negative marking applies.
- **MSQ** — multiple-select question; choose every correct option, no negative marking.
- **NAT** — numerical answer type; you type a number with no options to sanity-check against.
- **GA** — General Aptitude, the fixed 15-mark section common to all GATE papers.

## Wrapping up

Start with Probability and Programming, then carry their vocabulary into Machine Learning and AI. Keep a one-page error log where every wrong answer gets tagged with its subject, its cause, and the rule you missed—after four weeks that log tells you exactly what to revise next.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [GATE 2026 official portal](https://gate2026.iitg.ac.in/)
- [GATE Data Science and AI syllabus — pattern and section analysis](https://www.scaler.com/blog/gate-data-science-and-ai-da-syllabus/)
