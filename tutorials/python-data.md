# Python Data Essentials

Before you can do **machine learning (ML)** — teaching computers to discover patterns from data instead of hand-coding rules — you need to move data around in Python efficiently. This tutorial covers the three libraries that show up in nearly every ML project: **NumPy** for fast numerical computation, **pandas** for **tabular data** (spreadsheet-style rows and columns), and **matplotlib** for plotting what your data looks like. It is the practical foundation the Machine Learning Fundamentals tutorial builds on.

If you've finished [Python Fundamentals for Building with LLMs](../tutorials/python.md), you already know the core language. This is the data-science layer on top of it.

## Before we start

You only need basic Python comfort — creating a list (`[1, 2, 3]`), writing a `for` loop, and looking up values in a dictionary (`{"city": "Delhi"}`). No statistics or linear algebra background is required here.

To run the examples on your machine, install the three libraries with Python's package manager:
- Python 3.10 or newer
- `pip install numpy pandas matplotlib`

## Why NumPy arrays instead of lists?

Python lists are flexible but slow: every element is a separate Python object with memory overhead, so a `for` loop over a million numbers crawls. **NumPy** arrays (`ndarray`, short for *N-dimensional array*) store numbers side-by-side in a **contiguous block of memory** (one unbroken strip of RAM with no gaps) and operate on the *whole array at once* — a technique called **vectorization**. The same math runs dozens of times faster and reads far more cleanly.

```python
import numpy as np

prices = np.array([99.0, 149.0, 199.0, 249.0])

discounted = prices * 0.9      # every element at once — no loop
print(discounted)              # [89.1 134.1 179.1 224.1]

total = prices.sum()           # 696.0
mean_price = prices.mean()     # 174.0
```

That `prices * 0.9` line is the whole philosophy: describe what you want, not how to loop through it. NumPy also gives you the shapes and indexing you'll need constantly:

```python
matrix = np.array([[1, 2], [3, 4]])
print(matrix.shape)            # (2, 2)  — rows, columns
print(matrix[0, 1])            # 2       — row 0, column 1
print(matrix.T)                # transpose — flips rows into columns

# A 3x4 array of zeros — handy for preallocating results
zeros = np.zeros((3, 4))
```

Most ML code is really just shaping numbers into the right `ndarray` dimensions, so getting comfortable reading `.shape`, slicing `arr[2:5]`, and doing element-wise math (`*`, `+`, `-`, `/`) pays off immediately.

## pandas: tables with labeled columns

**pandas** adds human-readable labels on top of NumPy: named columns, numbered row **indexes**, and a `DataFrame` (a 2D table object) that behaves like a spreadsheet you can query from Python.

```python
import pandas as pd

data = pd.DataFrame({
    "city":     ["Bengaluru", "Mumbai", "Delhi"],
    "price":    [120000, 150000, 110000],
    "bedrooms": [2, 3, 2],
})

print(data["price"].mean())           # 126666.67
print(data[data["bedrooms"] >= 3])    # rows where bedrooms >= 3
print(data.shape)                     # (3, 3)
```

The three operations you'll use daily:

- **Select a column:** `df["price"]` (or `df.price`), returning a `Series`.
- **Filter rows:** `df[df["bedrooms"] >= 3]` — the condition produces a boolean Series used to pick rows.
- **Summarize:** `df.describe()` prints count/mean/min/max for every numeric column at once.

Real data is never clean. The most common chores: dropping missing rows (`df.dropna()`), filling them (`df.fillna(0)`), renaming columns (`df.rename(columns={...})`), and reading files (`pd.read_csv("data.csv")`). If you can load, filter, and summarize a DataFrame, you can handle 80% of real-world ML data preparation.

## Reading a real CSV

ML datasets almost always arrive as **CSV** (Comma-Separated Values — a plain-text file where each line is a row and commas separate columns). Here is the inspection pattern you'll use every single time:

```python
df = pd.read_csv("housing.csv")
print(df.head())                 # first 5 rows — sanity check
print(df.shape)                  # how many rows and columns
print(df.dtypes)                 # is each column numeric or text?
print(df["price"].isna().sum())  # how many missing values (NaN = Not a Number)?
```

`df.head()` is the single most-used function in data work. Load something, look at it, ask three questions — how many rows, what types, what's missing — and you already know most of what you need before any ML starts.

## Seeing your data: matplotlib

Machine learning is about patterns, and patterns are usually easier to *see* than to compute. Two plots cover most needs:

```python
import matplotlib.pyplot as plt

# Scatter — is there a relationship between bedrooms and price?
plt.scatter(df["bedrooms"], df["price"])
plt.xlabel("bedrooms")
plt.ylabel("price")
plt.show()

# Histogram — how is price distributed?
plt.hist(df["price"], bins=20)
plt.xlabel("price")
plt.ylabel("count")
plt.show()
```

The habit that separates good ML work from bad: **plot your data before training anything.** A scatter plot shows you the relationship you're about to ask a model to learn, and it reveals problems — such as **outliers** (extreme values far outside the normal range), weird gaps, or missing regions — that no summary number will warn you about. Plotting first is not a nice-to-have; it is debugging.

## The mental model: everything is a two-dimensional table

Here's the big picture that ties the three libraries together. Machine learning sees the world as one table: **rows are examples (samples), input columns are features (`X`), and one column is the answer you want to predict — the label (`y`)**.

```mermaid
graph LR
    CSV[/"Raw CSV File"/] --> PD("pandas DataFrame<br/>clean, filter, drop NaN")
    PD --> PLT("matplotlib<br/>plot &amp; spot outliers")
    PD --> X["Features X<br/>NumPy array (rows x cols)"]
    PD --> Y["Label y<br/>Target column"]
    X --> ML(("ML Model"))
    Y --> ML
```

```python
X = df[["bedrooms", "sqft"]]   # features — the input table
y = df["price"]                # label — the thing to predict
```

Everything after this tutorial — training a model, evaluating it, building a neural network — is manipulating `X` and `y` shaped exactly like this.

## Trade-offs: list vs. NumPy vs. pandas

| Tool | Best for | Trade-off / when to skip |
|---|---|---|
| **Python `list`** | Collecting mixed items, building small message histories | Too slow and memory-heavy for math on thousands of numbers |
| **NumPy `ndarray`** | Fast vectorized math, matrices, model inputs (`X`, `y`) | No column names; every element must share the same numeric type |
| **pandas `DataFrame`** | Loading CSVs, cleaning missing data, filtering mixed text + numbers | Extra overhead if you only need raw matrix multiplication |

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| `for` loops over NumPy arrays are painfully slow | Looping instead of vectorizing | Replace loops with whole-array operations (`arr * 0.9`, `arr.sum()`) |
| `KeyError` when selecting a column | Typo or the column doesn't exist | `df.columns` to list exact names first |
| Boolean filtering returns every row | Used `&` incorrectly, or `and` instead of `&` | Use `&`/`|` (with parentheses) for pandas conditions, not Python `and`/`or` |
| Plot doesn't show in a notebook | `plt.show()` missing | Call `plt.show()` after building the figure |
| Empty DataFrame after filtering | Column names don't match what you typed | `df.columns` and re-check spelling/case |

## Worked example

Ravi has a small `housing.csv` and needs only Bengaluru homes with at least three bedrooms and a known price.

**Input:** Four rows — Bengaluru 3-bed at 950000, Bengaluru 2-bed at 700000, Mumbai 3-bed with a blank price, Bengaluru 3-bed at 880000.
**Output:** Two rows: Bengaluru 950000 and Bengaluru 880000; the Mumbai row drops out when the blank price is removed.

```python
import pandas as pd

df = pd.read_csv("housing.csv")
clean = df.dropna(subset=["price"])
result = clean[(clean["city"] == "Bengaluru") & (clean["bedrooms"] >= 3)]
print(result[["city", "price"]].to_string(index=False))
```

The `&` combines two boolean Series row by row — the same vectorized idea as `prices * 0.9`, applied to a filter.

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why is `prices * 0.9` in NumPy dramatically faster than `[p * 0.9 for p in price_list]` on a million rows?",
      "options": ["NumPy stores contiguous typed memory and executes the vectorized loop in compiled C", "NumPy skips multiplying zeroes", "Python lists store floats at higher precision", "NumPy compresses arrays before multiplying"],
      "answer": 0,
      "why": "Python lists hold references to boxed Python objects, incurring per-element interpreter overhead; NumPy arrays use contiguous homogeneous memory and vectorized C loops."
    },
    {
      "q": "In pandas, what happens if you write `df[df['city'] == 'Bengaluru' and df['bedrooms'] &gt;= 3]` using Python's `and` instead of `&`?",
      "options": ["Matches rows satisfying both conditions", "Raises `ValueError` because the truth value of a Series is ambiguous", "Returns an empty DataFrame", "Drops NaN values automatically"],
      "answer": 1,
      "why": "Python's `and` tries to evaluate an entire pandas Series as a single boolean; element-wise boolean combinations require `&` (with parentheses around each comparison)."
    },
    {
      "q": "You load `df = pd.read_csv('housing.csv')` with 1,000 samples and 6 columns (`5` input features + `price`). What is the shape of `X = df.drop(columns=['price'])`?",
      "options": ["`(5, 1000)`", "`(1000, 6)`", "`(1000, 5)`", "`(1000,)`"],
      "answer": 2,
      "why": "In tabular ML convention, rows are samples (`1000`) and columns are features (`5`). Targets (`y = df['price']`) form a 1D Series of shape `(1000,)`."
    },
    {
      "q": "Which one-liner reveals how many missing values exist in the `'price'` column of `df`?",
      "options": ["`df['price'].shape`", "`df['price'].isna().sum()`", "`df.head()`", "`df.dropna()`"],
      "answer": 1,
      "why": "`.isna()` produces a boolean Series of missing entries, and `.sum()` counts `True` as `1`."
    }
  ]
}
```

## Glossary (for quick reference)

- **NumPy `ndarray`** — a fast, n-dimensional numeric array; the backbone of ML math.
- **Vectorization** — applying an operation to an entire array at once instead of looping.
- **pandas `DataFrame`** — a labeled, spreadsheet-like table of rows and columns.
- **`Series`** — a single labeled column extracted from a DataFrame.
- **Feature (`X`)** — the input columns a model learns from.
- **Label (`y`)** — the column a model is trained to predict.
- **Plotting** — visualizing data before training to check for patterns and problems.

## Wrapping up

You now have the data toolkit: NumPy for fast math, pandas for labeled tables, matplotlib for looking before you leap. The single mental model to carry forward — rows are samples, columns are features, one column is the answer — is exactly how the Machine Learning tutorial will frame everything. A good next step: download any public CSV (housing prices, your own exports), load it, plot every column against the others, and practice filtering rows until the table feels like home.
