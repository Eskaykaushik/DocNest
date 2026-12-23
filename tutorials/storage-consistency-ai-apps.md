# Storage, Replication & Consistency in AI Systems

Every production AI app touches three kinds of state: relational metadata (users, tenants, billing, permissions), unstructured artifacts (PDFs, images, audio, batch JSONL, full traces), and searchable indexes (vectors and BM25). Trying to stuff all three into one database—or splitting them without understanding replication, connection limits, and eventual consistency—creates silent data leaks, exhausted connections, and "I just uploaded that file, why can't the bot see it?" bugs.

This tutorial covers practical storage design for AI engineers, pairing the relational fundamentals in [GATE DBMS Notes](../tutorials/gate-da-dbms-warehousing.md) with distributed storage trade-offs and [Vector Database Architecture](../tutorials/vector-databases-internals.md).

```callout
**In one sentence:** keep transactional state in SQL, large blobs in Object Storage, and vectors in an index—then design explicitly for connection pooling, read scaling, and the consistency lag between writing a document and indexing it.
```

## Picking the right store for each AI data shape

| Data type | Best store | Why | Avoid putting it in |
| --- | --- | --- | --- |
| **Users, tenants, ACLs, runs, billing** | **SQL (Postgres)** | ACID transactions, foreign keys, strong consistency | Eventual-consistency NoSQL without transactions |
| **Raw PDFs, audio, images, batch JSONL, trace dumps** | **Object storage (S3 / GCS / R2)** | Cheap (`~$0.02/GB/mo`), durable, handles multi-MB/GB blobs | Relational DB `BYTEA` columns or message queues |
| **High-churn session cache & rate-limit counters** | **In-memory KV (Redis / Valkey)** | Sub-millisecond reads, TTLs, atomic counters | Disk-backed SQL on every hot token check |
| **Embeddings & semantic search** | **Vector index (`pgvector` / Qdrant / etc.)** | Fast ANN + hybrid filtering | Raw SQL scans over float arrays |
| **Append-only chat logs / high-write telemetry** | **Partitioned SQL / NoSQL / columnar** | Time-partitioned writes, cheap cold archival to S3 | Unpartitioned transactional tables |

## SQL vs. NoSQL vs. Object Storage in practice

- **Start with SQL (Postgres) for core app state.** Relational schemas protect tenant boundaries, billing ledgers, and prompt/eval versions with ACID guarantees. Adding `pgvector` keeps relational ACLs and embeddings in the same transaction until vector scale (`>5M–10M` chunks) justifies a dedicated vector DB.
- **When NoSQL fits:** High-throughput key-value lookups, flexible schemaless agent event logs, or globally replicated session documents where single-row latency matters more than multi-table joins (e.g., DynamoDB, Cassandra, MongoDB).
- **Always offload blobs to Object Storage.** Store raw uploaded PDFs, extracted markdown, agent screenshots, and batch JSONL shards in S3/GCS, and store only the `s3://bucket/key` URI plus `sha256` hash in Postgres.

## Connection pooling: why async AI workers break Postgres

An LLM orchestrator built with FastAPI or serverless functions can open `500` concurrent `async` tasks that wait 4 seconds on an LLM API while holding onto a database connection—exhausting Postgres's `max_connections` (often `100–200`) long before CPU hits 10%.

Two rules prevent connection storms:

1. **Never hold a DB transaction open across an LLM or external HTTP call.** Read context → close/release connection → call LLM → open connection → write result.
2. **Put a connection pooler (`PgBouncer` in transaction mode, or built-in pool limits) in front of Postgres**, especially when running horizontally scaled containers or serverless workers.

## Replication, read replicas, and sharding

As traffic grows, databases scale along two axes:

- **Read replicas:** One primary accepts writes; asynchronous replicas serve read-heavy queries (dashboard analytics, eval exports, admin search). Because replication is **asynchronous**, a replica can lag behind the primary by milliseconds to seconds (**replication lag**). Never route "read-your-own-writes" paths (like checking whether a user just paid or updated a prompt) to an async replica.
- **Partitioning & sharding:**
  - **Table partitioning (single DB):** Split huge tables (like `llm_traces` or `messages`) by `created_at` month so old partitions drop or archive to S3 cheaply.
  - **Horizontal sharding (multi-node):** Partition rows across independent database shards by a stable **shard key** (e.g., `tenant_id` in B2B SaaS). Keeping all of a tenant's data on one shard keeps per-tenant joins fast and prevents cross-shard distributed transactions.

## CAP theorem and eventual consistency in RAG

Under a network partition (`P`), a distributed data system trades **Consistency (`C`)**—every read sees the latest write—against **Availability (`A`)**—every non-failing node responds. Even without partitions, real-world AI pipelines routinely choose **eventual consistency** (**PACELC**: low latency vs. consistency) for throughput.

Where eventual consistency surprises AI teams:

```mermaid
graph TD
    U[/User uploads<br/>policy.pdf/] --> S3[(Object<br/>storage)]
    U --> DB[(Postgres<br/>status=pending)]
    S3 -.->|async worker| CH(Chunk +<br/>embed)
    CH --> V[(Vector<br/>index)]
    CH --> DB2[(Postgres<br/>status=ready)]
```

1. **Ingestion lag:** The user receives `200 OK` on upload, immediately asks a question, and gets *"I don't see that document"* because the async chunk-and-embed worker takes 8 seconds to update the vector store.
2. **Dual-write drift:** Writing to Postgres succeeds, writing to the vector DB fails—leaving an orphan record with no embeddings (or deleted docs still appearing in RAG answers).

**Fixes:**
- Surface explicit document state (`pending → indexing → ready`) in the UI instead of pretending indexing is synchronous.
- Use an **outbox pattern** (write an `index_jobs` row in the same Postgres transaction as the document record, then let a worker update the vector store idempotently) so Postgres and the vector index never drift silently.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `FATAL: sorry, too many clients already` | Serverless/async workers holding DB connections during LLM calls | Release connections before LLM calls + add `PgBouncer` |
| Deleted document still cited in RAG answers | Deleted SQL row without deleting vector chunks (dual-write drift) | Use transactional outbox / reconciliation job keyed by `doc_id` |
| User uploads PDF and immediate query misses it | Eventual consistency between upload and async embedding pipeline | Show `indexing` status or query fresh buffer directly |
| User updates prompt/settings, refresh shows old value | Reading from a lagging read replica right after write | Route read-your-own-writes traffic to the primary DB |
| Postgres backups and queries crawl | Multi-MB PDFs or huge JSON traces stored directly in SQL columns | Move payloads to Object Storage; store only URIs + metadata in SQL |

## A checklist

- Are large documents, images, and raw traces stored in Object Storage rather than SQL rows?
- Are database transactions closed before making any LLM or external tool call?
- Is there a connection pooler (`PgBouncer` / bounded pool) sized below Postgres `max_connections`?
- Do write-then-read paths read from the primary rather than an eventually consistent replica?
- Is vector-index syncing driven by an idempotent job/outbox keyed by `doc_id` + content hash?

## Worked example

````worked
title: Preventing connection exhaustion and stale RAG reads in a multi-worker app

### Problem
A RAG app runs `20` FastAPI pods (`max_pool=15` connections each) against a Postgres + `pgvector` instance (`max_connections=150`), and reads user documents from a read replica (`~1.5s` lag). During a traffic spike, the app throws `too many clients`, and users who upload a file and click "Ask now" immediately get empty answers.

### Given
`20` pods × `15` max connections = `300` potential DB connections vs. `max_connections = 150`; handlers currently wrap `SELECT ...` → `await openai.chat(...)` (`4s`) → `INSERT ...` in one DB session; document status reads hit the replica.

### Find
Two architectural fixes for connection storms and two for upload-to-query consistency.

### Step: Fix connection exhaustion (`300` > `150`)
First, split the handler so DB reads/writes never wrap the `4s` LLM HTTP call—holding a connection for `~5ms` instead of `4,005ms` increases effective concurrency `~800×`. Second, place `PgBouncer` (transaction pooling, server pool `= 100`) in front of Postgres so `20` pods safely share `100` backend connections (`< 150`).

### Step: Fix upload-to-query consistency
Persist `(doc_id, s3_uri, status='indexing')` plus an `outbox` task in the primary DB. Route the document-status polling and immediate post-upload checks to the **primary** DB (not the `1.5s`-lagging replica), and disable the "Ask about this doc" button—or fall back to passing the extracted text directly—until `status='ready'` is committed after embedding upsert.

### Answer
Release connections before LLM calls + deploy `PgBouncer`, and use primary reads + an `indexing → ready` state machine (backed by an outbox) for fresh uploads.

### Takeaway
Connection pools fail when slow I/O (LLM calls) sits inside DB sessions, and async RAG pipelines fail when UI expectations assume strong consistency.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why should an LLM endpoint NEVER hold a PostgreSQL connection open while awaiting a 4-second OpenAI/Anthropic API stream?",
      "options": ["PostgreSQL cancels queries after 2 seconds", "Holding scarce DB connections idle during slow external LLM calls quickly exhausts `max_connections` across concurrent requests", "SQL corrupts UTF-8 tokens", "PgBouncer rejects streaming JSON"],
      "answer": 1,
      "why": "A 5ms DB query held open across a 4s LLM call consumes 800× more connection-time, starving other users."
    },
    {
      "q": "What is the cleanest way to prevent Postgres and a separate vector database from drifting out of sync when documents are updated or deleted?",
      "options": ["Disable document deletion", "Use a transactional outbox in Postgres that queues idempotent vector upsert/delete jobs keyed by `doc_id`", "Run `VACUUM` every minute", "Switch to UDP"],
      "answer": 1,
      "why": "Writing the document change and an outbox job in one ACID transaction guarantees the async worker eventually converges the vector index."
    },
    {
      "q": "Why can reading from a read replica right after a user saves a prompt or uploads metadata cause confusing UX?",
      "options": ["Read replicas encrypt data differently", "Asynchronous replication lag means the replica may not yet contain the write that just succeeded on the primary", "Replicas drop foreign keys", "Read replicas cannot run SELECT"],
      "answer": 1,
      "why": "Read-your-own-writes paths must hit the primary (or wait for LSN catch-up) rather than an eventually consistent replica."
    }
  ]
}
```

## Glossary

- **Connection pooling** — reusing a bounded set of open DB sockets across many short transactions (e.g., via `PgBouncer`).
- **Object storage** — flat key-value blob stores (S3, GCS) optimized for durability and cheap storage of large unstructured files.
- **Read replica** — a read-only copy of a primary database fed asynchronously to scale read QPS.
- **Sharding** — horizontally splitting rows across independent database instances by a shard key such as `tenant_id`.
- **CAP theorem** — under a network partition, a distributed store chooses between linearizable consistency (`C`) and availability (`A`).
- **Eventual consistency** — updates propagate asynchronously so all replicas/indexes converge after a lag window.
- **Transactional outbox** — recording pending side-effect jobs in the same ACID transaction as the primary data change.

## Wrapping up

Choose storage by data shape: Postgres for transactional truth and tenant ACLs, Object Storage for blobs and artifacts, Redis for hot ephemeral state, and vector indexes for retrieval. Keep LLM calls outside DB transactions, pool connections, and make async indexing lag explicit in your pipeline. Next, look at how queues and rate limits protect those systems under load in [Resilience, Rate Limiting, Queues & Backpressure](../tutorials/resilience-queues-backpressure.md).

## Sources

- Kleppmann, M., *Designing Data-Intensive Applications*, O'Reilly — replication lag, partitioning/sharding, eventual consistency, and derived indexes.
- PostgreSQL & PgBouncer Documentation, [Connection Pooling](https://www.pgbouncer.org/) — transaction-mode pooling and `max_connections` sizing.
- Brewer, E., [CAP Twelve Years Later: How the "Rules" Have Changed](https://ieeexplore.ieee.org/document/6133253), IEEE Computer 2012 — latency vs. consistency trade-offs.
