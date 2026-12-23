# GATE DA: Artificial Intelligence Notes

In **classical Artificial Intelligence (AI)**, an intelligent **agent** perceives its environment and chooses actions to achieve goals reliably. In GATE DA, AI carries roughly **11 marks** and does **not** test large language models—instead, it tests **search**, **heuristics**, **adversarial games**, **formal logic**, and **constraint satisfaction**.

These problems reward clean problem formulation and careful step-by-step bookkeeping far more than clever code.

```callout
**In one sentence:** define the states, actions, and goal test first; then choose the search or inference method whose guarantees match the question.
```

## Fundamentals: state-space search

To solve a problem with search, you first describe the **state space**—the full map of situations the agent can be in and moves it can make:

| Part | Plain-English meaning | Route-finding example |
| --- | --- | --- |
| **States** | All possible snapshots of the world | Each city on the map |
| **Initial state** | Where the agent starts | Origin city `S` |
| **Actions** | Legal moves available from a state | Roads leaving a city |
| **Transition model** | What new state an action leads to | Taking road `S → B` lands at city `B` |
| **Goal test** | Rule that checks whether you are finished | "Are we at destination `G`?" |

A **solution** is a sequence of actions from the initial state to a goal state. Search algorithms differ in which frontier path they expand next, whether they track visited states, and two core guarantees: **completeness** (guaranteed to find a solution if one exists) and **optimality** (guaranteed to find the *cheapest* solution).

## Uninformed (blind) search

**Uninformed search** explores the state space using only the step rules—it has zero clues about how close a state is to the goal. Below, `b` is the **branching factor** (max choices per step) and `d` is the depth (number of steps) of the shallowest goal:

| Strategy | Expansion order | Complete? | Optimal? | Space |
| --- | --- | --- | --- | --- |
| **Breadth-first (BFS)** | Shallowest unvisited node first (queue) | Yes | Yes (if all step costs equal) | `O(bᵈ)` |
| **Depth-first (DFS)** | Deepest branch first (stack) | No (can loop forever) | No | `O(bd)` |
| **Uniform-cost (UCS)** | Lowest cumulative path cost `g(n)` first | Yes (if costs `> 0`) | Yes (non-negative costs) | `O(bᵈ)` |
| **Iterative deepening (IDS)** | Repeated DFS with depth cap `1, 2, 3, …` | Yes | Yes (equal step costs) | `O(bd)` |
| **Bidirectional** | Expand forward from start and backward from goal | Yes | Yes (when step costs match) | `O(b^(d/2))` |

BFS is easy to reason about, but storing every frontier layer eats `O(bᵈ)` memory fast. Iterative deepening combines DFS's tiny `O(bd)` memory with BFS's completeness and fewest-hop optimality.

```callout
**MSQ trap:** "complete" means finding *a* solution whenever one exists; "optimal" means finding the *cheapest* solution. In an MSQ (Multiple Select Question), an algorithm can be complete without being optimal.
```

## Informed search and A*

**Informed search** speeds up exploration using a **heuristic `h(n)`**—a fast rule-of-thumb estimate of the remaining cost from node `n` to the goal. **A* search** ranks every candidate node on the frontier by:

`f(n) = g(n) + h(n)`

Here `g(n)` is the exact cost already paid from the start to `n`, and `h(n)` is the estimated cost left to the goal. A* guarantees completeness and optimality under two well-defined heuristic conditions:

- **Admissible heuristic**: `h(n)` **never overestimates** the true minimum cost to reach the goal (`0 ≤ h(n) ≤ h*(n)`). Admissibility makes A* tree search optimal.
- **Consistent (monotonic) heuristic**: along every single edge `(n, n')`, `h(n) ≤ cost(n, n') + h(n')`. Consistency guarantees that in **graph search** (where visited nodes are stored in a closed set), the very first time A* expands any node, it has already found its cheapest path.

| Heuristic property | Consequence for A* |
| --- | --- |
| **Admissible** | Returns an optimal path |
| **Consistent** | First expansion of any node is optimal; no reopening needed |
| **Overestimating** | Often faster, but can miss the true cheapest path |
| **`h(n) = 0` everywhere** | A* reduces to Uniform-Cost Search |

Between two admissible heuristics, the **larger** one (`h₂(n) ≥ h₁(n)`) is better because it stays closer to reality and explores fewer wasted nodes. For maps, straight-line distance is admissible; for the 8-puzzle, Manhattan distance beats misplaced-tile count.

Click any city node below to inspect its heuristic $h(n)$ and step costs $g(n)$ along the search graph:

```kg
{
  "title": "Route-Finding State Space & A* Heuristics",
  "height": 400,
  "types": {
    "Start": { "color": 4, "badge": "S" },
    "Frontier": { "color": 2, "badge": "N" },
    "Goal": { "color": 3, "badge": "G" }
  },
  "nodes": [
    { "id": "S", "label": "Start (S)", "type": "Start", "props": { "g": 0, "h": 8, "f": 8 } },
    { "id": "A", "label": "City A", "type": "Frontier", "props": { "g": 4, "h": 7, "f": 11 } },
    { "id": "B", "label": "City B", "type": "Frontier", "props": { "g": 2, "h": 6, "f": 8 } },
    { "id": "C", "label": "City C", "type": "Frontier", "props": { "g": 5, "h": 3, "f": 8 } },
    { "id": "G", "label": "Goal (G)", "type": "Goal", "props": { "h": 0, "optimal_cost": 7 } }
  ],
  "edges": [
    { "from": "S", "to": "A", "label": "cost = 4", "props": { "step_cost": 4 } },
    { "from": "S", "to": "B", "label": "cost = 2", "props": { "step_cost": 2 } },
    { "from": "A", "to": "G", "label": "cost = 7", "dashed": true, "props": { "total_f": 11 } },
    { "from": "B", "to": "C", "label": "cost = 3", "props": { "step_cost": 3 } },
    { "from": "B", "to": "G", "label": "cost = 5", "props": { "total_f": 7, "optimal": true } },
    { "from": "C", "to": "G", "label": "cost = 3", "dashed": true, "props": { "total_f": 8 } }
  ]
}
```

## Adversarial search (game trees)

When an opponent actively works against you (like chess or tic-tac-toe), **adversarial search** models two alternating players: **MAX** (tries to maximize the final score) and **MIN** (tries to minimize it). The **Minimax** algorithm propagates leaf scores upward assuming both players play optimally.

**Alpha-beta pruning** tracks the best guaranteed score found so far for MAX (`α`) and MIN (`β`) and safely skips branches that cannot change the root choice. With good move ordering, pruning cuts the effective branching factor in half while returning the exact same optimal move.

## Logic and inference

AI agents store knowledge as formal statements and derive new facts using **inference** rules:

| Concept | Form | Plain-English meaning |
| --- | --- | --- |
| **Proposition** | `P` | An atomic statement that is either `True` or `False` |
| **Conjunction** | `P ∧ Q` | `True` only when **both** `P` and `Q` are `True` |
| **Disjunction** | `P ∨ Q` | `True` when **at least one** of `P` or `Q` is `True` |
| **Implication** | `P → Q` | False **only** when `P` is `True` and `Q` is `False` |
| **Biconditional** | `P ↔ Q` | `True` when `P` and `Q` share the same truth value |
| **Valid (tautology)** | Always `True` | Holds under every possible truth assignment |
| **Satisfiable** | Has a **model** | At least one truth assignment makes the formula `True` |

Keep two implication equivalences memorized for GATE logic questions:

- `P → Q ≡ ¬P ∨ Q`
- `¬(P → Q) ≡ P ∧ ¬Q`

**First-order logic (FOL)** extends propositions with named objects, **predicates** (relationships like `Loves(x, mom)`), variables, and **quantifiers**: universal `∀x` ("for every `x`") and existential `∃x` ("there exists at least one `x`"). Rules like **Modus Ponens** (from `P` and `P → Q`, infer `Q`) let an agent deduce facts mechanically.

## Constraint Satisfaction Problems (CSPs)

A **CSP (Constraint Satisfaction Problem)** represents a puzzle using three parts: **variables** to fill in, **domains** (allowed values per variable), and **constraints** (rules restricting combinations, like `X ≠ Y`). Classic GATE shapes are map coloring, Sudoku, scheduling, and `n`-queens.

| Technique | Plain-English idea |
| --- | --- |
| **Backtracking** | Assign one variable at a time; undo and try another value upon hitting a conflict |
| **Forward checking** | Right after assigning `X`, cross out conflicting values from unassigned neighbors |
| **Arc consistency (AC-3)** | Propagate pairwise checks across every directed constraint arc until domains stop shrinking |
| **MRV (Minimum Remaining Values)** | Pick the unassigned variable with the **fewest** legal values left ("fail first") |
| **LCV (Least Constraining Value)** | Try the value that eliminates the **fewest** choices for neighboring variables |
| **Backjumping** | Jump straight back to the earlier variable that caused a conflict instead of stepping back one by one |

Notice the contrast between variable and value ordering: **MRV** shrinks the search tree by detecting dead ends early, while **LCV** leaves maximum wiggle room for remaining variables.

## Trade-offs: choosing search and CSP strategies

| Choice | When to use it | Trade-off / when to avoid |
| --- | --- | --- |
| **Iterative Deepening** vs **BFS** | Use IDS when search depth is large and `O(bᵈ)` memory would overflow | BFS avoids re-expanding shallow levels when memory is plentiful |
| **Uniform-Cost Search** vs **A*** | Use A* whenever a solid admissible heuristic `h(n)` exists | UCS is safer if designing an admissible `h(n)` risks accidental overestimation |
| **Minimax** vs **Alpha-Beta** | Always use Alpha-Beta in deterministic 2-player trees to prune dead branches | Pruning savings drop if worst moves are ordered first |
| **AC-3** vs **Plain Backtracking** | Run AC-3 before/during search on tight constraints to prune impossible values early | AC-3 only enforces pairwise arc consistency—it shrinks domains, so you still need backtracking if solutions are not unique |

## Common pitfalls

- Running A* with an **overestimating** heuristic and still assuming the returned path is optimal.
- Forgetting a closed/visited set in graph search—causing infinite loops on cycles.
- Confusing BFS completeness with optimality under varying edge weights (varying non-negative weights require Uniform-Cost Search).
- Reading `P → Q` as English causation instead of its truth table (when `P` is `False`, `P → Q` is automatically `True`).
- Assuming **AC-3** alone solves every CSP; it detects many contradictions and shrinks domains, but often leaves multiple valid values requiring search.

## Worked example

````worked
title: Which frontier node does A* expand first?

### Problem
A delivery agent must travel from city $S$ to city $G$. Two partial routes have reached cities $A$ and $B$, with costs so far $g(A)=4$ and $g(B)=2$. Straight-line estimates to the goal are $h(A)=7$ and $h(B)=6$, both admissible. Which node does A* expand first?

### Given
$g(A)=4,\ h(A)=7$; $g(B)=2,\ h(B)=6$.

### Find
The node with the smaller evaluation function $f(n)=g(n)+h(n)$.

### Step: Evaluate both frontier nodes
$$f(A)=4+7=11,\qquad f(B)=2+6=8.$$

### Step: Compare total estimated cost
$$f(B)=8<11=f(A),$$ so $B$ has the cheaper estimated path through the frontier.

### Answer
Expand **B** first.

### Takeaway
The heuristic alone never decides A*. Add what has already been paid to what is still estimated, then choose the smaller total.
````

## Practice questions

```quiz
{
  "questions": [
    {
      "q": "Which heuristic condition guarantees A* graph search (with a closed set and no node reopening) finds an optimal path?",
      "options": ["$h(n)=1$ everywhere", "Admissible only", "Consistent: $h(n) \\le c(n, n') + h(n')$", "Always overestimating true cost"],
      "answer": 2,
      "why": "Consistency (monotonicity) ensures $f(n)$ is non-decreasing along any path, so the first time A* expands any node — including the goal — its cost is optimal."
    },
    {
      "q": "On a graph with varying positive edge weights, why is BFS not guaranteed to return the cheapest path?",
      "options": ["BFS requires an admissible heuristic", "BFS minimises number of edges (unit step cost), not sum of edge weights", "BFS is incomplete on finite graphs", "BFS uses $O(bd)$ space"],
      "answer": 1,
      "why": "BFS stops at the shallowest goal by hop count; Uniform-Cost Search expands by lowest cumulative path cost $g(n)$ and guarantees optimality for non-negative costs."
    },
    {
      "q": "What is logically equivalent to the negation $\\neg(P \\to Q)$?",
      "options": ["$P \\to \\neg Q$", "$\\neg P \\lor Q$", "$P \\land \\neg Q$", "$\\neg P \\land \\neg Q$"],
      "answer": 2,
      "why": "Since $P \\to Q \\equiv \\neg P \\lor Q$, applying De Morgan's law flips it to $P \\land \\neg Q$ — the only truth assignment where an implication fails."
    },
    {
      "q": "In constraint satisfaction backtracking, what does the Minimum Remaining Values (MRV) heuristic choose next?",
      "options": ["The variable with the fewest legal values left in its domain", "The value that eliminates the fewest choices for neighbours", "The variable with the largest initial domain", "Any variable already assigned"],
      "answer": 0,
      "why": "MRV fails fast by picking the most constrained unassigned variable first, shrinking the search tree early."
    }
  ]
}
```

## Glossary

- **Heuristic (`h(n)`)** — fast estimated remaining cost from state `n` to a goal.
- **Admissible** — heuristic that never overestimates the true minimum remaining cost.
- **Consistent** — heuristic obeying the triangle inequality `h(n) ≤ cost(n, n') + h(n')`.
- **Model** — a truth assignment (interpretation) that makes a logical formula `True`.
- **CSP** — Constraint Satisfaction Problem defined by variables, domains, and constraints.

## Wrapping up

For search problems, write out the state definition and evaluation function `f(n)` before tracing expansions. For logic, rewrite implications into `¬P ∨ Q` before negating; for CSPs, pick the variable ordering (MRV) and propagation check (Forward Checking or AC-3) cleanly—once the representation is clear, the arithmetic is easy.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [Artificial Intelligence: A Modern Approach — Stuart Russell and Peter Norvig](https://aima.cs.berkeley.edu/)
- [Search, Logic, and CSPs — NPTEL Artificial Intelligence](https://nptel.ac.in/courses/106102064)
