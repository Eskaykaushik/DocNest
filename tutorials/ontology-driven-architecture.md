# Ontology & Ontology-Driven Architecture

Database schemas tell software how bytes sit in tables. Prompts tell an LLM how to phrase a guess. Neither tells your entire system what things *exist* in your business, how they are allowed to relate, or which actions are legal. When five teams write five slightly different definitions of "Customer," "Active Subscription," or "Refundable Order," AI agents inherit the ambiguity and automate mistakes at scale.

An **ontology** fixes the meaning before you write the pipeline. **Ontology-Driven Architecture (ODA)** puts that explicit domain model at the center of your data stores, validation gates, retrieval graphs, and agent tools.

```callout
**In one sentence:** An ontology is a shared, machine-readable rulebook of domain concepts, relationships, and constraints — and Ontology-Driven Architecture makes APIs, knowledge graphs, and AI agents obey that same model.
```

## What is an ontology?

In 1993, computer scientist **Tom Gruber** defined an ontology in *A Translation Approach to Portable Ontology Specifications* as:

> **"An explicit specification of a conceptualization."**

Broken into plain engineering terms:

- **Conceptualization** — an abstract model of the domain: what kinds of entities exist and how they interact.
- **Explicit** — concepts, properties, and constraints are written down deliberately, not buried inside SQL joins, prompt prose, or developer tribal knowledge.
- **Specification** — encoded in a formal, machine-readable language so both software validators and AI systems interpret it identically.

In Stanford's foundational guide ***Ontology Development 101***, Natalya F. Noy and Deborah L. McGuinness decompose any ontology into four building blocks:

| Building block | What it represents | Example (Support & Billing) |
| --- | --- | --- |
| **Classes** | Categories of concepts in the domain | `Customer`, `Subscription`, `Invoice`, `RefundRequest` |
| **Slots (Properties)** | Attributes of a class or links between classes | `belongsTo`, `hasStatus`, `amountCents`, `issuedAt` |
| **Facets (Restrictions)** | Rules on slots: value type, domain, range, cardinality | Every `RefundRequest` targets **exactly 1** `Invoice` (`minCount 1, maxCount 1`) |
| **Instances** | Concrete entities populated from real data | `Invoice #1042` belonging to `Acme Corp` |

### Vocabulary vs. Taxonomy vs. Ontology vs. Knowledge Graph

Teams frequently conflate these four layers. Each answers a different question:

| Artifact | Primary role | What it expresses | W3C / common standard |
| --- | --- | --- | --- |
| **Controlled Vocabulary** | Standardize naming | Preferred labels and synonyms ("Tier-1" = "Standard") | `SKOS` (`skos:prefLabel`, `skos:altLabel`) |
| **Taxonomy** | Classify hierarchies | Parent/child grouping (`PaymentIssue` → `BillingIssue`) | `SKOS` (`skos:broader` / `skos:narrower`) |
| **Ontology** | Define structure + rules | Classes, typed relations, cardinality, domain logic | `OWL 2`, `RDFS`, `SHACL`, Pydantic / LinkML |
| **Knowledge Graph** | Store real facts | Populated instance graph following the ontology | `RDF` triples, labeled property graphs (Neo4j) |

A taxonomy tells you a `Chargeback` is a kind of `BillingEvent`. An ontology tells you a `Chargeback` references a settled `Payment`, enters a `DisputeWindow` of 30 days, and cannot coexist with an `AutoRefund` action. The **knowledge graph** holds `Chargeback #8812` linked to `Payment #4401`.

## The W3C semantic stack: OWL 2, SKOS, SHACL & Turtle

Even if your production stack uses Python, Postgres, or a property graph instead of a dedicated triplestore, W3C standards define the cleanest conceptual separation in knowledge engineering:

1. **Turtle (`.ttl`)** — *Terse RDF Triple Language*, a compact plain-text syntax writing graph facts as `subject predicate object .` triples.
2. **SKOS** *(W3C Working Group Note)* — for controlled vocabularies and thesauri without heavy formal logic.
3. **OWL 2** *(W3C Recommendation, 2012)* — *Web Ontology Language*, built for rich class axioms, property chains, and automated inference (with scalable profiles `OWL 2 EL`, `QL`, and `RL`).
4. **SHACL** *(W3C Recommendation, 2017)* — *Shapes Constraint Language*, built for strict structural validation of graphs.

### Open World (OWL 2) vs. Closed World (SHACL)

This is the single most common misconception in ontology engineering:

- **OWL 2 operates under the Open World Assumption (OWA):** *Absence of evidence is not evidence of absence.* If a `Customer` record has no `email` triple yet, OWL does **not** reject it — it assumes the email simply hasn't been added to this graph yet, and uses axioms to **infer** implicit facts or types.
- **SHACL operates under the Closed World Assumption (CWA):** *If a required property is missing in the graph right now, validation fails.* SHACL acts like a strict schema inspector guarding your pipeline before bad data enters production.

| Dimension | OWL 2 (Open World) | SHACL (Closed World) |
| --- | --- | --- |
| **Default question** | "What implicit facts follow from these axioms?" | "Does this graph satisfy every required constraint right now?" |
| **Missing required field** | Treated as unknown; no error raised | Raises a **validation violation** (`sh:minCount 1`) |
| **Best use in AI systems** | Deriving classifications, semantic equivalence, transitive links | Guarding LLM extraction output and tool inputs before writes |

## Stanford's 7-step ontology design method

Adapted directly from Noy & McGuinness (*Ontology Development 101*), start small and iterate rather than modeling your entire company upfront:

1. **Determine domain and scope** — write *competency questions* the system must answer (e.g., *"Which high-severity incidents affect customers on Enterprise SLAs with no assigned on-call owner?"*).
2. **Consider reusing existing ontologies** — check standard vocabularies (`SKOS`, `Schema.org`, `FIBO` for finance, domain schemas) before inventing custom terms.
3. **Enumerate important terms** — list nouns, verbs, states, and metrics cleanly without prematurely forcing hierarchy.
4. **Define classes and hierarchy** — organize concepts **top-down** (broadest categories first), **bottom-up** (specific records grouped upward), or **middle-out** (core operational objects first — usually best for software teams).
5. **Define properties (slots)** — attach attributes and typed links between classes.
6. **Define facets & constraints** — lock value types, enumerations, `domain -> range`, and cardinality rules (`minCount`, `maxCount`).
7. **Populate and test instances** — insert real edge-case examples and verify competency questions against them.

```callout
**Common modeling dilemma (Class vs. Property vs. Instance):** Create a **subclass** only when the subtype carries distinct properties or participates in different rules (`EnterpriseCustomer` has an `assignedTAM`; `FreeCustomer` does not). If the only difference is a label (`currency = "EUR"` vs. `"USD"`), keep it a property value.
```

## Ontology-Driven Architecture (ODA)

Traditional data platforms split into silos: SQL tables know columns, BI dashboards hold metric formulas, prompts encode informal policies in English, and RAG splits unstructured PDFs into blind 512-token chunks. An AI agent dropped into that landscape guesses joins and misapplies rules.

In **Ontology-Driven Architecture**, the ontology sits above raw storage as the single semantic contract unifying four layers:

```mermaid
graph TD
    U[Raw Sources<br/>SQL, APIs, PDFs, Tickets] --> E[Ingest & Entity<br/>Resolution]
    O[(Domain Ontology<br/>Classes, Rules, SHACL)] --> E
    E --> V{Constraint Gate<br/>SHACL / Schema}
    V -->|Valid| KG[(Knowledge Graph &<br/>Semantic Layer)]
    V -->|Violation| D["Quarantine or Review"]
    KG --> R["Hybrid GraphRAG &<br/>SPARQL Retrieval"]
    O --> T["Typed Tool Actions<br/>Pre-conditions & Policy"]
    R --> A(("AI Agent or API"))
    T --> A
```

1. **The Ontology (Rulebook):** Defines domain classes, relationship signatures, invariants, and legal state transitions.
2. **The Knowledge Graph (Fact Store):** Populated entities and verified relationships linking structured records (ERP, CRM, telemetry) to unstructured documents.
3. **The Semantic Layer (Metric Interface):** Standardized definitions for computed KPIs (*Net Revenue Retention*, *SLA Breach*) so LLM text-to-query systems never invent ad-hoc SQL joins.
4. **Objects, Links & Actions (Operational Layer):** Instead of exposing raw `UPDATE` SQL or untyped REST endpoints to an AI agent, every side-effecting tool binds to an **Action** defined in the ontology — with explicit preconditions, parameter types, and post-condition checks.

### Concrete example: RDF/Turtle + SHACL + SPARQL in an IT-Ops agent

Notice how cleanly W3C standards separate structure, validation, and retrieval for an incident-response system:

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

Now **SHACL** guards writes coming from an LLM log-extractor or ticket router under closed-world constraints:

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

Finally, when the agent answers *"Which P1 incidents lack mitigation or impact Auth API?"*, it runs a deterministic **SPARQL** traversal instead of fuzzy chunk matching:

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

You do not need an enterprise RDF database on day one to adopt Ontology-Driven Architecture. Small and mid-sized AI teams get ~80% of the benefit by encoding the **same semantic contract** in Python using **Pydantic / JSON Schema + typed Graph edges + Action guards**:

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

As soon as cross-team reuse, deep multi-hop traversals, or automated reasoning becomes the bottleneck, that exact model maps 1-to-1 onto `OWL 2` / `SHACL` / `RDF` or a property graph.

## How ODA improves GraphRAG and AI agents

| Failure mode in standard LLM pipelines | How Ontology-Driven Architecture fixes it |
| --- | --- |
| **Vector RAG fails multi-hop queries** ("Which vendors supply parts inside recalled product X?") | Graph traversal (`Vendor -> supplies -> Part -> usedIn -> Product`) finds exact multi-hop paths first, then fetches text chunks scoped to those entities |
| **Unstructured entity extraction drifts** (`"customer"`, `"client"`, `"buyer"` created as duplicate node types) | LLM structured output is constrained to ontology classes + canonical identifiers; `SHACL` rejects non-conforming triples |
| **Metric hallucinations** ("Q3 churn" computed differently per SQL generation) | The **Semantic Layer** exposes governed metric definitions as reusable query primitives |
| **Unsafe agent tool writes** | Tools are modeled as ontology **Actions** carrying typed object IDs and declarative guardrails (`minCount`, state transitions, role checks) |

````worked
title: Designing competency questions and catching a multi-hop gap

### Problem
A procurement AI assistant currently uses chunked vector RAG over 4,000 PDFs (contracts, BOM spreadsheets, compliance alerts). A VP asks: *"Which active suppliers ship components using PFAS-restricted polymers into our EU medical product line?"* Explain why vector similarity fails and design the minimal ontology slice to answer it deterministically.

### Given
Three entity families live in separate files: PDF supplier contracts, CSV Bills of Materials (BOMs), and regulatory polymer bulletins.

### Find
1. Why chunk RAG drops links.
2. Minimal classes, links, and closed-world constraint needed.

### Step: Diagnose the multi-hop break
No single chunk contains *Supplier X* + *Material Y* + *Component Z* + *EU Medical Device* together. Vector search returns generic "PFAS policy" paragraphs and drops suppliers linked two hops downstream through sub-assemblies.

### Step: Specify the 4-class ontology slice
- **Classes:** `Supplier`, `Material`, `Component`, `ProductLine`.
- **Links:** `Supplier -[:SUPPLIES]-> Material`, `Material -[:USED_IN]-> Component`, `Component -[:ASSEMBLED_INTO]-> ProductLine`.
- **Facets / Rules:** `Supplier.status in {"Active", "Suspended"}`; `Material.restrictedRegulation` restricted to controlled `SKOS` regulatory codes; `ProductLine.region` required (`minCount 1`).

### Answer
With those 4 classes, 3 typed links, and 1 closed-world validation gate on `status` and `region`, the pipeline resolves `Supplier -> Material -> Component -> ProductLine` in one graph query and hands the verified supplier list + matching contract excerpts to the LLM to synthesize.

### Takeaway
Always start ODA from **competency questions that require multi-hop joins across silos**. Any question requiring 2+ hops across disconnected files is a textbook signal that flat chunk RAG needs an ontology-backed graph.
````

````challenge
title: Should this validation rule live in OWL 2 or SHACL?
kind: Architecture review

### Prompt
An enterprise ingestion team extracts medical claims into an RDF graph using an LLM. They notice 12% of extracted `Claim` nodes are missing a `claimAmount` or carry a negative value, and decide to enforce `"Every Claim must have exactly 1 positive claimAmount"` by adding an `OWL 2` cardinality restriction (`owl:cardinality 1`) and running a standard OWL reasoner. Why do bad claims keep slipping through without raising errors?

### Hint
Check which world assumption `OWL 2` uses when a triple is missing from a graph versus what `SHACL` assumes.

### Solution
`OWL 2` operates under the **Open World Assumption (OWA)**. Seeing a `Claim` without a `claimAmount`, an OWL reasoner simply assumes `"the amount exists somewhere else in the universe"` rather than reporting an error — and `owl:cardinality 1` only flags contradictions if two *distinct* values can be proven unequal.

To **reject incomplete or invalid data** at an ingestion gate, use **SHACL (`sh:NodeShape`)** under the **Closed World Assumption**: set `sh:targetClass :Claim`, `sh:path :claimAmount`, `sh:minCount 1`, `sh:maxCount 1`, and `sh:minExclusive 0`.
````

## When NOT to use full Semantic Web machinery

Ontology-Driven Architecture is high leverage, but heavy Semantic Web tooling adds real complexity when misapplied:

- **Skip RDF/OWL triplestores when:** a single Postgres schema or 3 Pydantic models in one bounded service already capture your domain with zero cross-team ambiguity.
- **Keep OWL light:** deep description-logic reasoning (`owl:equivalentClass`, complex property chains) can become slow or opaque at scale; many production teams combine lightweight **RDFS/OWL taxonomy + SHACL validation + explicit application code** instead.
- **Beware modeling paralysis:** never pause product delivery for six months to build an exhaustive "enterprise upper ontology." Follow Noy & McGuinness: scope strictly by **competency questions**, model the core objects first, and expand iteratively.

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

## Wrapping up

Models upgrade every few months, while domain meaning endures. Start with **competency questions** (Noy & McGuinness), separate **vocabulary** (`SKOS`), **domain inference** (`OWL 2` / classes & relations), and **closed-world enforcement** (`SHACL` / schema gates), and expose **typed Actions** over governed objects. When AI systems operate on an explicit ontology instead of guessing table joins and prompt prose, accuracy, safety, and auditability compound across every workflow you add. Next, see how to populate, resolve entities in, and query graphs at runtime in [Knowledge Graphs & GraphRAG](../tutorials/knowledge-graphs-and-graphrag.md).

## Sources

- Thomas R. Gruber, *A Translation Approach to Portable Ontology Specifications*, Knowledge Acquisition (1993) — origin of *"an explicit specification of a conceptualization."*
- Natalya F. Noy and Deborah L. McGuinness (Stanford Protégé), [Ontology Development 101: A Guide to Creating Your First Ontology](http://protege.stanford.edu/publications/ontology_development/ontology101.html) — classes, slots, facets, instances, competency questions, and the 7-step methodology.
- W3C Recommendation, [OWL 2 Web Ontology Language Primer (Second Edition)](https://www.w3.org/TR/owl2-primer/) (2012) — classes, axioms, reasoning profiles (`EL`, `QL`, `RL`), and open-world semantics.
- W3C Recommendation, [Shapes Constraint Language (SHACL)](https://www.w3.org/TR/shacl/) (2017) — closed-world RDF graph shapes, cardinality, datatype, and invariant validation.
- W3C Working Group Note, [SKOS Simple Knowledge Organization System Primer](https://www.w3.org/TR/skos-primer/) — controlled vocabularies, thesauri, and lightweight taxonomies.
