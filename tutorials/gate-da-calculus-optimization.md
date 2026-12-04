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
