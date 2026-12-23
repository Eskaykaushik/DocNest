# GATE DA: Programming, Data Structures & Algorithms Notes

A **data structure** is a way of organizing data in memory (like a list, dictionary, or graph) so certain lookups or updates stay fast. An **algorithm** is a step-by-step recipe that transforms input data into a desired output.

Programming, Data Structures, and Algorithms (**DSA**) is the largest subject block in GATE DA—roughly **21 of the 85 subject marks**. Questions reward knowing how fast operations scale and picking the right Python structure without over-engineering.

```callout
**In one sentence:** pick the data structure that matches how you access the data, then check that your loops do not accidentally turn linear work into quadratic work.
```

## Fundamentals: Big-O notation and hashing

**Big-O notation** describes how an algorithm's runtime or memory grows as input size `n` gets large, ignoring constant multipliers and small terms. `O(1)` means constant time (same work whether `n = 10` or `n = 10,000,000`), `O(log n)` halves the problem each step, `O(n)` visits each item once, and `O(n²)` compares roughly every pair of items.

A **hash table** (used by Python `dict` and `set`) converts each key into an array slot index using a hash function, giving `O(1)` average lookup. A **hash collision** happens when two different keys land on the same slot; if many keys collide, lookup degrades toward `O(n)` in the worst case.

## Python primitives and when to reach for them

Choosing the right built-in container solves most Python coding questions cleanly:

| Need | Python structure | Cost & plain-English why |
| --- | --- | --- |
| Indexed sequence | `list` | `O(1)` index lookup; `O(n)` to insert or delete at the front because items shift |
| Key-to-value lookup | `dict` | `O(1)` average lookup via hashing |
| Unique membership | `set` | `O(1)` average `x in s` check (avoids scanning a list) |
| Frequency counts | `collections.Counter` | `O(n)` single-pass tally of items |
| Default buckets | `collections.defaultdict` | Auto-creates missing keys (great for adjacency lists) |
| Top `k` largest/smallest | `heapq` (`nlargest` / `heappush`) | **Heap**: a binary tree where parent ≤ children (or ≥), giving `O(n log k)` top-`k` |
| Queue / double-ended | `collections.deque` | **Deque** (double-ended queue): `O(1)` append and `popleft()` at both ends |

Even small syntax choices affect memory. A **generator expression** like `sum(x * x for x in xs)` streams values one at a time in `O(1)` extra space, whereas a **list comprehension** `[x * x for x in xs]` builds an entire second `O(n)` list first.

## Decision map: matching a problem to a structure or algorithm

```mermaid
graph TD
    Q["What does the<br/>question ask?"] -->|"Fast membership<br/>or counting"| H("dict / set /<br/>Counter — O(1)")
    Q -->|"FIFO queue or<br/>sliding window"| D("collections.deque<br/>O(1) both ends")
    Q -->|"Top-k items or<br/>priority order"| HP("heapq min-heap<br/>O(n log k)")
    Q -->|"Graph shortest path<br/>or dependencies"| G("Check graph<br/>edges & cycles")
    G -->|"Unweighted<br/>edges"| B[/"BFS — O(V + E)"/]
    G -->|"Weights >= 0"| DJ[/"Dijkstra —<br/>O((V+E) log V)"/]
    G -->|"No cycles<br/>(DAG)"| TS[/"Topological Sort<br/>via DFS/Kahn"/]
```

## Graphs, trees, and DAGs

A **graph** models connections using **vertices** (`V`, nodes) linked by **edges** (`E`). A **tree** is a connected graph with no cycles, and a **DAG (Directed Acyclic Graph)** is a directed graph with one-way arrows and zero cycles—the standard shape for task dependencies, course prerequisites, and ML compute pipelines.

Because a DAG has no cycles, you can arrange its vertices in a **topological order** so every prerequisite appears before the tasks that depend on it. On general graphs, two foundational traversals visit vertices in `O(V + E)` time:

- **BFS (Breadth-First Search)** explores neighbors layer by layer using a queue (`deque`), guaranteeing the fewest-edge path in an unweighted graph.
- **DFS (Depth-First Search)** follows one branch as deep as possible before backtracking (using recursion or an explicit stack), ideal for cycle detection and topological sorting.

For weighted graphs with non-negative edge costs, **Dijkstra's algorithm** uses a priority queue (heap) to expand the closest unvisited vertex first. For grouping connected clusters or spotting cycles in undirected edges, **Union-Find** (Disjoint Set Union) merges and checks sets in nearly `O(1)` **amortised** time (average cost per step across a sequence of operations).

## Complexity reference table

| Operation | Time complexity |
| --- | --- |
| Binary search in a sorted array | `O(log n)` |
| Hash lookup (`dict`/`set`), average case | `O(1)` |
| Hash lookup, worst case (all keys collide) | `O(n)` |
| Merge sort / Quicksort average | `O(n log n)` |
| Quicksort worst case (bad pivots) | `O(n²)` |
| BFS / DFS on an adjacency-list graph | `O(V + E)` |
| Dijkstra with a binary heap | `O((V + E) log V)` |
| Matrix multiplication, standard nested loops | `O(n³)` |

Whenever you spot `if x in items` inside a loop over `items`, pause immediately. If `items` is a `list`, each check scans up to `n` elements (`O(n²)` total); switching `items` to a `set` drops total work to `O(n)`.

## Pattern recognition and sorting

| Question shape | First tool to try |
| --- | --- |
| "Count how often each item appears" | `Counter` |
| "Top `k` frequent / smallest `k`" | `heapq` |
| "Shortest path, all edges equal weight" | BFS with `deque` |
| "Weighted shortest path, weights ≥ 0" | Dijkstra with heap |
| "Task scheduling with prerequisites" | DAG topological sort |
| "Detect a cycle or group components" | DFS colors or Union-Find |
| "Sliding window maximum" | Monotonic `deque` |

```callout
**GATE nuance:** recursion is clean to read, but Python's default call-stack recursion limit is roughly `1000` frames. For deep trees or long chains on a **NAT** (Numerical Answer Type) trace, an iterative `while` loop with an explicit list stack is safer than `sys.setrecursionlimit`.
```

Python's `sorted(items, key=...)` uses Timsort, which is a **stable sort**—equal keys keep their original relative order. Passing a tuple key like `(-count, name)` sorts by descending count and breaks ties alphabetically in one line:

```python
rows = [("b", 2), ("a", 2), ("c", 5)]
print(sorted(rows, key=lambda row: (-row[1], row[0])))
```

## Trade-offs: choosing the right tool

| Choice | When to use it | When to skip or switch |
| --- | --- | --- |
| **Merge sort** vs **Quicksort** | Use Merge sort when you need guaranteed `O(n log n)` worst-case and **stability** | Use Quicksort in memory-tight arrays where average `O(n log n)` in-place speed beats extra `O(n)` buffer space |
| **BFS** vs **DFS** | Use BFS for shortest unweighted paths (needs `O(V)` queue space for wide graphs) | Use DFS for cycle checks, topological sort, or deep narrow trees (`O(h)` stack space) |
| **`list`** vs **`deque`** | Use `list` for random indexing `arr[i]` and appending at the right end | Use `deque` whenever you pop or insert at the left end (`popleft()`) |
| **`set`/`dict`** vs **sorted `list`** | Use `set`/`dict` for `O(1)` exact key lookup | Use a sorted `list` + `bisect` (`O(log n)`) when you need range queries or sorted iteration |

## Common pitfalls

- Mutating a Python `list` (removing or inserting elements) while iterating forward over it—indices shift and skip elements.
- Using `list.pop(0)` as a queue—each pop shifts every remaining element (`O(n)` per pop, `O(n²)` total); use `deque.popleft()`.
- Assuming a Python `dict` keeps keys sorted—it preserves **insertion order**, not alphabetical or numeric order.
- Mixing up Python division operators: `3 / 2` returns float `1.5`, while floor division `3 // 2` returns integer `1`.
- Confusing `sorted(a)` (returns a new sorted list) with `a.sort()` (sorts in place and returns `None`).

## Worked example

````worked
title: Top-k frequent codes from a stream

### Problem
A logging service emits error codes and needs the two most frequent codes from a large stream without keeping a second full copy.

### Given
Codes `["429", "429", "500", "404", "429", "500"]`, with $k=2$.

### Find
The two most frequent codes and their counts.

### Step: Count once, then keep only the top k
```python
from collections import Counter
import heapq

codes = ["429", "429", "500", "404", "429", "500"]
counts = Counter(codes)
print(heapq.nlargest(2, counts.items(), key=lambda item: item[1]))
```

### Step: Read the result
The counter is `{"429": 3, "500": 2, "404": 1}`, so the leaders are `("429", 3)` and `("500", 2)`.

### Step: Reason about scale
Counting is $O(n)$; the heap selection is $O(m\log k)$ for $m$ distinct codes, and only $k$ entries are kept after counting.

### Answer
`[("429", 3), ("500", 2)]`.

### Takeaway
GATE wants the complexity argument, not just the printed pair: count in one pass, then keep only the top $k$.
````

## Practice questions

```quiz
{
  "questions": [
    {
      "q": "Repeatedly emptying a Python `list` of length $n$ with `while q: q.pop(0)` takes how much time in total?",
      "options": ["$O(1)$", "$O(\\log n)$", "$O(n)$", "$O(n^2)$"],
      "answer": 3,
      "why": "`list.pop(0)` shifts all remaining elements left ($O(n)$ per pop), yielding $O(n^2)$ across $n$ pops. Use `collections.deque.popleft()` for $O(1)$ per step ($O(n)$ total)."
    },
    {
      "q": "What does `sorted([('b', 2), ('a', 2), ('c', 5)], key=lambda r: (-r[1], r[0]))` return?",
      "options": ["`[('a', 2), ('b', 2), ('c', 5)]`", "`[('c', 5), ('b', 2), ('a', 2)]`", "`[('c', 5), ('a', 2), ('b', 2)]`", "`None`"],
      "answer": 2,
      "why": "Key `-r[1]` puts `5` (`-5`) first, then ties at `-2` break ascending by `r[0]`, placing `'a'` before `'b'`."
    },
    {
      "q": "Which algorithm finds the shortest path (fewest edges) in an unweighted graph in $O(V + E)$ time?",
      "options": ["Depth-first search (DFS)", "Breadth-first search (BFS)", "Bellman-Ford", "Kruskal's algorithm"],
      "answer": 1,
      "why": "BFS explores vertices level by level in non-decreasing distance from the source, finding unweighted shortest paths in $O(V + E)$."
    },
    {
      "q": "Given `a = [3, 1, 2]; b = a.sort()`, what is `b` in Python?",
      "options": ["`[1, 2, 3]`", "`[3, 1, 2]`", "`None`", "Raises a `TypeError`"],
      "answer": 2,
      "why": "`list.sort()` mutates the list in place and returns `None`; use `sorted(a)` when you need a new sorted list."
    }
  ]
}
```

## Glossary

- **Big-O notation** — upper bound describing how time or space scales as input size `n` grows.
- **Amortised cost** — average cost per operation over a sequence, even if occasional operations are expensive.
- **Stable sort** — sorting method where equal keys preserve their original input order.
- **Heap** — tree structure where every parent dominates its children (root is always min or max).
- **Hash collision** — two distinct keys map to the same hash bucket, slowing lookup if unresolved.
- **DAG** — Directed Acyclic Graph; a one-way graph with no cycles, supporting topological order.

## Wrapping up

For every practice problem you code, write the Big-O time and space complexity right beside your solution. In GATE DA, a correct program paired with the wrong complexity is still a wrong answer—and because DSA is the heaviest subject in the paper, revisit it both first and last.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [Python documentation — collections](https://docs.python.org/3/library/collections.html)
- [Thomas Cormen et al., *Introduction to Algorithms*](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/)
