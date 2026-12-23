# Vector Database Architecture & Retrieval Storage

Calling `.query()` on a local **Chroma** collection (a lightweight embedded vector database) in [Building RAG Pipelines](../tutorials/rag.md) hides everything that happens when your document chunks grow from `500` to `50 million` across hundreds of customers (**tenants**). At scale, comparing a query against every stored vector stops fitting your response-time budget, access-control rules collide with search indexes, and memory bills dominate your architecture.

This tutorial opens up the storage engine behind production vector search.

```callout
**In one sentence:** vector databases trade tiny amounts of recall for millisecond latency using approximate nearest-neighbor (ANN) indexes and vector compression—and the hardest engineering problem in production is combining them cleanly with metadata filters, updates, and tenant isolation.
```

## Fundamentals: vectors, similarity, and filters

Before diving into index engines, four core ideas define how vector storage works:

- **Embedding vector:** a fixed-length list of numbers (often `384` to `3,072` **32-bit floats**, called `float32`, taking 4 bytes each) representing a chunk's meaning in space.
- **Cosine distance:** a geometric measure of the angle between two vectors—smaller distance means closer meaning.
- **Recall:** the percentage of truly closest matches that a fast index actually finds compared to checking every single vector.
- **Metadata filters:** structured attributes stored beside each vector (like `tenant_id`, `doc_type`, or `updated_at`) used to restrict which chunks a user is allowed to see.

## Why brute-force search hits a wall

**Exact k-nearest-neighbor** (flat / brute-force) search scans every stored vector to find the `k` closest matches to a query. For 1 million `1,536`-dimensional `float32` vectors:

- **Raw vector memory:** `1,000,000 × 1,536 × 4 bytes ≈ 6.14 GB` (just for the numbers, before index overhead or text payloads).
- **Per-query work:** `1.5 billion` multiply-add math operations for a single query.

At `100K` vectors, brute force is fast and exact (`100%` recall). At `10M+` vectors with strict latency budgets (`<50 ms`) and concurrent users, you need an **Approximate Nearest Neighbor (ANN)** index—an index structure that skips most of the dataset to return near-exact matches in milliseconds.

## Core vector index families

| Index type | How it searches | Memory footprint | Recall vs. speed trade-off | Best fit |
| --- | --- | --- | --- | --- |
| **Flat (Exact)** | Scans every vector | `1×` raw vectors | `100%` recall; linear `O(N)` latency | `<100K` vectors, or per-tenant tiny shards |
| **IVF (Inverted File)** | Groups vectors into `nlist` clusters via **k-means** (centroid grouping); scans only the top `nprobe` clusters | Low (`~1.05×`) | Fast build, small **RAM** (working memory); recall sensitive to `nprobe` | Disk/RAM-constrained corpora with `IVF-PQ` (clustered + compressed) |
| **HNSW (Hierarchical Navigable Small World)** | Multi-layer proximity graph; greedily hops toward closer neighbors | High (`1.5×–2.5×` due to graph edges) | State-of-the-art latency + `95%+` recall | In-memory low-latency RAG (`<50M` vectors/node) |
| **DiskANN / Vamana** | Graph index laid out for fast **NVMe SSD** (high-speed flash disk) page reads | Very low RAM (compressed vectors in RAM, full vectors on SSD) | Slightly higher **p95** (95th-percentile) latency (`10–30ms`) at `10×` lower RAM cost | `100M+` scale when RAM is too expensive |

In **HNSW**, two build-time settings and one query-time setting control the speed-versus-accuracy curve:

- **`M`** (graph links stored per node, typically `16–48`): higher `M` improves recall on high-dimensional vectors at the cost of RAM and build time.
- **`efConstruction`** (`100–400`): how thoroughly the index searches while wiring graph links during indexing.
- **`efSearch`** (query-time **beam width**—how many candidate paths stay open during search): raise it to buy higher recall at higher latency without rebuilding the index.

## Quantization: fitting vectors into memory

**Quantization** shrinks each number in a vector from 32 bits down to 16, 8, or 1 bit so far more vectors fit in RAM. Just like LLM weights, embedding vectors rarely need 32-bit precision just to preserve relative rankings:

| Compression | Bytes per `1536`-d vector | Memory savings | Typical recall impact |
| --- | --- | --- | --- |
| **FP32 (raw 32-bit float)** | `6,144 B` | `1×` | Baseline |
| **FP16 / BF16 (16-bit float)** | `3,072 B` | `2×` | Virtually zero |
| **SQ8 (Scalar INT8 — 8-bit integer per dimension)** | `1,536 B` | `4×` | `<1%` recall drop |
| **Binary (1-bit — keep only +/- sign)** | `192 B` | `32×` | Noticeable drop alone; great with FP32 **rescoring** |
| **PQ (Product Quantization — split vector into sub-chunks replaced by cluster IDs)** | `64–256 B` | `24×–96×` | Larger drop unless paired with oversampling + rescoring |

The standard production pattern is **two-stage search (rescoring)**: traverse the HNSW or DiskANN index using fast **INT8 or binary vectors** to fetch a wider shortlist of `50–100` candidates, then **rescore** only those candidates against full-precision `FP16/FP32` vectors stored on disk or in a column store. You get `4×–10×` RAM savings while keeping `98%+` of exact recall.

## The hard problem: metadata filtering

Real RAG queries are almost never global nearest-neighbor searches—they filter by `tenant_id`, `acl_group` (access permissions), `doc_type`, or `updated_at >= ...`. Combining filters with ANN graph indexes fails in two opposite ways:

```mermaid
graph TD
    Q[/"Query +<br/>filter"/] --> PRE("Pre-filter:<br/>bitmap first")
    Q --> POST("Post-filter:<br/>ANN first")
    PRE --> S1[("Exact scan or<br/>filtered HNSW")]
    POST --> S2[("Global ANN<br/>top-K")]
    S2 --> F2("Apply filter")
    F2 -.->|"few survive!"| EMPTY[/"Under-filled<br/>results"/]
```

- **Post-filtering** runs global HNSW first (`top_k=20`), then drops chunks that fail `tenant_id = "acme"`. If `acme` owns only `1%` of the corpus, you may return **0 results** even when matching documents exist.
- **Pre-filtering** evaluates a **bitmap** (a compact bit array marking which rows match the metadata filter) first, then skips disallowed nodes during HNSW traversal (or falls back to an exact scan if the filtered set is small, say `<5,000` chunks). Skipping too many disallowed nodes inside an HNSW graph can disconnect paths unless the engine uses **filtered-HNSW** (like **ACORN**, which checks filters inline while keeping alternate hops open) or **per-tenant partitioning**.

## Sharding, replication, and updates

A production vector store separates **write ingestion** from **read serving** using immutable **segments**—similar to **LSM-style** (Log-Structured Merge-tree) storage engines:

1. **Mutable buffer (WAL + memtable):** New chunks append to a **Write-Ahead Log (WAL)** for crash safety and a small exact-search in-memory buffer (**memtable**) so fresh uploads are searchable right away.
2. **Background segment compaction:** Once a segment grows, a background worker builds an HNSW/IVF graph and merges **tombstones** (deletion markers) from deleted or updated documents.
3. **Sharding & replicas:** **Sharding** splits data across machines—either by `tenant_id` (isolating noisy neighbors and keeping per-tenant filters local) or by document hash (spreading huge single-tenant corpora across nodes). Add read **replicas** (copies of shards) when query volume (**QPS**, Queries Per Second)—not corpus size—is the bottleneck.

Notice the consistency trade-off: **asynchronous segment indexing** creates an **eventual consistency window** (a brief delay between writing a file and seeing it inside the compiled graph). If a user uploads a PDF and immediately asks a question about it, your app must either wait for ingestion acknowledgment or include the mutable buffer in search.

## Choosing your storage architecture

You do not always need a dedicated distributed vector database:

- **`pgvector` / Postgres + hybrid SQL:** Best when your corpus is `<5M–10M` chunks and you need strict **transactional consistency** (all-or-nothing updates avoiding **dual-write** sync bugs between two databases), complex SQL joins, or **ACLs** (Access Control Lists) alongside relational tables.
- **Dedicated vector DB (Qdrant, Milvus, Weaviate, Pinecone, Turbopuffer):** Best when you need tens of millions of vectors, DiskANN/binary rescoring, multi-shard horizontal scaling, or high-QPS streaming updates.
- **Search engine with dense + BM25 (Elasticsearch / OpenSearch):** Best when exact keyword matching (**BM25**) and dense vectors are equally critical and you want one system for [Hybrid Search and Reranking](../tutorials/hybrid-search-reranking.md).

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Filtered queries return fewer than `top_k` results | Post-filtering after global ANN | Switch to pre-filtering, filtered-HNSW, or per-tenant partitions |
| RAM bill explodes as corpus grows | Uncompressed FP32 vectors + full HNSW edges | Enable SQ8/binary quantization + rescoring, or DiskANN |
| Newly uploaded docs missing from answers | Async indexing lag / stale segments | Surface ingestion status or query the mutable buffer |
| Recall drops silently after tuning | `efSearch` or `nprobe` set too low | Measure `recall@k` against brute force on a golden query set |
| Updates leave ghost chunks or slow queries | Tombstones accumulating in HNSW | Schedule segment compaction and delete old versions by `doc_id` |
| One big tenant slows everyone down | Shared global index with no shard isolation | Partition large tenants into dedicated shards or collections |

## A checklist

- Have you sized raw vector memory (`N × dim × bytes`) plus `1.5×–2×` HNSW graph overhead?
- Did you test `recall@k` of your ANN + quantization settings against exact brute-force search?
- Are security/tenant filters applied **before or inside** search—never as an unsafe post-filter?
- Is there a re-indexing / deletion plan (`doc_id` tombstones and compaction) when source docs change?
- Does the UX handle the ingestion delay between file upload and index visibility?

## Worked example

````worked
title: Sizing RAM and choosing an index for a 20M-chunk multi-tenant RAG store

### Problem
A SaaS knowledge platform stores `20,000,000` text chunks across `2,000` customer tenants (`1,536`-dim embeddings). Budget caps vector RAM at `64 GB`, queries require `p95 < 40 ms` with strict `tenant_id` isolation, and the largest tenant has `500,000` chunks. Can you fit uncompressed FP32 HNSW in RAM, and what architecture works?

### Given
`N = 20,000,000`; `dim = 1,536`; `FP32 = 4 B/dim`; HNSW graph overhead (`M=16`) ≈ `~150 B/vector`; RAM budget = `64 GB`.

### Find
Uncompressed FP32 HNSW RAM requirement vs. SQ8/Binary + Disk or partitioned layout.

### Step: Compute uncompressed FP32 HNSW RAM
Raw FP32 vectors: `20M × 1,536 × 4 B = 122.88 GB`.
Graph edges (`~150 B/vector`): `20M × 150 B = 3.0 GB`.
Total ≈ `125.9 GB` — nearly **2× over** the `64 GB` budget before metadata payloads.

### Step: Apply Scalar Quantization (SQ8) + rescoring
Quantize in-memory search vectors to `INT8` (`1 B/dim`): `20M × 1,536 × 1 B = 30.72 GB` + `3.0 GB` graph = **`33.72 GB`** (well inside `64 GB`), keeping original FP16/FP32 vectors on NVMe SSD for top-50 rescoring.

### Step: Partition by tenant size to solve filtering & noisy neighbors
Place the top few huge tenants (`>100K` chunks) in dedicated tenant-scoped shards/collections, and pack small tenants into shared shards using **pre-filtered HNSW** with `tenant_id` payload indexes.

### Answer
Use **SQ8-quantized HNSW in RAM (`~34 GB`) with SSD rescoring** and **tenant-aware shard partitioning** instead of global FP32 HNSW.

### Takeaway
Quantization + two-stage rescoring cuts vector RAM by `3×–4×` with minimal recall loss, while tenant-aware partitioning keeps metadata filters fast and safe.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why can post-filtering after a global ANN search silently return zero results even when matching documents exist?",
      "options": ["Cosine similarity returns negative numbers", "If the global top-K vectors all belong to other tenants or categories, the filter drops every candidate after search finishes", "HNSW deletes metadata fields", "SQ8 quantization removes tenant IDs"],
      "answer": 1,
      "why": "Global ANN finds the top-K nearest vectors across the whole corpus; selective filters can eliminate all K candidates afterward."
    },
    {
      "q": "How does two-stage search (INT8/binary HNSW + FP32 rescoring) reduce memory without sacrificing much recall?",
      "options": ["It trains a new embedding model per query", "Compressed vectors stay in RAM for fast graph traversal of the top ~100 candidates, and full-precision vectors on disk rescore only that small shortlist", "It drops half the dimensions permanently", "It replaces embeddings with BM25"],
      "answer": 1,
      "why": "Reading full-precision vectors from disk for only 50–100 candidates adds ~1–2ms while keeping RAM usage 4×–32× smaller."
    },
    {
      "q": "When does `pgvector` inside Postgres often beat adding a separate distributed vector database?",
      "options": ["When you have 500M vectors and 10,000 QPS", "When your corpus is under a few million vectors and you need transactional consistency and SQL joins with relational ACLs", "When you never store metadata", "When you want zero SQL"],
      "answer": 1,
      "why": "Keeping embeddings in Postgres eliminates dual-write consistency bugs and lets relational ACLs/joins run in one transaction."
    }
  ]
}
```

## Glossary

- **ANN (Approximate Nearest Neighbor)** — index algorithms (HNSW, IVF, DiskANN) trading tiny recall loss for sub-linear search speed.
- **HNSW** — Hierarchical Navigable Small World graph, a multi-layer proximity graph for fast in-memory vector search.
- **IVF-PQ** — Inverted File index paired with Product Quantization to cluster and compress large vector sets.
- **SQ8 / Binary quantization** — compressing 32-bit float dimensions to 8-bit integers (`4×` smaller) or 1-bit signs (`32×` smaller).
- **Rescoring (oversampling)** — fetching a wider candidate pool using compressed vectors and re-ranking them with exact vectors.
- **Pre-filtering vs. post-filtering** — applying metadata constraints before/during ANN traversal vs. dropping non-matching rows after search.
- **Segment compaction** — merging small write buffers and removing deleted tombstones into optimized read-only index segments.

## Wrapping up

A vector database is a specialized storage engine balancing **recall, latency, RAM cost, and filter selectivity**. Size your vector footprint early, enforce tenant filters at the index level, measure `recall@k` against brute force whenever you tune compression, and combine vector search with lexical matching as covered in [Hybrid Search and Reranking](../tutorials/hybrid-search-reranking.md).

## Sources

- Malkov, Y. A., & Yashunin, D. A., [Efficient and robust approximate nearest neighbor search using Hierarchical Navigable Small World graphs](https://arxiv.org/abs/1603.09320), IEEE TPAMI 2018 — HNSW algorithm, `M`, `efConstruction`, and `efSearch`.
- Subramanya et al., [DiskANN: Fast Accurate Billion-point Nearest Neighbor Search on a Single Node](https://proceedings.neurips.cc/paper/2019/hash/09853c7fb1d3f8ee67a61b6bf4a7f8e6-Abstract.html), NeurIPS 2019 — SSD-backed Vamana graph search.
- Qdrant Documentation, [Filtering, Quantization & Storage](https://qdrant.tech/documentation/) — filterable HNSW, scalar/binary quantization, and rescoring.
- `pgvector` Documentation, [HNSW & IVFFlat Indexes](https://github.com/pgvector/pgvector) — Postgres-integrated vector indexing and iterative scans.
