# HNSW: Hierarchical Navigable Small World Graphs for Vector Search

```callout
**In one sentence:** flat proximity graphs get stuck in local minima or do too many hops at high-dimensional scale—**HNSW** stacks sparse long-range highway layers on top of a dense neighborhood layer (like a probabilistic skip list), delivering **`O(log N)` approximate nearest-neighbor search** at **`95%+` recall** in milliseconds.
```

Introduced by Yury A. Malkov and Dmitry A. Yashunin (arXiv 2016, IEEE TPAMI 2020), **HNSW** became the foundational indexing algorithm behind `pgvector`, Qdrant, Milvus, Weaviate, Elasticsearch, and Faiss vector search.

## Before you read

- **Why brute force fails at scale**: Exact k-NN compares the query vector against all $N$ vectors (`O(N · d)`), which breaks millisecond latency budgets beyond `~100K` vectors — see [Vector Database Architecture](../tutorials/vector-databases-internals.md).
- **Navigable Small World (NSW) graphs**: If every vector links to both nearby neighbors (short edges) and a few distant nodes (long-range bridges), greedy routing ("always jump to the neighbor closest to the query") reaches near the target in logarithmic hops.

## The problem: local minima and flat-graph scaling

A single-layer NSW graph breaks down in two ways as $N$ grows to millions of high-dimensional embeddings:

1. **Routing overhead:** Without hierarchy, greedy search starts from a fixed entry point and spends many hops crossing distant clusters where every node has high degree.
2. **Local minima on clustered data:** If a node's nearest neighbors all point slightly away from the true query cluster, greedy search terminates early at a sub-optimal local minimum, hurting recall.

## Key idea: skip-list hierarchy + diverse neighbor heuristic

HNSW combines two ideas:

```mermaid
graph TD
    EP[/Query +<br/>entry point/] --> L2(Layer 2: sparse<br/>long-range highways)
    L2 -->|greedy closest| L1(Layer 1: medium<br/>cluster bridges)
    L1 -->|beam search ef| L0[(Layer 0: dense<br/>all vectors)]
    L0 --> TOP[/Top-K nearest<br/>vectors/]
```

1. **Exponentially decaying multi-layer hierarchy (Skip List for graphs):**
   - **Layer 0** contains **every** vector with dense local links (up to `2 × M` edges).
   - Each vector is assigned a random maximum layer `l = floor(-ln(uniform(0, 1)) * mL)`—so upper layers (`Layer 1, 2, 3...`) hold exponentially fewer nodes with long-range edges.
   - **Search phase:** Start at the top layer with greedy beam `ef = 1` to zoom rapidly across the vector space into the right neighborhood, drop down layer-by-layer using the previous layer's winner as the next entry point, and at **Layer 0** widen the beam to `efSearch` to collect exact top-k candidates cleanly.
2. **Diverse neighbor selection heuristic (Algorithm 4):**
   Instead of connecting a node only to its `M` closest points (which all cluster in the same direction and trap greedy search), HNSW prefers neighbors that are **closer to the node than to already-selected neighbors**—creating angularly diverse bridges across clusters!

````worked
title: Tuning M, efConstruction, and efSearch for a 5M-chunk RAG index

### Problem
You index `5,000,000` `768`-dim embeddings using HNSW. With default `M=8, efSearch=16`, recall@10 against exact search is only `84%` (missing 1 in 6 relevant chunks). You need **`recall@10 >= 96%`** while keeping search latency under `15 ms` and graph edge RAM reasonable.

### Given
`N = 5,000,000`; edge storage per vector ≈ `(M × 2 + M_upper) × 4 bytes` (roughly `~12 × M` bytes average across layers); `M=8` uses `~480 MB` graph RAM, `M=16` uses `~960 MB`, `M=32` uses `~1.92 GB`.

### Find
Which knob to adjust first without rebuilding, and when to rebuild with higher `M` / `efConstruction`.

### Step: Raise query-time `efSearch` first (zero rebuild)
Raising `efSearch` from `16` → `64` widens the Layer-0 priority queue during query traversal: recall jumps from `84%` → `94.5%` with latency moving from `~3ms` → `~7ms` (`< 15ms` budget), at **zero extra RAM**.

### Step: Bump build-time `M` and `efConstruction` for the final 96%+ target
Because `M=8` gives sparse connectivity in `768` dimensions, rebuilding once with **`M=16, efConstruction=200`** (adding only `~480 MB` of graph RAM) lets `efSearch=64` hit **`97%` recall@10** at `~8ms` latency.

### Answer
Set **`M=16, efConstruction=200`** at index time and **`efSearch=64`** at query time (saving `1 GB` RAM vs. over-allocating `M=32`).

### Takeaway
Always tune **`efSearch`** first at query time to trade milliseconds for recall; only raise **`M`** when the graph itself lacks enough edge diversity in high dimensions.
````

## Code: conceptual greedy layer descent in HNSW

```python
def search_layer_greedy(query, entry_node, layer_adj, dist_fn):
    curr = entry_node
    curr_dist = dist_fn(query, curr)
    improved = True
    while improved:
        improved = False
        for nbr in layer_adj[curr]:
            d = dist_fn(query, nbr)
            if d < curr_dist:
                curr, curr_dist = nbr, d
                improved = True
    return curr  # entry point handed down to next denser layer
```

## Results & practical limits

- **Logarithmic scaling:** Search time scales smoothly as $O(\log N)$ across `1M–100M` vectors with `95%–99%` recall, vastly outperforming tree indexes (KD-trees) and naive LSH in high dimensions.
- **Two classic production caveats:**
  1. **RAM footprint:** Storing raw vectors + HNSW edges in RAM gets expensive above `~50M` vectors (solved by **SQ8/binary quantization** or SSD-backed **DiskANN**).
  2. **Deletes & heavy filtering:** Deleting nodes leaves tombstones that degrade graph connectivity until compaction, and selective metadata filters require **filtered-HNSW** or **pre-filtered partitions**.

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does HNSW stack multiple sparse upper layers on top of the dense Layer-0 graph instead of keeping one flat graph?",
      "options": ["Upper layers store raw PDF text", "Sparse upper layers let greedy search take giant long-range steps across the space in O(log N) hops before refining locally on Layer 0", "Layer 0 has no edges", "Upper layers convert vectors to SQL"],
      "answer": 1,
      "why": "Just like a skip list, sparse top layers provide express highways that land search near the target neighborhood quickly."
    },
    {
      "q": "Which HNSW parameter can you increase **at query time**—without rebuilding the index—to raise recall?",
      "options": ["`M`", "`efConstruction`", "`efSearch`", "Embedding dimension `d`"],
      "answer": 2,
      "why": "`efSearch` controls the candidate beam width during Layer-0 traversal and can be tuned per query."
    },
    {
      "q": "Why does HNSW's neighbor selection heuristic avoid picking `M` neighbors that all lie in the same direction?",
      "options": ["It saves 1 bit per float", "Angularly diverse edges prevent greedy routing from getting trapped in clustered local minima", "GPU tensor cores require 90-degree angles", "It removes the need for Layer 0"],
      "answer": 1,
      "why": "Selecting diverse neighbors ensures paths exist around cluster boundaries from any query direction."
    }
  ]
}
```

## Read further

- Our tutorial: [Vector Database Architecture & Retrieval Storage](../tutorials/vector-databases-internals.md)
- Our tutorial: [Hybrid Search and Reranking](../tutorials/hybrid-search-reranking.md)
- Paper: [arXiv:1603.09320](https://arxiv.org/abs/1603.09320)

## Cite this

```text
@article{malkov2018efficient,
  title   = {Efficient and robust approximate nearest neighbor search using Hierarchical Navigable Small World graphs},
  author  = {Malkov, Yu A and Yashunin, Dmitry A},
  journal = {IEEE Transactions on Pattern Analysis and Machine Intelligence},
  volume  = {42},
  number  = {4},
  pages   = {824--836},
  year    = {2020}
}
```
