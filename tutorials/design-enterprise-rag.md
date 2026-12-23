# Case Study: Multi-Tenant Enterprise RAG

Building **RAG (Retrieval-Augmented Generation)**—fetching relevant passages from private documents and pasting them into an LLM prompt—over `20` PDFs is an afternoon script. Serving RAG over `15 million` document **chunks** (short indexed text passages) across `1,200` paying organizations—where Tenant A's HR policy must never leak to Tenant B, new uploads appear reliably, and one customer's bulk onboarding never slows down everyone else's chat—is a complete distributed systems design problem.

This case study pulls together [Designing an AI System](../tutorials/system-design-method.md) and the four Systems Foundations tutorials into one end-to-end blueprint.

```callout
**In one sentence:** isolate tenants at every boundary (gateway quotas, outbox-synced storage, pre-filtered vector shards, and cache keys), separate interactive chat from async ingestion queues, and budget both latency per hop and Little's Law concurrency up front.
```

## Fundamentals: why enterprise RAG outgrows a prototype

A weekend RAG prototype puts all PDFs in one vector index and calls `similarity_search(query)` directly from the API route. Four real-world forces break that pattern in enterprise B2B software:

- **Multi-tenancy and ACLs (Access Control Lists):** Multiple **tenants** (customer organizations) share the platform, and even inside one company, employees have different permissions (`acl_groups`). Security must happen inside database/index queries, never in prompt instructions.
- **Dual-write consistency:** Deleting a PDF in **SQL (Structured Query Language)** while leaving its embeddings inside a separate vector database creates ghost citations from deleted confidential files.
- **Hybrid accuracy vs. latency:** Pure vector search misses exact part numbers or error codes, while heavy **rerankers** (second-stage models that re-score candidates) add latency if given too many chunks.
- **Noisy neighbors:** One customer uploading `5,000` PDFs at 10:00 AM can exhaust shared **TPM (Tokens Per Minute)** and **RPM (Requests Per Minute)** limits unless background ingestion sits in its own throttled queue.

## The situation

A B2B workspace product serves **1,200 customer organizations** (`~15M` total chunks across PDFs, Notion exports, and wikis; the largest single tenant owns `1.2M` chunks). Users ask grounded questions in a live chat sidebar and expect cited answers.

The workload constraints:

- **Latency:** **`p95`** (95th percentile) **TTFT (Time to First Token)** `<= 1.2s`, full streamed answer within `5s`; search + rerank hop `<= 180ms`.
- **Availability:** `99.9%` monthly **SLO (Service Level Objective)** with automatic fallback if the primary LLM provider degrades.
- **Security & Tenancy:** Zero cross-tenant retrieval or cache leaks; per-document `group_id` ACL checks.
- **Freshness:** Uploaded or deleted files sync reliably (`pending → indexing → ready`) without silent drift.
- **Traffic shape:** `40` peak **RPS (Requests Per Second)** interactive queries (`~160` concurrent streams at `4s` avg duration), plus spiky onboarding bursts (`5,000` PDFs uploaded at once).

## The architecture

```mermaid
graph TD
    U[/"User query<br/>or upload"/] --> GW("AI Gateway<br/>JWT + tenant limit")
    GW -->|"query"| ORCH("Stateless<br/>RAG API")
    GW -->|"upload"| S3[("Object<br/>storage")]
    ORCH --> DB[("Postgres +<br/>outbox")]
    ORCH --> V{{"Vector DB<br/>tenant pre-filter"}}
    ORCH --> BM{{"Lexical<br/>BM25"}}
    V --> RRF("RRF +<br/>reranker")
    BM --> RRF
    RRF --> CACHE[("Tenant-scoped<br/>cache")]
    RRF --> LLM(("Primary /<br/>fallback LLM"))
    DB -.->|"outbox job"| Q[("Ingestion<br/>queue")]
    Q --> W("Async chunk +<br/>embed worker")
    W --> V
    W --> BM
    W --> DLQ[("Dead-letter<br/>queue")]
```

Every component owns a clear boundary:

| Layer | Responsibility | Key system decision |
| --- | --- | --- |
| **AI Gateway** | **JWT** (signed identity token) auth, per-tenant RPM/TPM, **SSE (Server-Sent Events)** streaming (`proxy_buffering off`), model fallback | Isolates **noisy neighbors** (bursting tenants) and routes around `429`/`5xx` spikes |
| **Postgres + `PgBouncer`** | Users, `tenant_id`, doc metadata, ACL groups, transactional **outbox** (pending sync jobs table) | **`PgBouncer`** transaction pooling; DB connections close before any LLM call |
| **Object Storage (S3)** | Raw PDFs, extracted Markdown, trace dumps | Keeps large binary blobs out of SQL and message queues |
| **Vector DB + `BM25`** | **SQ8** (8-bit Scalar Quantized) **HNSW** (Hierarchical Navigable Small World) graph index + **SSD** (Solid-State Drive) rescoring + **BM25** (keyword search) | Dedicated shards for giant tenants; small tenants pre-filtered by `(tenant_id, acl_group)` |
| **Ingestion Queue + DLQ** | Chunking, embedding, atomic index updates | Separate quota from live chat; poison PDFs route to **DLQ (Dead-Letter Queue)** |

**Trade-off (when to keep it simpler):** If you serve `<50` tenants and `<5M` total chunks, skip separate vector clusters and run `pgvector` + Postgres full-text search inside one database—adopting dedicated HNSW shards only when memory or noisy giant tenants force the split.

## The four decisions that make or break it

### 1. Transactional outbox for SQL ↔ Vector consistency

Writing document metadata to Postgres and calling the vector DB directly in an HTTP handler fails whenever a crash or timeout happens between the two calls. Instead:

1. Upload the raw PDF to Object Storage (`s3://docs/{tenant}/{doc_id}.pdf`).
2. Inside **one Postgres transaction**, save `(doc_id, tenant_id, status='indexing', content_hash)` and an `outbox_events` row (`UPSERT_DOC` or `DELETE_DOC`).
3. An outbox relay pushes the job to the ingestion queue; the worker chunks, embeds, upserts with deterministic `chunk_id = doc_id:version:idx`, removes old version **tombstones** (deleted/superseded chunk markers), and commits `status='ready'` **idempotently** (safely repeatable on retries).

### 2. Tenant isolation in code—never in the prompt

Enforce `tenant_id` structurally in three layers:

- **Retrieval pre-filter:** Apply `tenant_id` and caller `acl_groups` inside the HNSW and BM25 search *before* scoring top neighbors ([Vector Database Architecture](../tutorials/vector-databases-internals.md)).
- **Semantic & prompt cache keys:** Hash `tenant_id + acl_signature + query/chunks` for any **semantic cache** (answer cache keyed by query meaning) so Tenant A never receives Tenant B's cached reply.
- **Traces & logs:** Scrub **PII (Personally Identifiable Information)** at the gateway and tag **OpenTelemetry spans** (structured timing records tracing each request hop) with `tenant_id` ([LLM Observability](../tutorials/llm-observability.md)).

### 3. Hybrid search with latency-budgeted reranking

Run **BM25 keyword search + dense SQ8 HNSW** in parallel (`top_k = 30` each, `~35ms`), combine lists using **RRF (Reciprocal Rank Fusion—merging ranked lists by position)**, and pass only the **top `25` candidates** to a **cross-encoder reranker** (a high-accuracy model scoring query + passage together, `~65ms`). Total retrieval stays under `180ms` before LLM **prefill** (reading the input prompt before generating the first token) begins ([Hybrid Search and Reranking](../tutorials/hybrid-search-reranking.md)).

### 4. Separate queues and quotas for chat vs. onboarding

Give live chat a dedicated **priority lane** (`75%` of embedding/LLM TPM budget) and run bulk ingestion under capped concurrency with exponential backoff + jitter and a DLQ ([Resilience, Rate Limiting, Queues & Backpressure](../tutorials/resilience-queues-backpressure.md)).

## Latency and capacity budget

| Hop / Resource | Target budget | Sizing note |
| --- | --- | --- |
| Gateway auth + rate limit | `15ms` | Redis token bucket (`RPM + TPM`) |
| Parallel BM25 + SQ8 HNSW + RRF | `45ms` | Pre-filtered by `tenant_id` + `acl_groups` |
| Cross-encoder rerank (top 25) | `65ms` | Skipped on simple single-doc lookups |
| LLM TTFT (cached system prefix) | `450ms` | Prefix-aware routing / sticky provider key |
| **Total p95 TTFT** | **`~575ms`** | Leaves `625ms` headroom under `1.2s` SLO |

Applying **Little's Law** ($L = \lambda \times W$, where $\lambda$ is arrival rate and $W$ is duration) at `40` peak RPS and `4.0s` average stream duration gives $L = 40 \times 4.0 = 160$ concurrent streaming connections (`~200` with `25%` burst headroom). Because FastAPI async handlers hold DB sockets only for the `~10ms` ACL check—never across the `4s` LLM stream—`PgBouncer` needs only `~25` pooled connections instead of `200+`.

## Failure paths

| Failure | Detection | Response |
| --- | --- | --- |
| Primary LLM `429` / `5xx` spike | Gateway circuit breaker | Fail over automatically to backup region or model |
| Vector shard slow or degraded | Retrieval timeout (`250ms`) | Degrade gracefully to BM25 keyword results so chat stays up |
| User queries freshly uploaded PDF | Postgres `status='indexing'` | UI shows `"Indexing in progress"` badge; optionally pass raw extracted text if short |
| Corrupt/encrypted PDF fails parsing | Worker fails `3` attempts | Route `doc_id` to DLQ, mark `status='failed'`, alert user |
| DB pool saturation | `PgBouncer` queue wait alert | Enforce short query timeouts (`2s`) and shed non-critical analytics reads |

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Cross-tenant leak in semantic cache | Cache key omitted `tenant_id` / `acl_groups` | Key caches on `(tenant_id, acl_hash, query_or_chunk_ids)` |
| Selective enterprise tenant gets `0` chunks | Post-filtering a global HNSW `top_k` | Pre-filter inside HNSW and assign dedicated shards for huge tenants |
| Deleted confidential doc still cited | SQL delete did not propagate to vector/BM25 | Drive deletes via transactional `outbox_events` + idempotent cleanup |
| Bulk customer onboarding breaks chat | Shared embedding/chat TPM quota | Split queues and reserve strict interactive TPM headroom |
| Streams stall at reverse proxy | Default proxy buffering + `60s` timeout | Set `X-Accel-Buffering: no`, `proxy_buffering off`, and `300s` read timeout |

## A checklist

- Are `tenant_id` and `acl_groups` enforced in DB queries, vector pre-filters, and cache keys?
- Are SQL metadata writes and vector indexing synchronized via a transactional outbox?
- Are interactive chat and bulk ingestion isolated into separate queues and TPM budgets?
- Is reverse-proxy buffering disabled and idle timeout raised on SSE streaming routes?
- Are DB sessions closed before calling the reranker or LLM?
- Have you sized worker concurrency, `PgBouncer`, and fallback providers for peak $L = \lambda \times W$?

## Worked example

````worked
title: Sizing vector RAM, DB connections, and fallback capacity for 1,200 tenants

### Problem
Your Enterprise RAG platform stores `15,000,000` chunks (`1,536`-dim embeddings). Peak interactive traffic is `40` req/s with `4.0s` average stream duration (`10ms` SQL ACL lookup per request, `4,000ms` LLM stream). You want vector RAM under `32 GB`, zero `max_connections` exhaustion on a `100`-connection Postgres instance, and zero chat downtime during a bulk `5,000`-PDF upload.

### Given
`N = 15M`, `dim = 1,536`; peak $\lambda = 40\text{ req/s}$; $W_{\text{stream}} = 4.0\text{ s}$; $W_{\text{sql}} = 0.01\text{ s}$; Postgres `max_connections = 100`.

### Find
Vector memory format (**FP32** [4 bytes/dim] vs. **SQ8** [1 byte/dim]), active DB connection concurrency vs. stream concurrency, and ingestion queue throttling cap.

### Step: Size vector RAM with SQ8 quantization + SSD rescoring
Raw **FP32** (32-bit floats: `15M × 1,536 × 4 B = 92.16 GB`) busts the `32 GB` cap. Switching HNSW search vectors to **SQ8 (`1 B/dim`)**:
`15M × 1,536 × 1 B = 23.04 GB` + `~2.2 GB` graph (`M=16`) = **`~25.2 GB` RAM**, keeping full **FP16** (16-bit floats) vectors on NVMe SSD to rescore top-50 candidates.

### Step: Compute stream concurrency vs. SQL connection concurrency (Little's Law)
Streaming HTTP slots needed: $L_{\text{stream}} = 40 \times 4.0 = \mathbf{160}$ concurrent SSE connections (`200` with `25%` burst headroom).
If DB sessions stayed open during streaming, `160 > 100` would crash Postgres immediately. Releasing connections after the `10ms` SQL ACL check drops active DB concurrency to:
$$L_{\text{sql}} = 40 \times 0.01 = \mathbf{0.4\text{ active DB connections on average}}$$
Backing `PgBouncer` with a pool size of `25` handles bursts comfortably well below `100`.

### Step: Cap bulk onboarding away from interactive TPM
If total embedding + LLM capacity is `1M TPM`, reserve `750K TPM` exclusively for interactive queries and cap the `5,000`-PDF ingestion workers at `250K TPM` with exponential backoff + jitter and a `3`-retry DLQ.

### Answer
Run **SQ8 HNSW (`~25.2 GB` RAM) + SSD rescoring**, **`200` async SSE slots + `25`-connection `PgBouncer`**, and **isolated interactive (`75%`) vs. ingestion (`25%`) TPM lanes**.

### Takeaway
Little's Law separates fast local I/O (`10ms` SQL) from slow external I/O (`4s` LLM streams): never let the slow hop hold locks or connections from the fast hop.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does a transactional `outbox` table in Postgres solve the \"deleted PDF still appears in RAG answers\" bug?",
      "options": ["It disables vector search", "Recording the document delete and the pending vector-delete job in one ACID transaction guarantees the async worker reconciles the vector store even if a network call initially fails", "It runs `DELETE` inside the LLM prompt", "It converts HNSW into BM25"],
      "answer": 1,
      "why": "Dual-writing to SQL and a separate vector DB without an outbox breaks whenever one write succeeds and the other fails."
    },
    {
      "q": "At `40` peak RPS with `4s` LLM streams and `10ms` Postgres ACL checks, why can a `25`-connection `PgBouncer` pool serve `160+` concurrent users cleanly?",
      "options": ["Because SSE compresses SQL rows", "Because DB connections are acquired only for the `10ms` lookup ($L = 40 \\times 0.01 = 0.4$ active connections) and released before awaiting the `4s` LLM stream", "Because Postgres ignores `max_connections` with `pgvector`", "Because `PgBouncer` caches LLM answers"],
      "answer": 1,
      "why": "Releasing DB connections before slow external LLM calls keeps database concurrency tiny even when hundreds of streams are open."
    },
    {
      "q": "In a multi-tenant RAG system, what happens if semantic caching hashes only the user's question text?",
      "options": ["Latency drops to 0ms safely", "Tenant B can be served a cached answer generated from Tenant A's private documents", "HNSW stops filtering", "Tokens double"],
      "answer": 1,
      "why": "Every cache key in a multi-tenant app must include `tenant_id` (and ACL permissions) to prevent cross-tenant data leaks."
    }
  ]
}
```

## Glossary

- **Transactional outbox** — writing pending index-sync jobs inside the same ACID database transaction as document metadata changes.
- **Pre-filtering** — applying `tenant_id` and ACL bitmaps inside vector search *before* ranking top-k neighbors.
- **SQ8 + SSD rescoring** — compressing in-memory vectors to 8-bit integers for fast search, then re-scoring top candidates using higher-precision vectors on SSD.
- **RRF (Reciprocal Rank Fusion)** — rank-based method combining BM25 keyword matches and vector similarity results.
- **Noisy neighbor** — one tenant's traffic burst saturating shared quotas, queues, or shards for other customers.
- **Little's Law ($L = \lambda \times W$)** — concurrency equals arrival rate multiplied by time spent in that stage.

## Wrapping up

Enterprise RAG succeeds when the surrounding systems are boring and explicit: isolate tenants at gateways, caches, and pre-filtered vector shards; synchronize SQL and search indexes with an outbox; separate chat queues from bulk ingestion; and apply Little's Law separately to fast DB queries and slow token streams. Revisit [AI Gateways & Load Balancing](../tutorials/ai-gateways-load-balancing.md), [Storage & Consistency](../tutorials/storage-consistency-ai-apps.md), and [SLOs & Multi-Tenant Reliability](../tutorials/slos-capacity-multi-tenant.md) for deeper drills on each layer.

## Sources

- Kleppmann, M., *Designing Data-Intensive Applications* — transactional outbox, derived indexes, and partitioning.
- Malkov & Yashunin, [HNSW](https://arxiv.org/abs/1603.09320) — graph-based ANN indexing.
- Cormack et al., [Reciprocal Rank Fusion](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf), SIGIR 2009 — rank-based hybrid fusion.
- Beyer et al., *Site Reliability Engineering* — SLOs, error budgets, and load shedding.
