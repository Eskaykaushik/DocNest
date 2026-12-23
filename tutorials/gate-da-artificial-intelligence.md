# GATE DA: Artificial Intelligence Notes

Artificial Intelligence carries about 11 marks in the GATE DA paper. The questions are not about chatbots — they are about search, heuristics, logic, inference, and constraint satisfaction. These topics reward a clean state-space description and careful bookkeeping over clever code.

```callout
**In one sentence:** define the state, the actions, and the goal test first; then pick the search strategy whose guarantees match the question.
```

## State-space search

A search problem has five parts:

| Part | Meaning | Route-finding example |
| --- | --- | --- |
| States | Configurations of the world | A city |
| Initial state | Where you start | Origin city |
| Actions | What you can do | Take a road |
| Transition model | Result of an action | Road takes you to another city |
| Goal test | How you know you are done | At the destination |

A **solution** is a path from the initial state to a goal state. Search algorithms differ in which path they expand first, whether they remember visited states, and what they can prove about the path they return.

## Uninformed search

| Strategy | Order | Complete? | Optimal? | Space |
| --- | --- | --- | --- | --- |
| Breadth-first | Shallowest first | Yes | Yes for unit costs | O(bᵈ) |
| Depth-first | Deepest first | No | No | O(bd) |
| Uniform-cost | Lowest path cost first | Yes | Yes for non-negative costs | O(bᵈ) |
| Iterative deepening | Depth-limited, increasing limit | Yes | Yes for unit costs | O(bd) |
| Bidirectional | From both ends | Yes | Yes when used carefully | O(b^(d/2)) |

`b` is the branching factor and `d` is the shallowest solution depth. Breadth-first search is simple but memory-hungry; depth-first search is frugal but can wander forever in an infinite branch. Iterative deepening combines DFS memory with BFS completeness.

```callout
**MSQ trap:** "complete" means it finds a solution when one exists. "optimal" means it finds the *best* solution. An algorithm can have one property without the other.
```

## Informed search and A*

A heuristic `h(n)` estimates the cost from node `n` to the goal. A* orders nodes by:

`f(n) = g(n) + h(n)`

where `g(n)` is the cost already paid to reach `n`. A* is complete and optimal when the heuristic is **admissible** (`h(n)` never overestimates the true cost) and, for graph search with repeated states, **consistent** (`h(n) ≤ c(n, n') + h(n')`).

| Heuristic property | Consequence |
| --- | --- |
| Admissible | A* returns an optimal solution |
| Consistent | First goal expansion is optimal; no reopening needed |
| Overestimating | Fast, but optimality is lost |
| `h(n) = 0` | A* degenerates to uniform-cost search |

A larger admissible heuristic is usually better because it explores fewer nodes. For route finding, straight-line distance is admissible; for the 8-puzzle, Manhattan distance and misplaced-tile count are standard choices.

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

## Adversarial search

Minimax models two players who alternate turns. One maximises the score, the other minimises it. Alpha-beta pruning cuts branches that cannot affect the final decision, reducing the effective branching factor without changing the answer — provided the move ordering and cut conditions are implemented correctly.

For games with chance or hidden information, expectimax and belief states replace the clean minimax tree. GATE questions usually stay with deterministic, perfect-information examples.

## Logic and inference

| Concept | Form | Meaning |
| --- | --- | --- |
| Proposition | `P` | A statement that is true or false |
| Conjunction | `P ∧ Q` | Both true |
| Disjunction | `P ∨ Q` | At least one true |
| Implication | `P → Q` | False only when `P` is true and `Q` is false |
| Biconditional | `P ↔ Q` | Same truth value |
| Valid | Always true under every interpretation | A tautology |
| Satisfiable | True under at least one interpretation | Has a model |

Two equivalences are worth memorising:

- `P → Q ≡ ¬P ∨ Q`
- `¬(P → Q) ≡ P ∧ ¬Q`

First-order logic adds objects, predicates, variables, and quantifiers. `∀x Loves(x, mom)` says everyone loves their mother; `∃x Loves(x, mom)` says somebody does. Inference rules such as Modus Ponens (`P`, `P → Q` ⇒ `Q`) and Universal Instantiation let an agent derive new facts from a knowledge base.

## Constraint satisfaction problems

A CSP has variables, domains, and constraints. A solution assigns every variable a value from its domain without violating any constraint.

| Technique | Idea |
| --- | --- |
| Backtracking | Assign one variable, recurse, undo on failure |
| Forward checking | Remove inconsistent values from unassigned neighbours |
| Arc consistency (AC-3) | Repeatedly make every arc consistent |
| Minimum Remaining Values | Choose the most constrained variable next |
| Least Constraining Value | Try the value that rules out the fewest options |
| Backjumping | Jump back to the variable that caused the conflict |

Map colouring, scheduling, Sudoku, and the n-queens problem are the standard GATE shapes. Constraint propagation often matters more than raw search order.

## Common pitfalls

- Using A* with an overestimating heuristic and still claiming optimality.
- Ignoring repeated states in graph search.
- Confusing BFS completeness with BFS optimality under arbitrary costs — that is uniform-cost search's job.
- Reading `P → Q` as causation rather than a truth-functional rule.
- Forgetting that AC-3 detects many contradictions but does not solve every CSP by itself.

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

- **Heuristic** — a rule-of-thumb estimate that guides search.
- **Admissible** — never overestimates the remaining cost.
- **Consistent** — satisfies `h(n) ≤ c(n, n') + h(n')`.
- **Model** — an interpretation that makes a formula true.
- **CSP** — a problem defined by variables, domains, and constraints.

## Wrapping up

For search questions, write the state space and the evaluation function before tracing expansions. For logic questions, convert implications and negate carefully. For CSPs, decide which variable to assign and which propagation to apply. The arithmetic is easy once the representation is right.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [Artificial Intelligence: A Modern Approach — Stuart Russell and Peter Norvig](https://aima.cs.berkeley.edu/)
- [Search, Logic, and CSPs — NPTEL Artificial Intelligence](https://nptel.ac.in/courses/106102064)
