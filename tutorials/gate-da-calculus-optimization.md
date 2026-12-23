# GATE DA: Calculus & Optimization Notes

Every machine learning model learns by **optimization**—searching for parameter values that make an error function as small as possible (or a likelihood as large as possible). **Calculus** is the engine behind that search because derivatives tell us which way a function slopes and where it flattens out.

Calculus and Optimization carry about **8 marks** directly in GATE DA, and the same ideas reappear inside regression, gradient descent, and probability. Matrix identities used here live in the [Linear Algebra](../tutorials/gate-da-linear-algebra.md) note.

```callout
**In one sentence:** a stationary point is only a candidate; the curvature, the domain boundaries, and any constraints decide whether it is truly the optimum.
```

## Fundamentals: slopes, gradients, and curvature

A **derivative** `f'(x)` measures how fast a single-variable function `f(x)` rises or falls at `x`—geometrically, the slope of its tangent line. When a function depends on several inputs (like weights `w₁, w₂, …`), a **partial derivative** `∂f/∂x` measures the slope along one variable while holding every other variable frozen.

Collecting all partial derivatives into a column vector gives the **gradient** `∇f`, which always points in the direction of steepest uphill climb. Taking second partial derivatives gives the **Hessian** `H` (a square matrix measuring how curved the surface is in each direction).

| Object | Plain-English meaning | GATE use |
| --- | --- | --- |
| **Derivative (`f'(x)`)** | Instantaneous slope of a 1D curve | Marginal rate of change |
| **Partial derivative (`∂f/∂x`)** | Slope along one axis with other inputs fixed | Multivariable cost functions |
| **Gradient (`∇f`)** | Vector of all partial derivatives; points steepest uphill | Finding flat candidates and update steps |
| **Hessian (`H`)** | Matrix of second partial derivatives (local curvature) | Distinguishing minima, maxima, and saddles |
| **Stationary point** | A point where slope is zero (`∇f = 0`) | Candidate minimum, maximum, or saddle |
| **Inflection point** | Point where 1D curvature flips from curving up to curving down | Second derivative changes sign |

Basic differentiation rules to keep on speed dial:

- Power rule: `d(xⁿ)/dx = n xⁿ⁻¹`
- Exponential and log: `d(eˣ)/dx = eˣ`, `d(ln x)/dx = 1/x` (for `x > 0`)
- Product rule: `(fg)' = f'g + fg'`
- Chain rule (for nested functions): `d f(g(x)) / dx = f'(g(x)) · g'(x)`

## Classifying extrema (minima, maxima, saddles)

The lowest and highest values of a function are called its **extrema** (singular: extremum). Setting the derivative or gradient to zero finds flat **stationary points**, and the second derivative or Hessian classifies each flat spot:

```mermaid
graph TD
    F["Find Stationary Points<br/>(grad f = 0)"] --> H("Check Second Derivative<br/>or Hessian H")
    H -->|"f'' > 0 or H pos. def."| MIN[/"Local Minimum<br/>(bowl bottom)"/]
    H -->|"f'' < 0 or H neg. def."| MAX[/"Local Maximum<br/>(hilltop)"/]
    H -->|"Mixed eigenvalues"| SAD[/"Saddle Point<br/>(not an extremum)"/]
    MIN --> B("Compare With<br/>Domain Boundaries")
    MAX --> B
    B --> G[/"Global Optimum"/]
```

For one variable `x`, apply the **second derivative test** at a point where `f'(x) = 0`:

- `f''(x) > 0` (curving upward like a smile) → **local minimum**.
- `f''(x) < 0` (curving downward like a frown) → **local maximum**.
- `f''(x) = 0` → test is inconclusive; check whether `f'(x)` changes sign around the point.

For multiple variables, inspect the eigenvalues (or leading principal minors) of the Hessian `H` at the stationary point:

- **Positive definite** (all eigenvalues `> 0`) → local minimum.
- **Negative definite** (all eigenvalues `< 0`) → local maximum.
- **Indefinite** (both positive and negative eigenvalues) → **saddle point** (curves up in one direction and down in another, like a horse saddle).

Always check interval **endpoints** and boundary constraints separately. The global minimum on `[3, 6]` often sits right on `x = 3` or `x = 6` even when no interior point has zero slope.

## Convexity: why bowl shape matters

A function is **convex** if drawing a straight line segment between any two points on its graph stays on or above the curve—meaning the surface is bowl-shaped with no traps. Geometrically for differentiable functions, the tangent plane always sits below the graph: `f(y) ≥ f(x) + ∇f(x)ᵀ(y − x)`.

| Shape | Plain-English meaning | Optimization guarantee |
| --- | --- | --- |
| **Convex** | Bowl-shaped (line stays above curve) | Every local minimum is a **global minimum** |
| **Strictly convex** | Curved strictly upward everywhere (`f'' > 0`) | The global minimum is **unique** |
| **Concave** | Upside-down bowl (`−f` is convex) | Every local maximum is a global maximum |
| **Non-convex** | Has hills, valleys, and flat plateaus | Multiple local optima and saddles are possible |

Squared error loss and logistic regression log loss are convex, which is why training reliably finds the best weights. Multi-layer neural network losses are non-convex.

## Gradient descent

When setting `∇f = 0` has no clean closed-form algebraic solution, **gradient descent** finds a minimum iteratively by taking small steps opposite the uphill gradient:

`w ← w − η ∇f(w)`

Here `η` (eta) is the **learning rate**—a positive step-size knob. If `η` is too small, progress crawls; if `η` is too large, steps overshoot the valley and can diverge.

## Constrained optimization: Lagrange multipliers and KKT

Real problems often restrict valid inputs with constraints—for instance, maximizing portfolio return while staying within a budget.

When you have an **equality constraint** `g(x) = c`, combine the objective `f(x)` and constraint into a single function called the **Lagrangian**:

`L(x, λ) = f(x) − λ(g(x) − c)`

Here `λ` (lambda) is the **Lagrange multiplier**—geometrically it scales how fast the optimum improves if the budget `c` relaxes slightly. Setting all partial derivatives of `L` to zero solves `∇f = λ∇g` alongside `g(x) = c`.

When constraints include **inequalities** (`g(x) ≤ c`), you need **KKT (Karush–Kuhn–Tucker) conditions**. In plain English, KKT checks four things at an optimum:

- **Stationarity**: the gradient of the Lagrangian vanishes (`∇L = 0`).
- **Primal feasibility**: the candidate satisfies the original constraints (`g(x) ≤ c`).
- **Dual feasibility**: inequality multipliers keep the right sign (`λ ≥ 0` when minimizing with `g(x) ≤ c`).
- **Complementary slackness**: either a constraint is tight (`g(x) = c`) or its multiplier is zero (`λ = 0`)—an unused constraint exerts zero push (`λ(g(x) − c) = 0`).

```callout
**MSQ trap:** "the gradient is zero" is a necessary condition for an interior smooth optimum, never a sufficient one. A saddle point also has zero gradient.
```

## Trade-offs: when to use each optimization approach

| Approach | Use when | Skip / watch out |
| --- | --- | --- |
| **Closed-form (`∇f = 0`)** | Small, smooth problems (like 2-variable quadratics or ordinary least squares) | Fails when equations cannot be solved algebraically or `(XᵀX)` is huge |
| **Gradient descent** | High-dimensional ML objectives where closed-form inversion is too slow | Requires tuning learning rate `η`; on non-convex surfaces it can stop at local minima or saddles |
| **Lagrange multipliers** | Problems with **equality** constraints (`g(x) = c`) | Cannot enforce one-sided bounds (`x ≥ 0`) without KKT |
| **KKT + boundary checks** | Closed intervals or inequality constraints (`g(x) ≤ c`) | Extra sign and slackness cases to verify per constraint |

## Common pitfalls

- Moving **with** `+∇f` instead of **against** `−∇f` during gradient descent.
- Forgetting to evaluate interval endpoints or domain boundaries when hunting for global extrema.
- Assuming `f''(x) = 0` automatically implies a minimum or maximum (it can be an inflection point).
- Dropping the constraint equation `g(x) = c` after taking derivatives of the Lagrangian.
- Assuming every smooth curve is convex without checking its second derivative or Hessian.

## Worked example

````worked
title: Minimise a constrained quadratic

### Problem
Minimise $f(x,y)=x^2+2y^2$ subject to $x+y=3$.

### Given
Objective $f(x,y)=x^2+2y^2$; constraint $x+y=3$.

### Find
The minimising pair $(x,y)$ and the minimum value.

### Step: Build the Lagrangian
$$L(x,y,\lambda)=x^2+2y^2-\lambda(x+y-3).$$

### Step: Solve the stationarity conditions
$$\frac{\partial L}{\partial x}=2x-\lambda=0,\qquad \frac{\partial L}{\partial y}=4y-\lambda=0,$$ so $x=\lambda/2$ and $y=\lambda/4$.

### Step: Use the constraint
$$\frac{\lambda}{2}+\frac{\lambda}{4}=3\;\Rightarrow\;\frac{3\lambda}{4}=3\;\Rightarrow\;\lambda=4,$$ so $x=2$ and $y=1$.

### Step: Substitute back
$$f(2,1)=2^2+2(1^2)=6.$$

### Answer
$(x,y)=(2,1)$ with minimum value $6$.

### Takeaway
Translate the constraint into a Lagrangian, solve the stationarity equations, then substitute into the original objective — the decision trace matters more than the arithmetic.
````

## Practice questions

```quiz
{
  "questions": [
    {
      "q": "At a point where $\\nabla f(x,y)=0$, the Hessian eigenvalues are $+4$ and $-2$. How is the point classified?",
      "options": ["Local minimum", "Local maximum", "Saddle point", "Global minimum"],
      "answer": 2,
      "why": "Mixed-sign eigenvalues mean the Hessian is indefinite, curving upward in one direction and downward in the other — a saddle point."
    },
    {
      "q": "What is the minimum value of $f(x)=x^2-4x+5$ on the closed interval $[3, 6]$?",
      "options": ["$1$ (at $x=2$)", "$2$ (at $x=3$)", "$5$ (at $x=0$)", "$17$ (at $x=6$)"],
      "answer": 1,
      "why": "The unconstrained vertex $x=2$ lies outside $[3,6]$. On $[3,6]$, $f'(x)=2x-4 &gt; 0$, so $f$ strictly increases from the left boundary: $f(3)=9-12+5=2$."
    },
    {
      "q": "Gradient descent updates weights using $w \\leftarrow w - \\eta \\nabla f(w)$ because $\\nabla f(w)$ points toward:",
      "options": ["The global minimum", "Steepest increase of $f$", "Constant curvature", "Orthogonal contour lines with zero slope"],
      "answer": 1,
      "why": "The gradient points in the direction of steepest ascent, so moving in $-\\nabla f(w)$ steps downhill."
    },
    {
      "q": "Which loss function is generally non-convex as a function of weights?",
      "options": ["Ordinary least squares linear regression", "L2-regularised logistic regression", "A multi-layer neural network with ReLU activations", "Ridge regression"],
      "answer": 2,
      "why": "Linear and logistic regression objectives are convex; multi-layer neural network loss surfaces have symmetries, plateaus, and saddle points and are non-convex."
    }
  ]
}
```

## Glossary

- **Gradient** — vector of first partial derivatives (`∇f`), pointing steepest uphill.
- **Hessian** — square matrix of second partial derivatives capturing curvature.
- **Convex** — bowl-shaped function where any local minimum is global.
- **Lagrange multiplier** — scalar weight (`λ`) attached to an equality constraint inside a Lagrangian.
- **KKT conditions** — first-order optimality rules extending Lagrange multipliers to inequality constraints.

## Wrapping up

Drill basic derivatives and the chain rule until they are automatic, then practise classifying stationary points and solving constrained Lagrangians. Pair this note with [Linear Algebra](../tutorials/gate-da-linear-algebra.md) whenever a question tests eigenvalues, positive definiteness, or quadratic forms `xᵀAx`.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [Convex Optimization — Boyd and Vandenberghe](https://web.stanford.edu/~boyd/cvxbook/)
- [Khan Academy — Multivariable calculus](https://www.khanacademy.org/math/multivariable-calculus)
