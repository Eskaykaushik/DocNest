# GATE DA: Linear Algebra Notes

In machine learning and data science, a dataset is a table of numbers, each row is a point in space, and models transform those numbers using **Linear Algebra**. Linear Algebra contributes roughly **10 marks** directly in GATE DA and reappears inside linear regression and **PCA (Principal Component Analysis)**—a technique that compresses many correlated features into a few informative directions.

This note builds from vectors and matrices up to solvability, vector spaces, and **eigenpairs** (special directions and scaling factors of a matrix). Calculus and gradient-based methods live in the [Calculus & Optimization](../tutorials/gate-da-calculus-optimization.md) note.

```callout
**In one sentence:** a matrix is a linear map, an eigenvector is a direction the map does not turn, and rank tells you how many genuinely independent dimensions that map preserves.
```

## Fundamentals: vectors, matrices, and linear maps

A **scalar** is a single number (such as `3.5`). A **vector** is an ordered list of numbers—such as a feature vector `x` with `d` measurements for one house—that represents a point or arrow in `d`-dimensional space.

A **matrix** `A` of shape `m × n` is a rectangular grid with `m` rows and `n` columns. Multiplying a vector `x` by `A` (`Ax`) applies a **linear map**: it stretches, rotates, reflects, or flattens space while keeping straight lines straight and the origin fixed.

## Matrices and solving `Ax = b`

Before solving a linear system `Ax = b`, inspect these core matrix summaries:

| Concept | Plain-English meaning | GATE use |
| --- | --- | --- |
| **Transpose (`Aᵀ`)** | Flip rows into columns | Computing dot products `xᵀx` and symmetric forms |
| **Rank** | Count of truly independent rows (or columns) | Checking whether `Ax = b` has solutions |
| **Determinant (`det(A)`)** | Volume scaling factor of a square matrix (`0` means flattened) | Testing whether a square matrix is invertible |
| **Inverse (`A⁻¹`)** | The "undo" matrix (`A⁻¹A = I`), exists only when `det(A) ≠ 0` | Writing `x = A⁻¹b` for square invertible systems |
| **Trace (`tr(A)`)** | Sum of the main diagonal entries of a square matrix | Shortcut for the sum of eigenvalues |
| **Positive definite** | Symmetric matrix where `xᵀAx > 0` for every non-zero `x` | Guarantees a bowl-shaped convex quadratic or valid covariance |

To decide how many solutions a system `Ax = b` has (where `A` has `n` columns/unknowns and `[A|b]` is the **augmented matrix** formed by appending `b` as an extra column), follow this decision tree:

```mermaid
graph TD
    S["System Ax = b<br/>(n unknowns)"] --> C("Compare rank(A) and<br/>rank([A|b])")
    C -->|"rank(A) < rank([A|b])"| N[/"No solution<br/>(inconsistent)"/]
    C -->|"rank(A) == rank([A|b])"| E("Compare rank(A)<br/>with unknowns n")
    E -->|"rank(A) == n"| U[/"Unique<br/>solution"/]
    E -->|"rank(A) < n"| I[/"Infinitely many<br/>solutions"/]
```

Never skip the augmented check `rank([A|b])`. Knowing `rank(A)` alone cannot tell you whether `b` actually lies inside the reachable outputs of `A`.

## Vector spaces, basis, and rank-nullity

A **vector space** is a collection of vectors closed under addition and scaling—meaning if you add two vectors in the space or stretch one by a scalar, you stay inside the space.

| Concept | Plain-English meaning | Quick test |
| --- | --- | --- |
| **Linear independence** | No vector in the set can be built from the others | Only all-zero weights give `c₁v₁ + ... + cₖvₖ = 0` |
| **Span** | Every point reachable by combining the given vectors | All weighted sums `c₁v₁ + ... + cₖvₖ` |
| **Basis** | Minimal building-block set for a space | Both linearly independent **and** spans the space |
| **Dimension** | Number of vectors in any basis of the space | Count of free directions |
| **Column space** | All possible outputs `Ax` as `x` varies | Spanned by the columns of `A` |
| **Null space** | All inputs `x` that `A` crushes to zero (`Ax = 0`) | Solutions to the homogeneous system `Ax = 0` |

The **rank-nullity theorem** links the outputs and the crushed inputs of any `m × n` matrix:

`rank(A) + nullity(A) = n`

Here **nullity** is the dimension of the null space, and `n` is the number of columns. This single identity solves a huge share of GATE **NAT** (Numerical Answer Type) matrix questions in seconds.

## Eigenvalues, eigenvectors, and PCA

Most vectors change direction when multiplied by a square matrix `A`. An **eigenvector** `v` (non-zero) is a special direction that only gets stretched or flipped by a scalar factor `λ` called its **eigenvalue**:

`Av = λv`

Together, `(λ, v)` form an **eigenpair**. To compute them in one pass, solve the characteristic equation `det(A − λI) = 0` for `λ`, then solve `(A − λI)v = 0` for each `v`.

Keep these four NAT identities ready:

- Sum of eigenvalues equals `tr(A)` (the trace).
- Product of eigenvalues equals `det(A)` (the determinant).
- For a symmetric matrix (`A = Aᵀ`), eigenvectors from distinct eigenvalues are **orthogonal** (perpendicular, `v₁ᵀv₂ = 0`).
- A square matrix is **singular** (non-invertible) if and only if `0` is one of its eigenvalues.

Why does this matter in data science? In **PCA**, you compute the eigenvalues and eigenvectors of the feature covariance matrix: the eigenvector with the largest eigenvalue points along the direction where the data varies the most, letting you drop noisy low-variance directions.

```callout
**ML shape check:** if dataset matrix `X` is `n × d` (`n` rows, `d` features) and weight vector `w` is `d × 1`, predictions `Xw` have shape `n × 1`. Whenever matrix shapes fail to match, the formulation is wrong before any algebra starts.
```

## Trade-offs: when to use each tool

| Task | Better choice | Avoid / watch out |
| --- | --- | --- |
| Solving `Ax = b` numerically | **Gaussian elimination / row reduction** (`O(n³)`, works for any shape) | Avoid inverting `A⁻¹` first—inverting does extra work and fails on non-square matrices |
| Testing invertibility | Check `det(A) ≠ 0` or `rank(A) = n` on **square** matrices | Determinants do not exist for rectangular (`m ≠ n`) matrices |
| Compressing correlated features | **PCA** (project onto top eigenvectors of covariance) | Keep raw features when interpretability of individual original columns matters more than compression |

## Common pitfalls

- Assuming a determinant test works for any matrix—determinants are defined **only** for square matrices.
- Swapping `v` and `λ` when reading `Av = λv`.
- Checking `rank(A) = n` alone without checking `rank([A|b])` when testing consistency.
- Confusing `xᵀx` (a single scalar number, squared length) with `xxᵀ` (a `d × d` rank-1 matrix).
- Thinking the null space is where `Ax = b` fails; the null space is specifically the solutions to `Ax = 0`.

## Worked example

````worked
title: The direction that keeps the most variance

### Problem
A two-feature dataset has covariance matrix $C=\begin{pmatrix}2&1\\1&2\end{pmatrix}$. Which single direction preserves the most variance?

### Given
$C=\begin{pmatrix}2&1\\1&2\end{pmatrix}$, symmetric.

### Find
The largest eigenvalue and its unit eigenvector.

### Step: Solve the characteristic equation
$$\det(C-\lambda I)=(2-\lambda)^2-1=\lambda^2-4\lambda+3=0,$$ so $\lambda=3$ or $\lambda=1$.

### Step: Find the eigenvector for the larger value
$$(C-3I)v=0\;\Rightarrow\;\begin{pmatrix}-1&1\\1&-1\end{pmatrix}v=0,$$ so $v=(1,1)$.

### Step: Normalise the direction
$$\|v\|=\sqrt{2}\;\Rightarrow\;\hat{v}=\left(\frac{1}{\sqrt{2}},\frac{1}{\sqrt{2}}\right)\approx(0.707,0.707).$$

### Answer
Largest eigenvalue $3$; principal direction $(0.707,0.707)$.

### Takeaway
For a symmetric covariance matrix the eigenvectors are the principal directions, and the largest eigenvalue is the variance retained along that axis — the idea behind PCA.
````

## Practice questions

```quiz
{
  "questions": [
    {
      "q": "A $3 \\times 5$ matrix $A$ has $\\text{rank}(A)=2$. What is the dimension of its null space?",
      "options": ["$1$", "$2$", "$3$", "$5$"],
      "answer": 2,
      "why": "By rank-nullity, $\\text{rank}(A)+\\text{nullity}(A)=n$ where $n=5$ is the number of columns, so $\\text{nullity}(A)=5-2=3$."
    },
    {
      "q": "A $2 \\times 2$ matrix $M$ has trace $5$ and determinant $6$. What are its eigenvalues?",
      "options": ["$1$ and $5$", "$2$ and $3$", "$-2$ and $7$", "$0$ and $6$"],
      "answer": 1,
      "why": "Eigenvalues satisfy $\\lambda_1+\\lambda_2=\\text{tr}(M)=5$ and $\\lambda_1\\lambda_2=\\det(M)=6$, which gives $2$ and $3$."
    },
    {
      "q": "In a linear system $Ax=b$, $\\text{rank}(A)=2$ while $\\text{rank}([A\\mid b])=3$. How many solutions exist?",
      "options": ["Unique solution", "Infinitely many solutions", "Exactly two solutions", "No solution"],
      "answer": 3,
      "why": "Whenever $\\text{rank}(A) &lt; \\text{rank}([A\\mid b])$, vector $b$ lies outside the column space of $A$, so the system is inconsistent."
    },
    {
      "q": "If $x$ is a column vector of shape $d \\times 1$, what is the shape of $x x^\\top$?",
      "options": ["$1 \\times 1$ (scalar)", "$d \\times 1$", "$1 \\times d$", "$d \\times d$ (rank-1 matrix)"],
      "answer": 3,
      "why": "$(d\\times 1)(1\\times d)=d\\times d$ (the outer product). By contrast, $x^\\top x$ is $(1\\times d)(d\\times 1)=1\\times 1$."
    }
  ]
}
```

## Glossary

- **Rank** — dimension of the column space (number of independent columns or rows).
- **Singular matrix** — a square matrix with determinant `0` and no inverse.
- **Eigenpair** — an eigenvalue `λ` paired with its non-zero eigenvector `v`.
- **Positive definite** — symmetric matrix whose eigenvalues are all strictly positive.
- **Nullity** — dimension of the null space (`Ax = 0`).

## Wrapping up

Practise rank-nullity and eigenvalue questions until the trace and determinant identities feel automatic, then move on to slopes and optimization in the [Calculus & Optimization](../tutorials/gate-da-calculus-optimization.md) note. In GATE DA, linear algebra is tested less as abstract proofs and more as a practical check on whether a system solves cleanly and which directions carry the most signal.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [Linear Algebra for Data Science](https://www.scaler.com/topics/linear-algebra-for-data-science/)
- [Gilbert Strang — Linear Algebra and Learning from Data](https://math.mit.edu/~gs/learningfromdata/)
