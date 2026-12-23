# Storage, Replication & Consistency in AI Systems

Every production AI app handles three distinct kinds of state: structured business records (users, billing, permissions), large binary files (PDFs, images, audio, full execution logs), and searchable indexes (semantic vectors and keyword text). Stuffing everything into one table—or splitting stores without understanding connection limits, replication lag, and update order—causes crashed servers, leaked tenant data, and `"I just uploaded that file, why can't the bot see it?"` bugs.

This tutorial covers practical storage architecture for AI engineers, connecting relational fundamentals in [GATE DBMS Notes](../tutorials/gate-da-dbms-warehousing.md) with distributed storage trade-offs and [Vector Database Architecture](../tutorials/vector-databases-internals.md).

```callout
**In one sentence:** keep transactional state in SQL, large blobs in Object Storage, and vectors in an index—then design explicitly for connection pooling, read scaling, and the consistency lag between writing a document and indexing it.
```

## Fundamentals: three data shapes, three storage engines

Before choosing specific vendors, it helps to ground the four storage primitives every AI system combines:

- **SQL (Structured Query Language) relational database (e.g., PostgreSQL):** Stores structured rows in rigid tables with **ACID (Atomicity, Consistency, Isolation, Durability)** transactions—meaning multi-step updates either succeed completely together or roll back cleanly with zero partial corruption.
- **NoSQL ("Not Only SQL") store (e.g., DynamoDB, MongoDB, Redis):** Trades complex multi-table joins for flexible **schemaless** records (rows do not need fixed columns) or sub-millisecond **KV (Key-Value)** lookups with automatic **TTLs (Time-To-Live)** expiration timers.
- **Object storage (e.g., Amazon S3, Google Cloud Storage, Cloudflare R2):** Flat, ultra-cheap, durable file storage for raw PDFs, audio, images, and **JSONL (JSON Lines—one JSON record per line)** dumps (`~$0.02/GB/month`).
- **Search & vector indexes:** Specialized data structures built for **BM25 (Best Matching 25)** keyword search and **ANN (Approximate Nearest Neighbor)** vector search—fast similarity lookup across millions of numeric **embeddings** (meaning-capturing vectors).

Trying to store 50 MB PDFs inside SQL rows bloats backups, while trying to enforce billing and **ACLs (Access Control Lists—who is allowed to read what)** inside an eventually consistent vector store creates security leaks.

## Picking the right store for each AI data shape

| Data type | Best store | Why | Avoid putting it in |
| --- | --- | --- | --- |
| **Users, tenants, ACLs, runs, billing** | **SQL (Postgres)** | ACID transactions, foreign keys, strong consistency | Eventual-consistency NoSQL without transactions |
| **Raw PDFs, audio, images, batch JSONL, trace dumps** | **Object storage (S3 / GCS / R2)** | Cheap, durable, handles multi-MB/GB blobs cleanly | Relational DB `BYTEA` (binary blob) columns or message queues |
| **Session cache & rate-limit counters** | **In-memory KV (Redis / Valkey)** | Sub-millisecond reads, TTLs, atomic counters | Disk-backed SQL on every hot token check |
| **Embeddings & semantic search** | **Vector index (`pgvector` / Qdrant)** | Fast ANN similarity + metadata pre-filtering | Raw SQL scans over unindexed float arrays |
| **Append-only chat logs & telemetry** | **Partitioned SQL / NoSQL / columnar** | Time-partitioned writes, cheap archival to S3 | Unpartitioned transactional tables |

### Trade-off: single Postgres + `pgvector` vs. split stores

- **Start simple with SQL (Postgres + `pgvector`):** `pgvector` is a Postgres extension that adds vector columns and ANN indexes right inside your relational database. Keeping user ACLs and document embeddings in one ACID database removes sync bugs until vector scale (`>5M–10M` chunks) justifies a dedicated vector database.
- **When NoSQL fits:** High-throughput key-value lookups, schemaless agent event streams, or globally replicated session state where single-key speed matters more than joins.
- **Always offload blobs to Object Storage:** Save raw PDFs, extracted Markdown, and screenshots in S3/GCS, and store only the `s3://bucket/key` **URI (Uniform Resource Identifier)** plus a **`sha256`** (cryptographic content fingerprint) in Postgres.

## Connection pooling: why async AI workers break Postgres

Every open PostgreSQL connection consumes dedicated memory and an OS process on the database server, so Postgres caps total connections via `max_connections` (often `100–200`).

An AI orchestrator built with **async** (asynchronous non-blocking I/O) workers can launch `500` concurrent tasks at once. If a handler opens a database transaction, calls an LLM API for `4` seconds while still holding the DB socket idle, and then writes the reply, `500` concurrent users instantly exhaust `max_connections`—even when database CPU sits below `10%`.

Two rules prevent connection storms:

1. **Never hold a DB connection open across an LLM or external HTTP call:** Read context → close/release connection → call LLM → acquire connection → write result.
2. **Place a connection pooler in front of Postgres:** Tools like **`PgBouncer`** (running in *transaction pooling* mode) sit between your app servers and Postgres, multiplexing hundreds of short app queries over a small, bounded pool of real database connections.

## Replication, read replicas, and sharding

As data and traffic grow beyond one server, databases scale along two axes:

- **Read replicas:** One **primary** database accepts all writes and copies changes asynchronously to one or more **read replicas** that serve read-heavy dashboards, analytics, and exports. Because copying is asynchronous, replicas trail the primary by milliseconds to seconds (**replication lag**). Never route **read-your-own-writes** flows (such as immediately reading back a prompt or billing status a user just saved) to a lagging replica.
- **Partitioning vs. sharding:**
  - **Table partitioning (single DB):** Splits one huge table (like `llm_traces`) by `created_at` month inside one Postgres server so old months can be dropped or archived cheaply.
  - **Horizontal sharding (multi-node):** Splits rows across separate database machines using a **shard key** (such as `tenant_id` in multi-customer software). Keeping all of one customer's rows on a single shard preserves fast local joins and avoids slow cross-machine transactions.

## CAP theorem and eventual consistency in RAG

In distributed storage, the **CAP theorem** states that during a network **Partition (`P`)**—when servers cannot reach one another—a system must choose between **Consistency (`C`)** (every read returns the newest write) and **Availability (`A`)** (every reachable node still answers, even with stale data).

The **PACELC** extension adds what happens *Else* (when the network is healthy): distributed systems still trade **Latency (`L`)** against **Consistency (`C`)**. To stay fast and cheap, AI ingestion pipelines routinely choose **eventual consistency**—updates propagate asynchronously so indexes catch up seconds later.

```mermaid
graph TD
    U[/"User uploads<br/>policy.pdf"/] --> S3[("Object<br/>storage")]
    U --> DB[("Postgres<br/>status=pending")]
    S3 -.->|"async worker"| CH("Chunk +<br/>embed")
    CH --> V[("Vector<br/>index")]
    CH --> DB2[("Postgres<br/>status=ready")]
```

Eventual consistency bites AI teams in two common ways:

1. **Ingestion lag:** A user gets HTTP `200 OK` ("success") on PDF upload, immediately asks a question, and hears *"I don't see that document"* because background chunking and embedding takes `8` seconds.
2. **Dual-write drift:** Writing a delete or edit to Postgres succeeds while the separate HTTP call to the vector database times out—leaving an orphan record with missing embeddings or a deleted confidential file still appearing in RAG answers.

**Two clean fixes:**
- Surface explicit document state (`pending → indexing → ready`) in the UI instead of pretending indexing is instantaneous.
- Use the **transactional outbox pattern**: inside the *same* ACID Postgres transaction that saves or deletes a document, insert a row into an `outbox_jobs` table. A background relay reads `outbox_jobs` and updates the vector store **idempotently** (safely repeatable without duplicate side effects) so SQL and the vector index always converge.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `FATAL: sorry, too many clients already` | Async workers holding DB connections open during `4s` LLM calls | Release connections before external calls and deploy `PgBouncer` |
| Deleted document still cited in RAG answers | Deleted SQL row without syncing the vector index (dual-write drift) | Drive deletes through a transactional outbox keyed by `doc_id` |
| User uploads PDF and immediate query misses it | Eventual consistency lag between upload and async embedding | Display `indexing` state or pass fresh extracted text directly until `ready` |
| User saves settings, refresh shows old value | Reading immediately from an asynchronous read replica | Route read-your-own-writes requests to the primary DB |
| Database backups and queries crawl | Multi-MB PDFs or huge JSON traces stored inside SQL columns | Move payloads to Object Storage; keep only S3 URIs and metadata in SQL |

## A checklist

- Are raw PDFs, images, audio, and trace dumps stored in Object Storage rather than SQL rows?
- Are database transactions closed before making any LLM or external tool call?
- Is there a connection pooler (`PgBouncer` or bounded pool) sized safely below Postgres `max_connections`?
- Do write-then-read user paths hit the primary DB rather than an eventually consistent read replica?
- Is vector-index syncing driven by an idempotent outbox job keyed by `doc_id` + content hash?

## Worked example

````worked
title: Preventing connection exhaustion and stale RAG reads in a multi-worker app

### Problem
A RAG app runs `20` FastAPI pods (`max_pool=15` connections each) against a Postgres + `pgvector` instance (`max_connections=150`), and reads document status from a read replica (`~1.5s` lag). During a traffic spike, the app crashes with `too many clients`, and users who upload a file and click "Ask now" immediately get empty answers.

### Given
`20` pods × `15` max connections = `300` potential DB connections vs. `max_connections = 150`; handlers currently wrap `SELECT ...` → `await openai.chat(...)` (`4s`) → `INSERT ...` inside one DB session; status checks read from the lagging replica.

### Find
Two architectural fixes for connection storms and two for upload-to-query consistency.

### Step: Fix connection exhaustion (`300` > `150`)
First, split the handler so DB reads and writes never stay open across the `4s` LLM call—holding a connection for `~5ms` instead of `4,005ms` boosts effective concurrency by `~800×`. Second, deploy `PgBouncer` (transaction pooling, server pool `= 100`) in front of Postgres so `20` pods safely share `100` backend sockets (`< 150`).

### Step: Fix upload-to-query consistency
Write `(doc_id, s3_uri, status='indexing')` plus an `outbox` event inside one primary-DB transaction. Route status polling and immediate post-upload reads to the **primary** DB (not the `1.5s`-lagging replica), and disable "Ask about this doc"—or temporarily pass raw extracted text—until the worker commits `status='ready'`.

### Answer
Close DB connections before LLM calls + add `PgBouncer`, and combine primary-DB reads with an outbox-backed `indexing → ready` state machine.

### Takeaway
Connection pools fail when slow I/O (LLM calls) sits inside DB sessions, and async RAG pipelines fail when UI expectations assume instant strong consistency.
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
      "why": "Read-your-own-writes paths must hit the primary (or wait for Log Sequence Number catch-up) rather than an eventually consistent replica."
    }
  ]
}
```

## Glossary

- **ACID** — relational transaction guarantees (Atomicity, Consistency, Isolation, Durability).
- **Connection pooling (`PgBouncer`)** — reusing a small, bounded set of open DB connections across many short transactions.
- **Object storage** — flat key-value blob stores (S3, GCS, R2) optimized for durability and cheap storage of large files.
- **Read replica** — a read-only copy of a primary database fed asynchronously to scale read throughput.
- **Sharding** — splitting rows horizontally across independent database machines by a shard key such as `tenant_id`.
- **CAP / PACELC** — distributed trade-offs between Consistency, Availability, and Latency under partitions or normal operation.
- **Eventual consistency** — updates propagate asynchronously so replicas and indexes converge after a brief lag window.
- **Transactional outbox** — saving pending index-sync jobs in the same ACID transaction as the primary metadata write.

## Wrapping up

Choose storage by data shape: Postgres for transactional truth and tenant ACLs, Object Storage for blobs and artifacts, Redis for hot ephemeral counters, and vector indexes for retrieval. Keep LLM calls outside DB sessions, pool connections, and make async indexing lag explicit in your pipeline. Next, look at how queues and rate limits protect those systems under load in [Resilience, Rate Limiting, Queues & Backpressure](../tutorials/resilience-queues-backpressure.md).

## Sources

- Kleppmann, M., *Designing Data-Intensive Applications*, O'Reilly — replication lag, partitioning/sharding, eventual consistency, and derived indexes.
- PostgreSQL & PgBouncer Documentation, [Connection Pooling](https://www.pgbouncer.org/) — transaction-mode pooling and `max_connections` sizing.
- Brewer, E., [CAP Twelve Years Later: How the "Rules" Have Changed](https://ieeexplore.ieee.org/document/6133253), IEEE Computer 2012 — latency vs. consistency trade-offs.
