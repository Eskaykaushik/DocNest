# GATE DA: DBMS & Data Warehousing Notes

A **DBMS (Database Management System)** is software that stores structured tables reliably and lets many users query or update records at the same time without corrupting data. A **Data Warehouse** is a companion analytical database optimized to combine historical records from many sources for reporting and dashboards.

Database Management and Warehousing carries about **8 marks** in GATE DA. For a data scientist, it decides whether you can trust the numbers you query—covering data modelling, relational algebra, **SQL (Structured Query Language)**, normalization, transactions, and warehousing.

```callout
**In one sentence:** a correct SQL answer needs the right rows, the right duplicate rules, and the right join — not just the right column names.
```

## Fundamentals: ER modelling and the relational model

Before building tables, engineers sketch an **ER (Entity-Relationship) model**—a blueprint of real-world things and how they connect. In the **relational model**, that blueprint turns into tables called **relations**, where each row is a **tuple** and each column is an **attribute**.

| Concept | Plain-English meaning | GATE cue |
| --- | --- | --- |
| **Entity** | A distinguishable real-world object | `Student`, `Order` |
| **Attribute** | A single property describing an entity | `rollno`, `amount` |
| **Relationship** | How two or more entities connect | `Enrolls`, `Places` |
| **Cardinality** | Maximum count on each side of a link | `1:1`, `1:N`, `M:N` |
| **Candidate / Primary key** | Minimal column(s) that uniquely identify every row (`Primary` is the chosen one) | `student_id` |
| **Foreign key** | Column pointing to a key in another table to link rows | `dept_id` inside `Student` |
| **Weak entity** | Entity with no standalone key; depends on a parent "strong" entity | `OrderLine` depending on `Order` |

When converting an ER diagram into tables, an `M:N` (many-to-many) relationship requires its own **junction table** holding foreign keys from both sides. A foreign key references a candidate key in another table and may contain `NULL` (missing value) unless it is part of the primary key.

## Relational algebra: formal operations on tables

**Relational algebra** is the mathematical query language behind SQL: it takes one or two tables as input and produces a new table as output.

| Operation | Symbol | Plain-English purpose |
| --- | --- | --- |
| **Select** | `σ` | Keep only **rows** matching a condition |
| **Project** | `π` | Keep only specific **columns** |
| **Join** | `⋈` | Match and combine related rows from two tables |
| **Rename** | `ρ` | Give a table or column a temporary alias |
| **Union / Intersection / Difference** | `∪`, `∩`, `−` | Set math on two tables with identical column shapes (**union-compatible**) |

Relational algebra uses **set semantics** (duplicates are automatically removed). Standard SQL uses **bag (multiset) semantics** (duplicates stay unless you explicitly write `DISTINCT`).

## SQL essentials and evaluation order

SQL is the declarative language used to query relational databases. Consider a grouped summary query:

```sql
SELECT department, AVG(salary) AS avg_salary
FROM Employee
WHERE salary > 50000
GROUP BY department
HAVING COUNT(*) > 2
ORDER BY avg_salary DESC;
```

Even though `SELECT` is written first, the database evaluates clauses in this strict order:

`FROM` → `WHERE` → `GROUP BY` → `HAVING` → `SELECT` → `ORDER BY`

Because `WHERE` runs *before* `GROUP BY`, `WHERE` filters individual rows and **cannot** use **aggregate functions** like `COUNT(*)` or `AVG()`. Use `HAVING` to filter entire groups *after* aggregation.

## Functional dependencies and normalization

Storing the same fact repeatedly across rows causes update bugs and wasted space. **Normalization** splits poorly designed tables into clean smaller tables using **functional dependencies (`X → Y`)**, which simply means: whenever two rows agree on column(s) `X`, they must agree on `Y`.

A **superkey** is any set of columns that uniquely identifies a row; a **candidate key** is a minimal superkey (no extra columns). Columns inside any candidate key are **prime attributes**; all others are **non-prime**.

| Normal form | Plain-English requirement |
| --- | --- |
| **1NF** | Every cell holds a single atomic value (no nested lists or repeating column groups) |
| **2NF** | In 1NF, and no non-prime attribute depends on only *part* of a composite key (no partial dependency) |
| **3NF** | In 2NF, and no non-prime attribute depends on another non-prime attribute (no transitive dependency) |
| **BCNF (Boyce–Codd Normal Form)** | For every non-trivial dependency `X → Y`, the left side `X` is a **superkey** |

When splitting a table, GATE checks two properties: **lossless decomposition** (joining the split tables reproduces the exact original rows with zero fake tuples) and **dependency preservation** (every original `X → Y` rule can still be checked inside a single table without expensive joins).

## Transactions (ACID) and data warehousing

A **transaction** is a bundle of database operations (like debiting one bank account and crediting another) treated as one indivisible unit. Reliable transaction engines enforce **ACID**:

- **Atomicity** — all steps succeed together, or all roll back cleanly (no half-done updates).
- **Consistency** — every transaction moves the database from one valid constraint-obeying state to another.
- **Isolation** — concurrent transactions do not see each other's half-finished edits (preventing anomalies like **dirty reads** of uncommitted data, **non-repeatable reads** where a re-read row changes, and **phantom reads** where new matching rows appear).
- **Durability** — once committed, changes survive crashes and power loss.

Modern data teams separate day-to-day apps from analytics using two contrasting systems:

| Concept | Plain-English meaning |
| --- | --- |
| **OLTP (Online Transaction Processing)** | Day-to-day operational databases; highly normalized, optimized for fast single-row inserts/updates |
| **OLAP (Online Analytical Processing)** | Analytical warehouses; denormalized, optimized for scanning millions of historical rows |
| **Star schema** | One central **fact table** (numeric measurements at a fixed **grain**, or row granularity) linked directly to flat **dimension tables** |
| **Snowflake schema** | A star schema where dimension tables are split further into normalized sub-tables |
| **ETL (Extract, Transform, Load)** | Pipeline that pulls raw data from OLTP sources, cleans/reshapes it, and loads the warehouse |
| **Data mart** | A focused slice of a warehouse built for one team (e.g., Sales or Finance) |

```callout
**Exam cue:** if the question mentions "historical", "analytical", or "multidimensional", it is pointing at OLAP warehousing, not OLTP transaction design.
```

Click the central **Fact_Sales** table or any dimension table below to inspect the foreign keys and OLAP star-schema grain:

```kg
{
  "title": "OLAP Star Schema: Sales Data Warehouse",
  "height": 400,
  "types": {
    "Fact": { "color": 1, "badge": "FCT" },
    "Dimension": { "color": 4, "badge": "DIM" }
  },
  "nodes": [
    { "id": "fact", "label": "Fact_Sales", "type": "Fact", "props": { "grain": "1 order line", "measures": "qty, revenue_usd" } },
    { "id": "cust", "label": "Dim_Customer", "type": "Dimension", "props": { "pk": "customer_id", "attrs": "segment, city" } },
    { "id": "prod", "label": "Dim_Product", "type": "Dimension", "props": { "pk": "product_id", "attrs": "category, brand" } },
    { "id": "time", "label": "Dim_Time", "type": "Dimension", "props": { "pk": "date_id", "attrs": "quarter, year" } },
    { "id": "store", "label": "Dim_Store", "type": "Dimension", "props": { "pk": "store_id", "attrs": "region, country" } }
  ],
  "edges": [
    { "from": "fact", "to": "cust", "label": "FK customer_id", "props": { "cardinality": "N:1" } },
    { "from": "fact", "to": "prod", "label": "FK product_id", "props": { "cardinality": "N:1" } },
    { "from": "fact", "to": "time", "label": "FK date_id", "props": { "cardinality": "N:1" } },
    { "from": "fact", "to": "store", "label": "FK store_id", "props": { "cardinality": "N:1" } }
  ]
}
```

## Trade-offs: design and isolation choices

| Choice | Gain | Cost / when to avoid |
| --- | --- | --- |
| **BCNF** vs **3NF** | BCNF removes *every* FD-driven redundancy | BCNF is not always dependency-preserving; choose 3NF when preserving all FDs in single tables is required |
| **OLTP** vs **OLAP** | OLTP keeps writes fast and anomaly-free via normalization | OLTP slows down wide analytical aggregations; move heavy reporting to OLAP |
| **Star** vs **Snowflake** | Star keeps dimension joins to 1 hop (faster SQL queries) | Snowflake saves dimension disk space by normalizing attributes, at the cost of extra joins |
| **Strict isolation** vs **concurrency** | Higher isolation (Serializable) stops dirty/phantom reads | Locks or aborts slow down concurrent throughput; relax to Read Committed when approximate reads are fine |

## Common pitfalls

- Writing `col = NULL` in SQL—any comparison to `NULL` evaluates to `UNKNOWN`; always write `col IS NULL`.
- Putting an aggregate like `COUNT(*)` inside `WHERE` instead of `HAVING`.
- Relying on `NATURAL JOIN` carelessly—it silently joins on *every* column that happens to share a name across both tables.
- Confusing 3NF with BCNF when a determinant `X` is not a candidate/superkey (even if `Y` is prime).
- Using `ORDER BY salary DESC LIMIT 1 OFFSET 1` when duplicates exist—that can return the *same* top salary twice instead of the second-highest distinct value.

## Worked example

````worked
title: Second-highest distinct salary

### Problem
From `Employee(id, name, salary)`, find the name of the employee with the second-highest **distinct** salary. The table holds `(1, Ada, 90000)`, `(2, Bob, 75000)`, `(3, Cy, 90000)`, and `(4, Di, 60000)`.

### Given
Two employees share the top salary of $90000$; salaries are not unique.

### Find
The name attached to the next distinct salary, $75000$.

### Step: Find the maximum
The inner `MAX(salary)` returns $90000$.

### Step: Find the largest salary below it
```sql
SELECT MAX(salary) FROM Employee
WHERE salary < (SELECT MAX(salary) FROM Employee);
```
This returns $75000$.

### Step: Select the matching row
The outer query returns the employee whose salary equals $75000$, which is Bob.

### Answer
**Bob**.

### Takeaway
A `LIMIT 1 OFFSET 1` sort would return Cy because the duplicate $90000$ occupies the second row. Filter by value, not by position.
````

## Practice questions

```quiz
{
  "questions": [
    {
      "q": "In SQL, why can a `WHERE` clause never filter on `COUNT(*) &gt; 2` while `HAVING` can?",
      "options": ["`WHERE` only works on primary keys", "SQL evaluates `WHERE` before `GROUP BY`, before aggregates exist", "`HAVING` runs before `FROM`", "`WHERE` removes duplicate rows first"],
      "answer": 1,
      "why": "Query evaluation order is `FROM` → `WHERE` → `GROUP BY` → `HAVING` → `SELECT` → `ORDER BY`, so row-level `WHERE` executes before groups and aggregates are formed."
    },
    {
      "q": "What does `SELECT COUNT(*) FROM Employee WHERE manager_id = NULL;` return in standard SQL?",
      "options": ["The count of employees without a manager", "`0`", "Total row count of `Employee`", "Syntax error"],
      "answer": 1,
      "why": "Comparing anything with `NULL` using `=` evaluates to `UNKNOWN` (falsy in `WHERE`), so zero rows match. Always write `manager_id IS NULL`."
    },
    {
      "q": "When is a relation strictly in BCNF?",
      "options": ["It has no repeating groups", "Every non-trivial functional dependency $X \\to Y$ has a candidate/superkey $X$", "Every non-prime attribute is fully dependent on a key", "No composite attributes exist"],
      "answer": 1,
      "why": "BCNF requires that for every non-trivial FD $X \\to Y$, the left-hand determinant $X$ must be a superkey."
    },
    {
      "q": "A schema designed for historical, read-heavy analytics with a central numeric fact table linked directly to denormalised dimensions is called:",
      "options": ["Normalized OLTP schema", "Star schema (OLAP)", "Snowflake 5NF store", "Weak entity diagram"],
      "answer": 1,
      "why": "OLAP analytical warehouses use a star schema: one central fact table surrounded by denormalised dimension tables to avoid multi-hop joins."
    }
  ]
}
```

## Glossary

- **Tuple** — a single row in a relational table.
- **Candidate key** — a minimal set of columns that uniquely identifies every row.
- **Foreign key** — column(s) referencing a candidate key in another table.
- **Functional dependency** — `X → Y`, meaning equal `X` values always force equal `Y` values.
- **Fact table** — the central table of numeric business measurements in a star schema.

## Wrapping up

Practise SQL query evaluation and edge cases (`NULL`, `GROUP BY`, `HAVING`, duplicates) before normalization—query behavior wins more marks than abstract design definitions. Then drill `2NF`/`3NF`/`BCNF` and ACID isolation levels, and pair this note with [Programming, DSA & Complexity](../tutorials/gate-da-programming-dsa.md) since hash joins and indexing share the same lookup structures.

## Sources

- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [Database System Concepts — Silberschatz, Korth, Sudarshan](https://db-book.com/)
- [PostgreSQL documentation — SQL SELECT](https://www.postgresql.org/docs/current/sql-select.html)
