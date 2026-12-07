# GATE DA: Calculus & Optimization Notes

Calculus and Optimization carry about 8 marks in the GATE DA paper, but the same ideas appear inside regression, gradient descent, and probability. This subject note covers derivatives, partial derivatives, extrema, convexity, gradients, and constrained optimization. Matrix identities live in the [Linear Algebra](../tutorials/gate-da-linear-algebra.md) note.

```callout
**In one sentence:** a stationary point is only a candidate; the Hessian, the domain, and any constraint decide whether it is the answer.
```

## Differential calculus essentials

| Object | Meaning | GATE use |
| --- | --- | --- |
| Derivative `f'(x)` | Instantaneous rate of change | Slope, marginal change |
| Partial derivative `∂f/∂x` | Change with other variables fixed | Multivariable models |
| Gradient `∇f` | Vector of partial derivatives | Direction of steepest increase |
| Hessian `H` | Matrix of second partial derivatives | Local curvature |
| Stationary point | `∇f = 0` | Candidate minimum or maximum |
| Inflection point | Second derivative changes sign | Change in concavity |

Basic rules worth keeping on speed dial:

- `d(xⁿ)/dx = n xⁿ⁻¹`
- `d(eˣ)/dx = eˣ`
- `d(ln x)/dx = 1/x`
- product rule: `(fg)' = f'g + fg'`
- chain rule: `d f(g(x)) = f'(g(x)) g'(x)`

## Classifying extrema

For one variable, use the second derivative test:

- `f'(x) = 0` and `f''(x) > 0` → local minimum;
- `f'(x) = 0` and `f''(x) < 0` → local maximum;
- `f''(x) = 0` → test fails; inspect higher derivatives or nearby points.

For multiple variables, inspect the Hessian at the stationary point:

- positive definite → local minimum;
- negative definite → local maximum;
- indefinite → saddle point.

Always check endpoints and boundary constraints separately. The global optimum can sit on the boundary even when no interior stationary point exists.

## Convexity

A function is convex if a line segment between any two points on its graph lies above the graph. For differentiable functions, convexity means `f(y) ≥ f(x) + ∇f(x)ᵀ(y − x)`.

| Shape | Guarantee |
| --- | --- |
| Convex | Any local minimum is global |
| Strictly convex | The global minimum is unique |
| Concave | Any local maximum is global |
| Non-convex | Multiple local optima are possible |

Squared error is convex; log loss is convex; a neural network loss surface generally is not.

## Gradient descent

Gradient descent updates parameters against the gradient:

`w ← w − η∇f(w)`

The learning rate `η` controls step size. Too small and training crawls; too large and it overshoots or diverges. The minus sign is the whole point: you move downhill.

## Constrained optimization

For an equality constraint `g(x) = c`, build the Lagrangian:

`L(x, λ) = f(x) − λ(g(x) − c)`

Then solve `∇f = λ∇g` together with `g = c`. The multiplier `λ` measures how much the optimum would improve if the constraint were relaxed slightly.

Inequality constraints need KKT conditions: stationarity, primal feasibility, dual feasibility, complementary slackness, and stationarity of the Lagrangian. GATE usually tests the equality case or a simple boundary check.

```callout
**MSQ trap:** "the gradient is zero" is a necessary condition for an interior optimum, not a sufficient one. A saddle point also has zero gradient.
```

## Common pitfalls

- Moving **with** the gradient in gradient descent.
- Forgetting to check endpoints or boundaries.
- Treating `f'' = 0` as a maximum or minimum.
- Dropping the constraint equation when using Lagrange multipliers.
- Assuming convexity for every smooth-looking function.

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

- **Gradient** — vector of first partial derivatives.
- **Hessian** — matrix of second partial derivatives.
- **Convex** — bowl-shaped, with one global minimum.
- **Lagrange multiplier** — weight attached to an equality constraint.
- **KKT conditions** — first-order conditions for constrained problems with inequalities.

## Wrapping up

Practise derivatives until the chain rule is automatic, then move to classification and constraints. Pair this note with the [Linear Algebra](../tutorials/gate-da-linear-algebra.md) note when a question involves eigenvalues, positive definiteness, or quadratic forms.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [Convex Optimization — Boyd and Vandenberghe](https://web.stanford.edu/~boyd/cvxbook/)
- [Khan Academy — Multivariable calculus](https://www.khanacademy.org/math/multivariable-calculus)
