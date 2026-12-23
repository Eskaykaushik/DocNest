# Ontology & Ontology-Driven Architecture

**Database schemas** (blueprints defining table names and column types) tell software how bytes sit on disk. **Prompts** tell an **LLM (Large Language Model)** how to phrase a guess. Neither tells your entire system what concepts *exist* in your business, how they are allowed to relate, or which actions are legal.

When five teams write five different definitions of "Customer," "Active Subscription," or "Refundable Order," AI agents inherit that ambiguity and automate mistakes at scale. An **ontology** fixes shared meaning before you build the pipeline, and **Ontology-Driven Architecture (ODA)** puts that explicit domain model at the center of your data stores, validation gates, search graphs, and agent tools.

```callout
**In one sentence:** An ontology is a shared, machine-readable rulebook of domain concepts, relationships, and constraints — and Ontology-Driven Architecture makes APIs, knowledge graphs, and AI agents obey that same model.
```

## Fundamentals: why schemas and prompts are not enough

In most companies, business meaning is scattered across silos. **SQL (Structured Query Language)** tables hold raw columns, **BI (Business Intelligence)** dashboards hide metric formulas, **API (Application Programming Interface)** code checks ad-hoc rules, and **RAG (Retrieval-Augmented Generation)**—fetching document snippets to ground an LLM—splits PDFs into blind text chunks.

When an AI agent queries that fragmented setup, it guesses table joins and mixes up similar terms ("client" vs. "billing account"). An ontology solves this by acting as a single, formal **domain contract** that both human engineers and automated software read identically.

## What is an ontology?

In 1993, computer scientist **Tom Gruber** defined an ontology in *A Translation Approach to Portable Ontology Specifications* as:

> **"An explicit specification of a conceptualization."**

Broken into plain engineering terms:

- **Conceptualization** — an abstract mental model of your domain: what kinds of entities exist and how they interact.
- **Explicit** — concepts, properties, and rules are written down deliberately, not buried inside SQL joins, prompt prose, or developer tribal knowledge.
- **Specification** — encoded in a formal, machine-readable language so software validators and AI systems interpret it identically.

In Stanford's foundational guide ***Ontology Development 101***, Natalya F. Noy and Deborah L. McGuinness break any ontology into four building blocks:

| Building block | What it represents | Example (Support & Billing) |
| --- | --- | --- |
| **Classes** | Categories of concepts in the domain | `Customer`, `Subscription`, `Invoice`, `RefundRequest` |
| **Slots (Properties)** | Attributes of a class or typed links between classes | `belongsTo`, `hasStatus`, `amountCents`, `issuedAt` |
| **Facets (Restrictions)** | Rules on slots: value type, **domain** (starting class), **range** (target class/type), **cardinality** (allowed count) | Every `RefundRequest` targets **exactly 1** `Invoice` (`minCount 1, maxCount 1`) |
| **Instances** | Concrete entities populated from real data | `Invoice #1042` belonging to `Acme Corp` |

### Vocabulary vs. Taxonomy vs. Ontology vs. Knowledge Graph

Teams often confuse these four layers, yet each answers a different question. Before naming the W3C (World Wide Web Consortium) standards behind them, notice how they stack from simple naming to populated data:

| Artifact | Primary role | What it expresses | Common standard |
| --- | --- | --- | --- |
| **Controlled Vocabulary** | Standardize naming | Preferred labels and synonyms ("Tier-1" = "Standard") | **SKOS** (*Simple Knowledge Organization System*) |
| **Taxonomy** | Classify hierarchies | Parent/child grouping (`PaymentIssue` → `BillingIssue`) | `SKOS` broader/narrower links |
| **Ontology** | Define structure + rules | Classes, typed relations, cardinality, domain logic | **OWL 2**, **SHACL**, Python `Pydantic` / `LinkML` |
| **Knowledge Graph** | Store real facts | Populated instance graph following the ontology | **RDF** triples, labeled property graphs (Neo4j) |

A taxonomy tells you a `Chargeback` is a kind of `BillingEvent`. An ontology tells you a `Chargeback` must link to one settled `Payment`, has a 30-day dispute window, and cannot coexist with an `AutoRefund`. The **knowledge graph** holds real data like `Chargeback #8812` linked to `Payment #4401`.

## The W3C semantic stack: RDF, SKOS, OWL 2, SHACL & SPARQL

Even if your stack uses Python, Postgres, or a **labeled property graph** (a graph database where nodes and edges store key-value attributes directly, like Neo4j), W3C semantic standards define the cleanest separation of responsibilities:

1. **RDF (Resource Description Framework) & Turtle (`.ttl`):** RDF models every fact as a three-part **triple** (`subject — predicate — object`, such as `:Alice :investigates :Inc-404 .`). **Turtle** (*Terse RDF Triple Language*) is its clean, human-readable text format.
2. **SKOS (Simple Knowledge Organization System):** A lightweight standard for controlled vocabularies, preferred terms (`skos:prefLabel`), synonyms (`skos:altLabel`), and simple topic trees (`skos:broader`).
3. **RDFS (RDF Schema) & OWL 2 (Web Ontology Language, 2012):** Languages for declaring classes, inheritance, and **axioms** (formal logical rules that let a reasoner deduce implicit facts—with fast profiles `OWL 2 EL`, `QL`, and `RL`).
4. **SHACL (Shapes Constraint Language, 2017):** A strict structural validator that checks whether a graph actually obeys required fields, datatypes, and counts before saving data.
5. **SPARQL (SPARQL Protocol and RDF Query Language):** The standard query language for traversing and retrieving exact patterns from an RDF graph.

### Open World (OWL 2) vs. Closed World (SHACL)

This distinction causes more bugs in ontology projects than anything else:

- **OWL 2 uses the Open World Assumption (OWA):** *Absence of evidence is not evidence of absence.* If a `Customer` node is missing an `email` triple, OWL does **not** raise an error—it assumes the email exists somewhere outside the current graph and focuses on **inferring** new classifications from axioms.
- **SHACL uses the Closed World Assumption (CWA):** *If a required property is missing in the graph right now, validation fails.* SHACL acts like a strict schema bouncer guarding your database before incomplete LLM extractions enter production.

| Dimension | OWL 2 (Open World) | SHACL (Closed World) |
| --- | --- | --- |
| **Default question** | "What implicit facts follow from these rules?" | "Does this record satisfy every constraint right now?" |
| **Missing required field** | Treated as unknown; no error raised | Raises a **validation violation** (`sh:minCount 1`) |
| **Best use in AI systems** | Deriving classifications, semantic equivalence, transitive links | Guarding LLM extraction output and tool inputs before writes |

## Stanford's 7-step ontology design method

Adapted from Noy & McGuinness (*Ontology Development 101*), always start small and iterate instead of trying to model an entire enterprise up front:

1. **Determine domain and scope:** Write concrete *competency questions* the system must answer (e.g., *"Which high-severity incidents affect customers on Enterprise **SLAs (Service Level Agreements)** with no assigned on-call engineer?"*).
2. **Consider reusing existing ontologies:** Check standard vocabularies (`SKOS`, `Schema.org`, `FIBO` for finance) before inventing custom names.
3. **Enumerate important terms:** List nouns, verbs, states, and metrics cleanly without forcing a hierarchy prematurely.
4. **Define classes and hierarchy:** Organize concepts **top-down** (broadest categories first), **bottom-up** (specific records grouped upward), or **middle-out** (core operational objects first—usually best for software teams).
5. **Define properties (slots):** Attach attributes and typed links between classes.
6. **Define facets and constraints:** Lock value types, enumerations, `domain -> range`, and cardinality rules (`minCount`, `maxCount`).
7. **Populate and test instances:** Insert real edge-case records and verify that your competency questions return exact answers.

```callout
**Common modeling dilemma (Class vs. Property vs. Instance):** Create a **subclass** only when the subtype carries distinct properties or follows different rules (`EnterpriseCustomer` has an `assignedTAM`; `FreeCustomer` does not). If the only difference is a label (`currency = "EUR"` vs. `"USD"`), keep it a property value.
```

## Ontology-Driven Architecture (ODA)

In **Ontology-Driven Architecture**, the domain ontology sits above raw storage as the single semantic contract unifying four layers:

```mermaid
graph TD
    U["Raw Sources<br/>SQL, APIs, PDFs, Tickets"] --> E["Ingest & Entity<br/>Resolution"]
    O[("Domain Ontology<br/>Classes, Rules, SHACL")] --> E
    E --> V{"Constraint Gate<br/>SHACL / Schema"}
    V -->|"Valid"| KG[("Knowledge Graph &<br/>Semantic Layer")]
    V -->|"Violation"| D["Quarantine or Review"]
    KG --> R["Hybrid GraphRAG &<br/>SPARQL Retrieval"]
    O --> T["Typed Tool Actions<br/>Pre-conditions & Policy"]
    R --> A(("AI Agent or API"))
    T --> A
```

1. **The Ontology (Rulebook):** Defines domain classes, relationship signatures, **invariants** (rules that must always remain true), and legal state transitions.
2. **The Knowledge Graph (Fact Store):** Holds populated entities and verified links connecting structured records (**ERP** [Enterprise Resource Planning], **CRM** [Customer Relationship Management], and **telemetry** [system logs, metrics, and traces]) to unstructured documents.
3. **The Semantic Layer (Metric Interface):** Publishes governed definitions for **KPIs (Key Performance Indicators)** like *Net Revenue Retention* or *SLA Breach* so text-to-SQL AI never invents conflicting formulas.
4. **Objects, Links & Actions (Operational Layer):** Instead of giving an AI agent raw SQL `UPDATE` access or untyped **REST (Representational State Transfer)** endpoints, every **side-effecting** tool (any tool that changes saved state) binds to an ontology **Action** with explicit preconditions and parameter types.

### Concrete example: RDF/Turtle + SHACL + SPARQL in an IT-Ops agent

Notice how cleanly W3C standards separate schema, validation, and querying for an incident-response system:

```turtle
@prefix :     <http://example.org/ops#> .
@prefix rdf:  <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .

# --- 1. Ontology (Classes & Action Links) ---
:Engineer a rdfs:Class .
:Service  a rdfs:Class .
:Incident a rdfs:Class .

:investigates a rdf:Property ;
    rdfs:domain :Engineer ;
    rdfs:range  :Incident .

:impacts a rdf:Property ;
    rdfs:domain :Incident ;
    rdfs:range  :Service .

:hasSeverity a rdf:Property ;
    rdfs:domain :Incident ;
    rdfs:range  xsd:string .

# --- 2. Instance Graph (Verified Facts) ---
:Alice a :Engineer ; rdfs:label "Alice Chen" .
:AuthAPI a :Service ; rdfs:label "Auth API" .

:Inc-404 a :Incident ;
    rdfs:label "Connection pool exhaustion" ;
    :hasSeverity "P1" ;
    :impacts :AuthAPI .

:Alice :investigates :Inc-404 .
```

Next, **SHACL** guards incoming writes from an LLM log extractor under closed-world constraints:

```turtle
@prefix sh:  <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix :    <http://example.org/ops#> .

:IncidentShape a sh:NodeShape ;
    sh:targetClass :Incident ;
    sh:property [
        sh:path :hasSeverity ;
        sh:minCount 1 ;
        sh:maxCount 1 ;
        sh:in ( "P1" "P2" "P3" ) ;
        sh:message "Every Incident must specify exactly one severity in P1, P2, P3." ;
    ] ;
    sh:property [
        sh:path [ sh:inversePath :investigates ] ;
        sh:minCount 1 ;
        sh:message "An Incident cannot enter active state without an assigned Engineer." ;
    ] .
```

Finally, when the agent answers *"Which P1 incidents impact Auth API and who owns them?"*, it runs a deterministic **SPARQL** traversal instead of fuzzy text matching:

```sparql
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX :     <http://example.org/ops#>

SELECT ?incidentLabel ?serviceName ?engineerName
WHERE {
    ?inc a :Incident ;
         rdfs:label ?incidentLabel ;
         :hasSeverity "P1" ;
         :impacts ?svc .
    ?svc rdfs:label ?serviceName .
    ?eng :investigates ?inc ;
         rdfs:label ?engineerName .
}
```

### Exploring the IT-Ops ontology as a live graph

Click any node or edge below to inspect the instance facts alongside their closed-world `SHACL` rules (`minCount`, `severity`, `owner`):

```kg
{
  "title": "IT-Ops Ontology & Instance Graph",
  "height": 420,
  "types": {
    "Engineer": { "color": 3, "badge": "ENG" },
    "Incident": { "color": 1, "badge": "INC" },
    "Service": { "color": 4, "badge": "SVC" },
    "Runbook": { "color": 5, "badge": "RUN" }
  },
  "nodes": [
    { "id": "alice", "label": "Alice Chen", "type": "Engineer", "props": { "oncall": true, "role": "Staff SRE" } },
    { "id": "inc404", "label": "Inc-404 Pool Exhaustion", "type": "Incident", "props": { "hasSeverity": "P1", "shacl": "minCount 1 owner" } },
    { "id": "auth", "label": "Auth API", "type": "Service", "props": { "tier": "critical", "slo": "99.99%" } },
    { "id": "session", "label": "Session Store", "type": "Service", "props": { "engine": "Redis" } },
    { "id": "rb_pg", "label": "PgBouncer Runbook", "type": "Runbook", "props": { "action": "Drain & Pool Reset" } }
  ],
  "edges": [
    { "from": "alice", "to": "inc404", "label": "INVESTIGATES", "props": { "shacl": "inversePath minCount 1" } },
    { "from": "inc404", "to": "auth", "label": "IMPACTS", "props": { "domain": "Incident", "range": "Service" } },
    { "from": "auth", "to": "session", "label": "DEPENDS_ON", "props": { "timeout_ms": 50 } },
    { "from": "rb_pg", "to": "inc404", "label": "MITIGATES", "dashed": true, "props": { "requires_approval": true } }
  ]
}
```

### Lightweight ODA in Python without a triplestore

You do not need an enterprise RDF database on day one to apply Ontology-Driven Architecture. Small and mid-sized AI teams get ~80% of the benefit by encoding the **same semantic contract** in Python using **Pydantic** (a data-validation library) + typed graph edges + Action guards:

```python
from enum import Enum
from pydantic import BaseModel, Field, model_validator

class Severity(str, Enum):
    P1 = "P1"
    P2 = "P2"
    P3 = "P3"

class Incident(BaseModel):
    id: str
    service_id: str
    severity: Severity
    owner_id: str | None = None
    mitigated: bool = False

    @model_validator(mode="after")
    def p1_requires_owner(self):
        # Closed-world ontology rule enforced before tool execution or storage
        if self.severity == Severity.P1 and not self.owner_id:
            raise ValueError("Ontology violation: P1 incidents require an assigned owner.")
        return self

def resolve_incident(incident: Incident, summary: str) -> dict:
    """Ontology Action: legal only when post-condition & owner invariants hold."""
    if not incident.owner_id:
        raise PermissionError("Action blocked: assign an Engineer before resolving.")
    return {"action": "resolve", "incident_id": incident.id, "summary": summary}
```

Whenever cross-team reuse, multi-hop graph queries, or automated reasoning becomes a priority, that exact model maps cleanly onto `OWL 2` / `SHACL` / `RDF` or a property graph.

## How ODA improves GraphRAG and AI agents

**GraphRAG** (Graph-based Retrieval-Augmented Generation) combines vector text search with structured graph traversal so an LLM sees exact connected facts instead of disconnected snippets:

| Failure mode in standard LLM pipelines | How Ontology-Driven Architecture fixes it |
| --- | --- |
| **Vector RAG fails multi-hop queries** ("Which vendors supply parts inside recalled product X?") | Graph traversal (`Vendor -> supplies -> Part -> usedIn -> Product`) finds exact paths first, then fetches text chunks scoped to those entities |
| **Unstructured entity extraction drifts** (`"customer"`, `"client"`, `"buyer"` created as duplicate node types) | LLM structured output is constrained to ontology classes + canonical IDs; `SHACL` rejects non-conforming triples |
| **Metric hallucinations** ("Q3 churn" computed differently per SQL query) | The **Semantic Layer** exposes governed metric definitions as reusable query primitives |
| **Unsafe agent tool writes** | Tools are modeled as ontology **Actions** carrying typed object IDs and declarative guardrails (`minCount`, state checks, role checks) |

## Trade-offs: when to use vs. skip full Semantic Web tooling

Ontology-Driven Architecture is high leverage, yet heavy Semantic Web stacks carry real operational weight if misapplied:

- **Use RDF/OWL/SHACL when:** multiple teams share core entities across SQL, documents, and agents; compliance requires formal provenance and closed-world validation; or GraphRAG must traverse 2+ hops across silos.
- **Skip triplestores when:** one Postgres database and 3–5 Pydantic models inside a single service already capture your domain with zero ambiguity.
- **Keep OWL light:** Deep description-logic reasoning (`owl:equivalentClass`, complex property chains) can become slow and hard to debug at scale; most production teams pair lightweight **RDFS/OWL taxonomies + SHACL validation + explicit application code** instead.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Invalid LLM records pass `OWL 2` checks silently | Confusing OWL's Open World Assumption with closed-world validation | Enforce required fields, datatypes, and ranges with **SHACL** (or Pydantic) at ingestion |
| Six months spent modeling before shipping anything | Trying to build an exhaustive "enterprise upper ontology" | Scope strictly by **competency questions** and expand iteratively |
| Graph fills with duplicate node types (`Client` vs `Customer`) | Free-text entity extraction with no canonical vocabulary | Lock LLM output schemas to ontology classes and `SKOS` preferred labels |
| Subclass tree explodes for minor attribute differences | Modeling simple enum values (`USD`, `EUR`) as subclasses | Follow *Ontology 101*: create subclasses only for distinct properties or rules |
| Agent corrupts production records with bad updates | Exposing raw SQL or untyped REST APIs instead of typed Actions | Wrap writes in ontology Actions with code-enforced pre/post-conditions |

## Worked example

````worked
title: Designing competency questions and catching a multi-hop gap

### Problem
A procurement AI assistant currently uses chunked vector RAG over `4,000` PDFs (supplier contracts, **BOM [Bill of Materials]** spreadsheets listing component ingredients, and compliance alerts). A VP asks: *"Which active suppliers ship components using **PFAS** (regulated synthetic 'forever chemical') polymers into our EU medical product line?"* Explain why vector similarity fails and design the minimal ontology slice to answer it deterministically.

### Given
Three entity families live in separate files: PDF supplier contracts, CSV Bills of Materials (BOMs), and regulatory polymer bulletins.

### Find
1. Why chunked vector RAG drops links across these files.
2. The minimal classes, links, and closed-world constraint needed.

### Step: Diagnose the multi-hop break
No single 512-token text chunk contains *Supplier X* + *Material Y* + *Component Z* + *EU Medical Device* together. Vector search returns generic "PFAS policy" paragraphs and silently drops suppliers linked two hops downstream through sub-assemblies.

### Step: Specify the 4-class ontology slice
- **Classes:** `Supplier`, `Material`, `Component`, `ProductLine`.
- **Links:** `Supplier -[:SUPPLIES]-> Material`, `Material -[:USED_IN]-> Component`, `Component -[:ASSELED_INTO]-> ProductLine`.
- **Facets / Rules (SHACL):** `Supplier.status in {"Active", "Suspended"}`; `Material.restrictedRegulation` restricted to controlled `SKOS` regulatory codes; `ProductLine.region` required (`minCount 1`).

### Answer
With those 4 classes, 3 typed links, and 1 closed-world validation gate on `status` and `region`, the pipeline resolves `Supplier -> Material -> Component -> ProductLine` in one graph query and hands the verified supplier list plus matching contract excerpts to the LLM.

### Takeaway
Always start ODA from **competency questions that require multi-hop joins across silos**. Any question spanning 2+ hops across disconnected files is a textbook signal that flat chunk RAG needs an ontology-backed graph.
````

````challenge
title: Should this validation rule live in OWL 2 or SHACL?
kind: Architecture review

### Prompt
An enterprise ingestion team extracts medical claims into an RDF graph using an LLM. They notice `12%` of extracted `Claim` nodes are missing a `claimAmount` or carry a negative value, and decide to enforce `"Every Claim must have exactly 1 positive claimAmount"` by adding an `OWL 2` cardinality restriction (`owl:cardinality 1`) and running a standard OWL reasoner. Why do bad claims keep slipping through without raising errors?

### Hint
Check which world assumption `OWL 2` uses when a triple is missing from a graph versus what `SHACL` assumes.

### Solution
`OWL 2` operates under the **Open World Assumption (OWA)**. Seeing a `Claim` without a `claimAmount`, an OWL reasoner simply assumes `"the amount exists somewhere else in the universe"` rather than reporting an error—and `owl:cardinality 1` only flags contradictions if two *distinct* values can be proven unequal.

To **reject incomplete or invalid data** at an ingestion gate, use **SHACL (`sh:NodeShape`)** under the **Closed World Assumption**: set `sh:targetClass :Claim`, `sh:path :claimAmount`, `sh:minCount 1`, `sh:maxCount 1`, and `sh:minExclusive 0`.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "In Tom Gruber's (1993) canonical definition, what is an ontology?",
      "options": [
        "A relational database normalized to Third Normal Form",
        "An explicit specification of a conceptualization",
        "A vector index of embedded Markdown chunks",
        "An API gateway configuration file"
      ],
      "answer": 1,
      "why": "Gruber defined an ontology as an abstract model of a domain (conceptualization) made concrete (explicit) in a formal, machine-readable language (specification)."
    },
    {
      "q": "Why does an OWL 2 reasoner normally NOT raise a missing-field error when an instance lacks a required property?",
      "options": [
        "OWL 2 ignores numeric properties",
        "OWL 2 assumes the Open World Assumption (OWA), treating missing statements as unknown rather than false",
        "OWL 2 only validates XML files, not graphs",
        "OWL 2 requires SQL triggers to run"
      ],
      "answer": 1,
      "why": "Under OWA, absence of a triple means the value is unknown, not invalid; closed-world graph validation is what SHACL provides."
    },
    {
      "q": "Which W3C standard is specifically built for closed-world data validation of RDF graphs (e.g., enforcing `sh:minCount 1` on LLM extraction output)?",
      "options": [
        "SKOS",
        "Turtle",
        "SHACL",
        "HTML5"
      ],
      "answer": 2,
      "why": "SHACL (Shapes Constraint Language, W3C Recommendation 2017) evaluates graphs against strict closed-world shapes and produces validation reports."
    },
    {
      "q": "According to Stanford's 'Ontology Development 101', when should a concept become a subclass rather than a property value?",
      "options": [
        "Whenever you have more than 3 words in its name",
        "When the subtype introduces distinct properties, relationships, or rules compared to sibling types",
        "Every string field should automatically be converted into a subclass",
        "Only after creating 1,000 instances"
      ],
      "answer": 1,
      "why": "Keep simple distinctions (like currency codes or priority strings) as property values unless subtypes genuinely differ in structure, properties, or domain rules."
    },
    {
      "q": "What primary gap in chunk-based vector RAG does an ontology-backed Knowledge Graph + GraphRAG solve?",
      "options": [
        "Eliminating HTTP authentication",
        "Training new LLM base weights automatically",
        "Deterministic multi-hop reasoning across connected entities and governed definitions",
        "Compressing JPEG images inside PDFs"
      ],
      "answer": 2,
      "why": "Chunk similarity often misses answers split across 2+ linked records; typed graph edges enable exact multi-hop traversal while ontologies keep entity names and metrics consistent."
    }
  ]
}
```

## Glossary

- **Ontology** — a formal, machine-readable specification of domain classes, typed relationships, and constraints.
- **RDF (Resource Description Framework)** — W3C graph data model representing facts as `subject predicate object` triples (often written in **Turtle** syntax).
- **SKOS (Simple Knowledge Organization System)** — W3C standard for controlled vocabularies, preferred labels, synonyms, and lightweight taxonomies.
- **OWL 2 (Web Ontology Language)** — W3C ontology language for class axioms and automated inference under the Open World Assumption.
- **SHACL (Shapes Constraint Language)** — W3C closed-world validation language for checking required properties, types, and counts on graphs.
- **SPARQL** — standard query language for pattern-matching and retrieving data from RDF graphs.
- **GraphRAG** — retrieval architecture combining vector search with structured graph traversal over linked entities.

## Wrapping up

Models upgrade every few months, while domain meaning endures. Start with **competency questions** (Noy & McGuinness), separate **vocabulary** (`SKOS`), **domain inference** (`OWL 2` / classes & relations), and **closed-world enforcement** (`SHACL` / schema gates), and expose **typed Actions** over governed objects.

When AI systems operate on an explicit ontology instead of guessing table joins and prompt prose, accuracy, safety, and auditability compound across every workflow you add. Next, see how to populate, resolve entities in, and query graphs at runtime in [Knowledge Graphs & GraphRAG](../tutorials/knowledge-graphs-and-graphrag.md).

## Sources

- Thomas R. Gruber, *A Translation Approach to Portable Ontology Specifications*, Knowledge Acquisition (1993) — origin of *"an explicit specification of a conceptualization."*
- Natalya F. Noy and Deborah L. McGuinness (Stanford Protégé), [Ontology Development 101: A Guide to Creating Your First Ontology](http://protege.stanford.edu/publications/ontology_development/ontology101.html) — classes, slots, facets, instances, competency questions, and the 7-step methodology.
- W3C Recommendation, [OWL 2 Web Ontology Language Primer (Second Edition)](https://www.w3.org/TR/owl2-primer/) (2012) — classes, axioms, reasoning profiles (`EL`, `QL`, `RL`), and open-world semantics.
- W3C Recommendation, [Shapes Constraint Language (SHACL)](https://www.w3.org/TR/shacl/) (2017) — closed-world RDF graph shapes, cardinality, datatype, and invariant validation.
- W3C Working Group Note, [SKOS Simple Knowledge Organization System Primer](https://www.w3.org/TR/skos-primer/) — controlled vocabularies, thesauri, and lightweight taxonomies.
