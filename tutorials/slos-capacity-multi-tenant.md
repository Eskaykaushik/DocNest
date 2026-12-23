# SLOs, Capacity Planning & Multi-Tenant Reliability

`"The app feels slow"` and `"we should probably add another GPU"` are not engineering plans. Running AI systems reliably for paying customers requires turning vague reliability goals into measurable **SLIs (Service Level Indicators)** and **SLOs (Service Level Objectives)**, sizing servers via **capacity planning**, isolating **tenants** (separate customer organizations sharing your platform), and designing for **HA (High Availability)**—keeping the service online even when machines or data centers fail.

This tutorial wraps up the systems-engineering track by connecting [Designing an AI System](../tutorials/system-design-method.md) and [LLM Observability](../tutorials/llm-observability.md) to production reliability operations.

```callout
**In one sentence:** define SLIs/SLOs around user-perceived latency and quality, size concurrency from peak traffic with Little's Law, isolate every tenant's data and quota in code, and design multi-provider or multi-region fallbacks before an outage forces one.
```

## Fundamentals: why AI reliability differs from standard web apps

Traditional web endpoints execute a quick **DB (Database)** query and return in `30–50ms`. AI endpoints stream tokens over `2–10` seconds, consume shared third-party **TPM (Tokens Per Minute)** quotas, and can return an HTTP `200 OK` ("success") containing malformed **JSON (JavaScript Object Notation)** or an empty answer.

Because requests stay open `100×` longer and touch multiple customer organizations on shared **GPUs (Graphics Processing Units)** and vendor accounts, reliability depends on four pillars: clear targets, concurrency math, strict tenant boundaries, and regional failover.

## SLI, SLO, and SLA: measuring what users feel

Separate the three reliability acronyms cleanly:

- **SLI (Service Level Indicator):** The exact metric you measure (for example, `% of chat requests with TTFT < 1.0s` or `% of non-5xx responses`, where **`5xx`** means HTTP server errors).
- **SLO (Service Level Objective):** Your internal engineering target over a rolling window (such as `99.9%` availability and **`p95`** [95th percentile—faster than the slowest 5%] `TTFT < 1.2s` over 28 days).
- **SLA (Service Level Agreement):** The legal contract promised to paying customers (usually looser than your SLO, e.g., `99.5%`, with service credits if breached).

The gap between `100%` and your SLO is your **error budget** (`0.1%` downtime over 30 days ≈ `43 minutes`). When your error budget is healthy, ship prompt and model changes fast; when the budget runs low, freeze risky launches and fix reliability.

For AI products, **HTTP availability alone lies**—a `200 OK` taking `18` seconds or returning broken JSON is still a broken user experience:

| Dimension | Good AI SLI | Typical interactive SLO |
| --- | --- | --- |
| **Responsiveness** | **TTFT (Time to First Token)** | `p95 < 1.2s`, **`p99`** (99th percentile) `< 2.5s` |
| **Generation speed** | **TPOT (Time Per Output Token)** / stream stall rate | `p95 < 50ms/token` |
| **Availability** | Non-5xx / non-timeout completions | `99.9%` over 28 days |
| **Format integrity** | Schema-valid tool/JSON rate | `>= 99.5%` after repair |

## Capacity planning: from DAU to concurrency and GPUs

Capacity planning translates product forecasts—like **DAU (Daily Active Users)**—into peak **RPS (Requests Per Second)**, **concurrent in-flight requests**, **TPM**, and database/GPU headroom.

Use **Little's Law**, a foundational queuing rule proving that average concurrency equals arrival rate times average wait duration:

$$L = \lambda \times W$$

- $\lambda$ = arrival rate (requests per second)
- $W$ = average request duration (seconds)
- $L$ = average concurrent in-flight requests (open sockets, worker slots, and active GPU **KV [Key-Value] cache** slots)

Notice why AI capacity surprises web engineers: if average request duration rises from `50ms` (a SQL lookup) to `4s` (an LLM stream), **concurrency $L$ jumps `80×` at the exact same RPS**.

Always size for **peak traffic (`3×–5×` daily average)** plus **N+1 redundancy** (provisioning at least one extra machine beyond peak need `N` so losing a single node causes zero downtime) across multiple **AZs (Availability Zones—isolated physical data centers within one cloud region)**.

## Multi-tenancy: isolating data, compute, and spend

In a B2B AI product, multiple organizations share your gateway, caches, and search indexes. Multi-tenancy fails in three places:

1. **Data and retrieval leakage:** Tenant A's **RAG (Retrieval-Augmented Generation)** snippets or agent memories leak into Tenant B's prompt. Never rely on prompt wording for isolation—enforce `tenant_id` in **RLS (Row-Level Security—database rules filtering rows per tenant)**, vector store namespaces/pre-filters, and cache keys hashed with **`sha256`** (`sha256(tenant_id + prompt)`).
2. **Noisy-neighbor quota exhaustion:** Tenant A launches a 500-concurrency script and drains your shared OpenAI/Anthropic TPM quota, causing HTTP `429` (*Too Many Requests*) failures for Tenant B. Enforce **per-tenant rate limits and concurrency caps** at the AI gateway.
3. **Cost attribution blindness:** Tag every trace and token bill with `tenant_id` so you spot unprofitable heavy-context tenants early.

## High availability, multi-region, and disaster recovery

```mermaid
graph TD
    U[/"Global<br/>users"/] --> DNS("GeoDNS /<br/>global LB")
    DNS -->|"primary"| R1("Region A:<br/>app + DB primary")
    DNS -->|"failover"| R2("Region B:<br/>app + replica")
    R1 -->|"cross-region"| M1(("LLM Provider<br/>or Endpoint A"))
    R1 -.->|"fallback"| M2(("Region B /<br/>Provider B"))
    R1 -->|"async backup"| S3[("Multi-region<br/>object store")]
```

- **High availability (HA):** Remove single points of failure inside a region using **GeoDNS** (DNS routing users to the nearest healthy region) + a global **LB (Load Balancer)**, `>= 2` stateless app pods across AZs, a multi-AZ database primary + standby, and `>= 2` GPU replicas for self-hosted models.
- **Multi-region trade-offs (active-active vs. active-passive):** **Active-active** serves traffic from multiple regions simultaneously to lower **RTT (Round-Trip Time—network travel delay)**, while **active-passive** keeps a standby region ready for failover at lower database complexity. For LLM apps, **multi-region / multi-provider model routing** (failing over from US-East to US-West or a secondary model vendor) offers the highest **ROI (Return on Investment)** because model endpoints suffer outages far more often than stateless web servers.
- **Disaster recovery (DR):** Define two clear recovery targets before an outage:
  - **RPO (Recovery Point Objective):** Maximum acceptable data loss (e.g., `5 minutes` via continuous **WAL [Write-Ahead Log—the database's sequential change log]** archiving to cross-region **S3** object storage).
  - **RTO (Recovery Time Objective):** Maximum time allowed to restore service (e.g., `15 minutes` via automated DB promotion and **IaC [Infrastructure-as-Code]** scripts). Practice real restore drills quarterly—untested backups often fail during emergencies.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Average CPU is 20%, yet workers hit **OOM (Out of Memory)** / socket limits | Little's Law ignored: 5s LLM latency × RPS created massive concurrency $L$ | Size worker pools, timeouts, and KV cache using $L = \lambda \times W$ |
| One big customer triggers `429`s for every other tenant | Global provider quota shared with no per-tenant limits | Enforce per-tenant RPM/TPM and concurrency caps in the AI gateway |
| Tenant sees another customer's prompt cache or memory | `tenant_id` omitted from cache keys or vector namespaces | Prefix every cache key, vector namespace, and SQL query with `tenant_id` |
| Single LLM region outage takes the whole product offline | Hardcoded single provider/region endpoint | Add multi-region / multi-provider circuit-breaker fallback |
| Backups exist, yet outage takes 6 hours to recover | Failover never practiced (`RTO` unverified) | Run periodic restore and failover drills against staging |

## A checklist

- Are SLIs and SLOs defined for **TTFT, TPOT, error rate, and schema validity** (not just HTTP 200s)?
- Have you computed peak concurrent in-flight requests using $L = \lambda \times W$?
- Are `tenant_id` boundaries enforced in DB queries (RLS), vector namespaces, and cache keys?
- Do per-tenant rate limits stop noisy neighbors from exhausting shared LLM quotas?
- Can your AI gateway fail over across regions or model providers automatically?
- Are RPO and RTO targets written down and verified by real restore drills?

## Worked example

````worked
title: Capacity planning an AI gateway and GPU pool using Little's Law

### Problem
A support copilot expects `300,000` requests/day, with `40%` of daily traffic arriving during a `2`-hour morning peak (`3×` average). Average end-to-end streaming response takes `4.0` seconds, and each active request consumes `~1.2 GB` of GPU KV cache (plus `20%` buffer for burst spikes and `N+1` HA). How many concurrent in-flight connections and how much GPU KV memory do you need at peak?

### Given
Daily volume = `300,000` reqs; peak window = `40%` (`120,000` reqs) over `2 hours` (`7,200 s`); avg duration $W = 4.0\text{ s}$; KV per request = `1.2 GB`; burst multiplier = `1.2×`.

### Find
Peak arrival rate ($\lambda$), peak concurrent requests ($L$), and cluster KV memory needed.

### Step: Compute peak arrival rate $\lambda$
$$\lambda = \frac{120,000\text{ reqs}}{7,200\text{ s}} \approx 16.67\text{ req/s}$$

### Step: Apply Little's Law for concurrent in-flight requests $L$
$$L = \lambda \times W = 16.67 \times 4.0 \approx 66.7 \rightarrow 67\text{ concurrent requests}$$
With a `1.2×` micro-burst buffer: `67 × 1.2 ≈ 80` concurrent slots.

### Step: Size GPU KV memory and HA headroom
Active KV pool needed: `80 × 1.2 GB = 96 GB` of **free KV VRAM** (after subtracting model weights). If each replica provides `48 GB` of free KV VRAM, you need `2` replicas to serve peak—so deploy **`3` replicas (`N+1` HA)** across availability zones (`144 GB` total KV VRAM) so losing one node still keeps `96 GB` available without preemptions.

### Answer
Provision for **`80` concurrent streaming connections** and **`3` replicas (`144 GB` total KV VRAM)** to survive peak bursts and a single-node failure within SLO.

### Takeaway
Because LLM requests last seconds rather than milliseconds, Little's Law ($L = \lambda \times W$) turns modest RPS into high concurrency—size sockets, pools, and KV VRAM for peak $L$, not daily averages.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Using Little's Law ($L = \\lambda \\times W$), if an AI service handles `25` requests/sec and average LLM streaming duration rises from `2s` to `6s`, what happens to concurrent in-flight requests $L$?",
      "options": ["Concurrency drops by 3×", "Concurrency triples from `50` to `150` active slots even though RPS stayed identical", "Concurrency stays `25`", "RPS drops to zero"],
      "answer": 1,
      "why": "Concurrency scales linearly with both arrival rate AND response duration; slower models tie up proportionally more connections, workers, and KV blocks."
    },
    {
      "q": "What is the safest way to stop Tenant A's cached answers or RAG chunks from leaking to Tenant B?",
      "options": ["Ask the LLM in the system prompt not to mix customers", "Include `tenant_id` structurally in cache keys, vector store namespaces/pre-filters, and database row-level security", "Use `temperature=0`", "Disable streaming"],
      "answer": 1,
      "why": "Tenancy is a storage and code boundary—never rely on prompt wording to isolate customer data."
    },
    {
      "q": "Why is multi-provider or multi-region model routing often the highest-ROI HA investment for an LLM application?",
      "options": ["It eliminates the need for observability", "Managed LLM APIs experience regional outages and `429` spikes more frequently than static web servers, so failing over models/regions keeps the app up", "It removes RPO requirements for SQL databases", "It turns HTTP into UDP"],
      "answer": 1,
      "why": "Routing around a degraded provider region or endpoint protects user-facing availability without complex active-active database replication."
    }
  ]
}
```

## Glossary

- **SLI / SLO / SLA** — measured indicator, internal reliability target (with error budget), and external customer contract.
- **TTFT / TPOT** — Time to First Token and Time Per Output Token, measuring streaming responsiveness.
- **Error budget** — allowable unreliability (`100% − SLO`) balancing release speed against stability work.
- **Little's Law ($L = \lambda \times W$)** — queuing law linking arrival rate and duration to average concurrency.
- **Multi-tenancy** — serving multiple isolated customer organizations on shared infrastructure via strict data, quota, and cost boundaries.
- **RPO / RTO** — maximum tolerable data-loss window and maximum tolerable recovery time after a disaster.
- **N+1 redundancy** — provisioning one extra replica beyond peak capacity `N` so a single failure causes zero degradation.

## Wrapping up

Reliability is arithmetic plus isolation: measure SLIs that reflect real user experience (TTFT, TPOT, validity, error rate), size concurrency with Little's Law for peak hours plus `N+1` headroom, enforce tenancy in every store and cache key, and keep multi-provider or multi-region fallbacks ready. Revisit [Designing an AI System](../tutorials/system-design-method.md) and [LLM Observability](../tutorials/llm-observability.md) to connect these metrics back into your design docs and traces.

## Sources

- Beyer, B., Jones, C., Petoff, J., & Murphy, N. R., *Site Reliability Engineering* (Google SRE Book) — SLIs, SLOs, SLAs, error budgets, and capacity planning.
- Little, J. D. C., *A Proof for the Queuing Formula: $L = \lambda W$*, Operations Research 1961 — concurrency sizing under steady-state flow.
- AWS Architecture Center, [Multi-Tenant SaaS Storage & Isolation](https://docs.aws.amazon.com/whitepapers/latest/saas-architecture-fundamentals/saas-architecture-fundamentals.html) — tenant isolation, noisy-neighbor throttling, and RPO/RTO planning.
