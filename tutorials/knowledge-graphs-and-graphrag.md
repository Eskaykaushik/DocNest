# Knowledge Graphs & GraphRAG: From Triples to Multi-Hop Retrieval

**Vector search** (finding text chunks whose numerical embeddings are closest to your question) excels at locating a single paragraph that sounds like your query. It breaks the moment your question spans three relationships across four documents—like *"Which suppliers sell parts containing restricted chemicals to products launched after 2025?"* or *"What are the top recurring themes across 10,000 customer escalation tickets?"*

A **Knowledge Graph (KG)** stores facts as **typed entities connected by explicit relationships** instead of disconnected text chunks. Paired with an [Ontology](../tutorials/ontology-driven-architecture.md) (a formal blueprint defining allowed entity types and relationships) and [Hybrid Search](../tutorials/hybrid-search-reranking.md), KGs power **GraphRAG**—a retrieval pattern combining **multi-hop traversal** (walking step by step across linked facts) with vector similarity.

```callout
**In one sentence:** a Knowledge Graph turns buried facts into an explicit network of `(Entity)-[RELATION]->(Entity)` links with provenance and timestamps, letting LLMs traverse multi-hop paths and corpus-wide themes instead of guessing across isolated chunks.
```

## Fundamentals: nodes, edges, hops, and provenance

If you have never built a graph database before, four concepts explain how Knowledge Graphs work:

- **Entities (nodes) and relationships (edges):** an entity is a real-world noun (`Acme Polymers`, `MedPump Pro`), and a relationship is a directed verb link connecting two entities (`SUPPLIES`, `PART_OF`).
- **Multi-hop traversal:** following one relationship edge from node A to node B is `1 hop`; chaining multiple links across separate documents (`Supplier → Material → Component → Product`) is a **multi-hop** path.
- **Provenance:** metadata attached to every entity or edge recording *where* the fact came from (source file, row, page number, and timestamp).
- **GraphRAG vs. plain vector RAG:** plain vector search treats every chunk as an isolated island and only retrieves top-`k` local matches; GraphRAG retrieves connected subgraphs (for multi-hop lookups) or precomputed cluster summaries (for corpus-wide questions).

## Anatomy of a Knowledge Graph (Click nodes to trace)

Unlike a bag of 512-token chunks, a Knowledge Graph preserves **who connects to what, why, and from which source document**. Drag nodes around, click any entity-type chip to filter, or click a node/edge to inspect its properties and trace `1-hop` / `2-hop` paths:

```kg
{
  "title": "Supply Chain & Compliance Knowledge Graph",
  "height": 450,
  "types": {
    "Supplier": { "color": 4, "badge": "SUP" },
    "Material": { "color": 2, "badge": "MAT" },
    "Component": { "color": 3, "badge": "CMP" },
    "Product": { "color": 5, "badge": "PRD" },
    "Regulation": { "color": 1, "badge": "REG" },
    "Document": { "color": 8, "badge": "DOC" }
  },
  "nodes": [
    { "id": "acme", "label": "Acme Polymers", "type": "Supplier", "props": { "tier": "Primary", "country": "DE" } },
    { "id": "nordic", "label": "Nordic Seal Co", "type": "Supplier", "props": { "tier": "Secondary", "country": "SE" } },
    { "id": "ptfe", "label": "PTFE-400", "type": "Material", "props": { "class": "Fluoropolymer", "pfas": true } },
    { "id": "seal", "label": "Valve Seal X2", "type": "Component", "props": { "sku": "VS-X2" } },
    { "id": "pump", "label": "MedPump Pro", "type": "Product", "props": { "line": "EU-Medical", "status": "Active" } },
    { "id": "eu_ban", "label": "EU PFAS Ban", "type": "Regulation", "props": { "effective": 2026, "region": "EU" } },
    { "id": "bom", "label": "BOM_2026_v3.csv", "type": "Document", "props": { "row": 418, "verified": true } },
    { "id": "reg_pdf", "label": "EU_Reg_2026.pdf", "type": "Document", "props": { "page": 4 } }
  ],
  "edges": [
    { "from": "acme", "to": "ptfe", "label": "SUPPLIES", "props": { "since": 2024, "confidence": 0.98 } },
    { "from": "nordic", "to": "seal", "label": "ASSEMBLED_BY", "props": { "lead_days": 12 } },
    { "from": "ptfe", "to": "seal", "label": "USED_IN", "props": { "mass": "12g/unit", "doc": "BOM_2026_v3#418" } },
    { "from": "seal", "to": "pump", "label": "PART_OF", "props": { "qty": 2 } },
    { "from": "eu_ban", "to": "ptfe", "label": "RESTRICTS", "props": { "deadline": "2026-07-01" } },
    { "from": "bom", "to": "seal", "label": "EVIDENCES", "dashed": true, "props": { "row": 418 } },
    { "from": "reg_pdf", "to": "eu_ban", "label": "EVIDENCES", "dashed": true, "props": { "page": 4 } }
  ]
}
```

Notice three properties that plain vector chunks lack:

1. **Multi-hop reachability:** Even though `Acme Polymers` and `EU PFAS Ban` never appear in the same PDF, a 3-hop path connects them deterministically (`Acme Polymers → PTFE-400 ← EU PFAS Ban`).
2. **Edge semantics & qualifiers:** Links carry direction, type (`SUPPLIES`, `RESTRICTS`), and properties (`since 2024`, `12g/unit`).
3. **Chunk provenance:** Every entity and edge points back to the exact source document (`BOM_2026_v3.csv`) so the LLM cites verifiable evidence.

## RDF Triples vs. Labeled Property Graphs (LPG)

Two data models dominate Knowledge Graphs. **RDF (Resource Description Framework)** is a W3C web standard that stores every fact as a three-part **triple** `(subject, predicate, object)`—typically written in **Turtle** syntax and queried with **SPARQL** (a SQL-like graph query language). A **Labeled Property Graph (LPG)**—used by databases like Neo4j and Memgraph and queried with **Cypher** (an ASCII-art pattern-matching language)—lets both nodes and edges directly carry type labels and key-value attribute maps.

Choosing the right model early saves months of migration pain:

```mermaid
graph TD
    subgraph "RDF Triple Store (W3C)"
        RS["ex:AcmePolymers"] -->|"ex:supplies"| RO["ex:PTFE_400"]
        ST["ex:SupplyEvent_91<br/>(Reified node)"] -->|"rdf:subject"| RS
        ST -->|"rdf:object"| RO
        ST -->|"ex:sinceYear"| Y["2024^^xsd:integer"]
    end
    subgraph "Labeled Property Graph (Neo4j / Memgraph)"
        LS["Supplier<br/>name: Acme Polymers"] -->|"SUPPLIES<br/>{since: 2024, conf: 0.96}"| LO["Material<br/>code: PTFE-400"]
    end
```

| Dimension | RDF Triplestore (`Turtle` / `SPARQL`) | Labeled Property Graph (`Neo4j` / `Cypher`) |
| --- | --- | --- |
| **Core primitive** | Atomic `(subject, predicate, object)` triples | Nodes with labels/properties + edges with properties |
| **Metadata on edges** | Needs **reification** (a helper node representing the link itself) or `RDF-star` (`<<s p o>>` nested triples) | Native key-value maps directly on every edge (`{since: 2024}`) |
| **Schema & reasoning** | Built-in **OWL 2** (logical inference rules) & **SHACL** (shape validation) | Lightweight node/edge constraints; logic lives in app code |
| **Global identifiers** | Dereferenceable **IRIs** (`https://...` web-style global IDs) for cross-org linking | Internal/custom string IDs (`tenant:entity_id`) |
| **Best fit** | Linked open data, life sciences, strict W3C ontologies | Product GraphRAG, fraud/ops/supply-chain apps, fast multi-hop traversals |

```cypher tabs
// Labeled Property Graph (Cypher): suppliers affected by 2026 EU restrictions
MATCH (s:Supplier)-[sup:SUPPLIES]->(m:Material)<-[r:RESTRICTS]-(reg:Regulation)
WHERE reg.region = "EU" AND sup.valid_to IS NULL
RETURN s.name AS supplier, m.code AS material, sup.since AS since, reg.name AS rule
ORDER BY supplier;
```

```sparql tabs
# RDF Triple Store (SPARQL): equivalent multi-hop traversal
PREFIX : <http://example.org/supply#>

SELECT ?supplier ?material ?rule WHERE {
  ?s   a :Supplier ; :name ?supplier ; :supplies ?m .
  ?m   a :Material ; :code ?material .
  ?reg a :Regulation ; :region "EU" ; :name ?rule ; :restricts ?m .
}
ORDER BY ?supplier
```

## Building a Knowledge Graph with LLMs

Extracting a clean KG from messy PDFs, tickets, and emails is harder than prompting `"extract entities and relations"`. Without strict controls, an LLM creates `"Acme"`, `"Acme Corp"`, and `"ACME Polymers Inc."` as three disconnected islands—destroying multi-hop recall.

```mermaid
graph TD
    subgraph "1. Schema-Guided Extraction"
        DOC[/"Raw chunk +<br/>provenance ID"/] --> EXT("LLM Extractor<br/>JSON Schema + Ontology")
    end
    subgraph "2. Entity Resolution & Guardrails"
        EXT --> ER("Entity Resolution<br/>Blocking + Vector + Merge")
        ER --> SH{"Validation Gate<br/>SHACL / Pydantic"}
        SH -->|Invalid| Q["Quarantine<br/>or Review"]
    end
    subgraph "3. Temporal Graph Store"
        SH -->|Valid| UP("Upsert + Supersede<br/>valid_from / valid_to")
        UP --> KG[("Knowledge Graph<br/>+ Community Index")]
        KG -.->|"canonical entity dict"| ER
    end
```

Four engineering steps keep an LLM-built KG healthy:

1. **Constrain extraction to your ontology:** Pass the allowed node labels, relation types, and a strict **JSON Schema** or **Pydantic** model (Python typed data classes—see [Structured Outputs](../tutorials/structured-outputs.md)) instead of open-ended extraction.
2. **Resolve entities before inserting:** Never insert raw surface strings as IDs. Run **blocking** (grouping likely matches using cheap rules like lowercasing or acronym checks) plus **embedding cosine similarity** (checking whether two entity descriptions sit close in vector space, e.g., `> 0.88`), and run a quick LLM/rule disambiguation check when ambiguous. Store `"ACME Polymers Inc."` in an `aliases` list pointing to canonical node `sup_acme_polymers`.
3. **Model time explicitly (`valid_from`, `valid_to`):** Facts change (`Alice` moves from `Auth Team` to `Billing Team`). Instead of deleting old edges or keeping contradictory active edges, close the old edge (`valid_to = 2026-10-01`) and insert the new edge (`valid_from = 2026-10-01, valid_to = null`).
4. **Attach provenance & confidence to every edge:** Save `source_doc_id`, `chunk_id`, and `extracted_at` on edges so stale extractions can be cleanly deleted or re-verified when a source document changes.

## GraphRAG: Local Search, Global Search & Hybrid Retrieval

Standard vector RAG only answers **local** questions ("What does Section 4 say about refunds?"). GraphRAG unlocks two new retrieval modes:

```mermaid
graph TD
    Q[/"User Query"/] --> RT("Query Intent<br/>Classifier")
    subgraph "Local Multi-Hop Path"
        RT -->|"entity / relation query"| EL("Entity Linking<br/>to KG Nodes")
        EL --> KH("k-Hop Subgraph<br/>Expansion (1–2 hops)")
    end
    subgraph "Global Theme Path"
        RT -->|"corpus-wide summary"| CS[("Precomputed Leiden<br/>Community Summaries")]
    end
    subgraph "Chunk Grounding"
        RT -->|"exact / semantic text"| VEC{{"Hybrid Vector<br/>+ BM25 Chunks"}}
    end
    KH --> SYN(("LLM Synthesis<br/>with Graph Paths"))
    CS --> SYN
    VEC --> SYN
    SYN --> ANS[/"Grounded Answer<br/>+ Citations"/]
```

| Retrieval mode | How it works | Questions it solves | Latency / cost profile |
| --- | --- | --- | --- |
| **Local GraphRAG** | Link entities in the query → expand `1–2` hops → fetch linked source chunks | Multi-hop lookups (*"Which P1 incidents hit services owned by Alice's team?"*) | Low (`20–80ms` graph query + 1 LLM call) |
| **Global GraphRAG** | Cluster the KG offline using the **Leiden algorithm** (which groups densely connected nodes into communities) and pre-summarize each cluster; **map-reduce** (summarize each report in parallel, then merge) at query time | Corpus-wide sensemaking (*"What are the top 5 architectural risks across 3,000 postmortems?"*) | High (fan-out map-reduce over community reports; best with caching) |
| **Hybrid Graph + Vector + BM25** | Run vector/BM25 chunk search alongside 1–2 hop graph neighborhood expansion; fuse with [RRF](../tutorials/hybrid-search-reranking.md) | Everyday enterprise QA mixing structured facts and prose | Fast (`~50–150ms`) and highest practical precision |

## When to use GraphRAG vs. plain vector RAG

GraphRAG adds real engineering weight—ontology design, entity resolution, and graph maintenance—so do not adopt it by default.

- **Use plain Hybrid RAG** when answers live inside single paragraphs, documents are independent, and queries are direct lookups or paraphrases.
- **Use GraphRAG** when questions routinely span `2–4` linked documents (supply chains, incident ownership, org charts), when facts change over time (`valid_from` / `valid_to`), or when users ask thematic questions spanning thousands of records.

Try switching to **`2-hop`** and clicking **Alice Chen** or **AuthAPI** below to see how **temporal edges** (`valid_to`) and **Leiden community nodes** connect people, incidents, and summaries in one graph:

```kg
{
  "title": "Temporal Ops & Community GraphRAG Network",
  "height": 440,
  "types": {
    "Engineer": { "color": 3, "badge": "ENG" },
    "Team": { "color": 4, "badge": "TM" },
    "Service": { "color": 5, "badge": "SVC" },
    "Incident": { "color": 1, "badge": "INC" },
    "Community": { "color": 2, "badge": "COM" }
  },
  "nodes": [
    { "id": "alice", "label": "Alice Chen", "type": "Engineer", "props": { "role": "Staff SRE" } },
    { "id": "auth_team", "label": "Auth Team", "type": "Team", "props": { "slack": "#auth-ops" } },
    { "id": "billing_team", "label": "Billing Team", "type": "Team", "props": { "slack": "#billing" } },
    { "id": "auth_api", "label": "AuthAPI", "type": "Service", "props": { "tier": "P0", "sla": "99.99%" } },
    { "id": "checkout", "label": "CheckoutAPI", "type": "Service", "props": { "tier": "P0" } },
    { "id": "inc_404", "label": "INC-404 Pool Exhaustion", "type": "Incident", "props": { "severity": "P1", "date": "2026-11-12" } },
    { "id": "comm_rel", "label": "Community: Pool Saturation", "type": "Community", "props": { "incidents": 14, "summary": "Missing PgBouncer caps under LLM bursts" } }
  ],
  "edges": [
    { "from": "alice", "to": "auth_team", "label": "MEMBER_OF", "dashed": true, "props": { "valid_from": "2024-01", "valid_to": "2026-09" } },
    { "from": "alice", "to": "billing_team", "label": "LEADS", "props": { "valid_from": "2026-10", "valid_to": "active" } },
    { "from": "auth_team", "to": "auth_api", "label": "OWNS", "props": { "oncall": "PagerDuty-A" } },
    { "from": "checkout", "to": "auth_api", "label": "DEPENDS_ON", "props": { "protocol": "gRPC" } },
    { "from": "inc_404", "to": "auth_api", "label": "IMPACTS", "props": { "duration": "24m" } },
    { "from": "alice", "to": "inc_404", "label": "MITIGATED", "props": { "doc": "PM-404" } },
    { "from": "comm_rel", "to": "inc_404", "label": "SUMMARIZES", "dashed": true, "props": { "leiden_level": 1 } },
    { "from": "comm_rel", "to": "auth_api", "label": "CLUSTERS", "dashed": true, "props": { "leiden_level": 1 } }
  ]
}
```

## Minimal Python: Entity Resolution + 2-Hop GraphRAG Context

Here is a self-contained pattern showing canonical entity resolution and bounded 2-hop subgraph serialization before prompting an LLM:

```python
from collections import deque

# Canonical alias map prevents duplicate islands ("Acme" vs "Acme Corp")
ALIASES = {"acme": "sup_acme", "acme corp": "sup_acme", "ptfe-400": "mat_ptfe"}

GRAPH = {
    "sup_acme": [("SUPPLIES", "mat_ptfe", {"since": 2024, "doc": "BOM_v3#418"})],
    "mat_ptfe": [("RESTRICTED_BY", "reg_eu_pfas", {"year": 2026, "doc": "EU_12#p4"})],
    "reg_eu_pfas": [],
}

def two_hop_context(seeds: list[str], max_hops: int = 2, max_edges: int = 25) -> list[str]:
    visited = set(seeds)
    queue = deque((s, 0) for s in seeds)
    facts = []

    while queue and len(facts) < max_edges:
        node, depth = queue.popleft()
        if depth >= max_hops:
            continue
        for rel, nbr, meta in GRAPH.get(node, []):
            facts.append(f"({node}) -[{rel} {meta}]-> ({nbr})")
            if nbr not in visited:
                visited.add(nbr)
                queue.append((nbr, depth + 1))
    return facts

seed_ids = [ALIASES[k] for k in ["acme corp"] if k in ALIASES]
print("\n".join(two_hop_context(seed_ids)))
```

Notice the `max_edges = 25` cap: this example runs a **Breadth-First Search (BFS)**—exploring all 1-hop neighbors before moving to 2-hop neighbors. Without a cap, **super-nodes** (high-**degree** hubs, meaning nodes connected to tens of thousands of edges like `"United States"` or `"Python"`) can explode a 2-hop expansion into millions of tokens unless you bound degree, filter by edge type, or rank neighbor edges by vector similarity to the query.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Graph breaks into disconnected clusters | No entity resolution (`"Acme"` vs `"Acme Inc."`) | Normalize aliases + embedding similarity merge before insert |
| 2-hop expansion dumps 100K tokens into prompt | Traversal hits an unbounded super-node | Cap `max_edges`, exclude high-degree stop-nodes, filter edge types |
| Graph returns outdated relationships | Facts overwritten or appended with no time bounds | Add `valid_from` / `valid_to` temporal qualifiers on edges |
| LLM invents relation names (`"IS_RELATED_TO"`) | Open-ended prompt instead of ontology schema | Enforce fixed relation enum + `SHACL`/Pydantic validation gate |
| Global GraphRAG queries cost $2 each | Map-reducing hundreds of community summaries per turn | Reserve Global search for thematic queries; route lookups to Local/Vector |
| Deleted documents leave ghost facts in KG | Edges lack `source_doc_id` provenance | Store `doc_id` + `chunk_id` on every edge; cascade deletes via an **outbox** (pending-update queue) |

## A checklist

- Did you define a small, strict ontology (classes, allowed relation types, constraints) before extracting triples?
- Are extracted entities resolved against canonical IDs and aliases before writing to the graph?
- Does every edge store `source_doc_id` / `chunk_id` provenance and temporal validity (`valid_from`, `valid_to`)?
- Are multi-hop traversals bounded by hop depth, allowed edge types, and `max_edges` to prevent super-node blowups?
- Do you route factual lookups to **Local Graph + Hybrid Vector/BM25** and reserve **Global community summaries** for corpus-wide sensemaking?

## Worked example

````worked
title: Diagnosing a super-node blowup and duplicate entity split in GraphRAG

### Problem
An internal engineering GraphRAG assistant indexes `8,000` design docs and incident postmortems. Two bugs hit production: (1) querying *"Which services depend on teams impacted by AuthAPI outages?"* returns only `2` of `9` teams because `AuthAPI`, `auth-api`, and `Authentication Service` were created as separate nodes; (2) querying *"What impacts Payments in AWS?"* overflows the `128K` context window during 2-hop expansion.

### Given
`2-hop` BFS with no degree cap; raw LLM-extracted strings used directly as node IDs; `AWS` node has `4,200` incoming `HOSTED_ON` edges.

### Find
Fixes for the fragmented entity graph and the context-window blowup.

### Step: Fix the `2/9` recall split with Entity Resolution
Add a canonical resolution step before graph upsert: normalize strings (`auth-api` → `authapi`), embed node descriptions, merge candidates above `0.90` cosine similarity into one canonical node (`svc_auth_api`), and store `["AuthAPI", "auth-api", "Authentication Service"]` in `aliases`. Re-linking merges all `9` teams under one node.

### Step: Fix the `128K` super-node explosion
First, exclude infrastructure-wide super-nodes (`degree > 200` like `AWS` or `Production`) from unconstrained BFS expansion. Second, restrict 2-hop traversal to query-relevant relation types (`DEPENDS_ON`, `IMPACTED_BY`, `OWNED_BY`) and cap returned edges to the top `30` ranked by semantic relevance to the user query.

### Answer
Canonical entity resolution recovers `9/9` multi-hop paths, while degree caps + relation-type filtering shrink subgraph context from `128K+` tokens down to `~1,800` high-signal tokens.

### Takeaway
A Knowledge Graph is only as connected as its **entity resolution**, and only as fast as its **super-node traversal bounds**.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does raw LLM triple extraction without entity resolution quietly ruin multi-hop Knowledge Graph retrieval?",
      "options": ["Graphs cannot store strings longer than 20 chars", "The same real-world entity gets split across unlinked aliases (e.g., `AuthAPI` vs. `Authentication Service`), breaking multi-hop paths", "SPARQL forbids uppercase letters", "Cypher requires GPU VRAM"],
      "answer": 1,
      "why": "If entity mentions are not merged into canonical IDs, links attach to separate islands and multi-hop queries miss valid answers."
    },
    {
      "q": "When is **Global GraphRAG** (Leiden community summaries) worth its extra cost over Local GraphRAG or standard vector search?",
      "options": ["When looking up one specific error code", "When answering corpus-wide thematic or aggregation questions across thousands of documents (e.g., 'What are the main recurring risks across all postmortems?')", "When latency must be under 30ms", "When documents have zero entities"],
      "answer": 1,
      "why": "Vector top-K only samples a handful of chunks; pre-summarized graph communities aggregate insights across the entire corpus."
    },
    {
      "q": "What happens if a 2-hop BFS traversal lands on a hub/super-node like `AWS` or `United States` with 5,000 neighbors?",
      "options": ["Cosine similarity turns negative", "The expanded subgraph explodes in size and overflows the LLM's context budget unless bounded by degree caps, edge filters, and relevance ranking", "RDF turns into SQL automatically", "The database drops Layer 0"],
      "answer": 1,
      "why": "Production graph retrievers cap neighbor fan-out (`max_edges`), restrict relation types, and rank edges before feeding context to the LLM."
    }
  ]
}
```

## Glossary

- **Knowledge Graph (KG)** — a populated graph of real-world entities, typed relationships, attributes, and provenance.
- **RDF Triple** — a `(subject, predicate, object)` statement standardized by the W3C and queried with `SPARQL`.
- **Labeled Property Graph (LPG)** — a graph where both nodes and edges directly carry labels and key-value property maps, commonly queried with `Cypher`.
- **Entity resolution** — matching and merging duplicate mentions (`"Acme"`, `"Acme Corp"`) into a single canonical graph node.
- **Temporal edge** — an edge qualified with `valid_from` and `valid_to` timestamps so historical facts remain queryable without contradicting current state.
- **Super-node** — a high-degree hub node whose unconstrained traversal pulls thousands of noisy edges.
- **Local vs. Global GraphRAG** — entity-seeded multi-hop expansion vs. corpus-wide community summary map-reduce.

## Wrapping up

Knowledge Graphs bridge the blind spots of chunked vector search: explicit entity resolution turns messy documents into connected multi-hop paths, temporal and provenance metadata keep facts auditable, and pairing local/global GraphRAG with [Hybrid Search and Reranking](../tutorials/hybrid-search-reranking.md) gives your LLM both precision and breadth. For the formal modeling and schema rules underneath a KG, revisit [Ontology & Ontology-Driven Architecture](../tutorials/ontology-driven-architecture.md).

## Sources

- Edge et al. (Microsoft Research), [From Local to Global: A Graph RAG Approach to Query-Focused Summarization](https://arxiv.org/abs/2404.16130), 2024 — entity-graph extraction, Leiden community hierarchies, and global map-reduce summarization.
- Hogan et al., [Knowledge Graphs](https://arxiv.org/abs/2003.02320), ACM Computing Surveys 2021 — data models (RDF vs. property graphs), schemas, deductive/inductive knowledge, and provenance.
- Neo4j Documentation, [Cypher & GraphRAG Patterns](https://neo4j.com/docs/cypher-manual/current/introduction/) — property graph modeling and multi-hop traversal patterns.
- W3C, [SPARQL 1.1 Query Language](https://www.w3.org/TR/sparql11-query/) — standardized graph pattern matching over RDF triples.
