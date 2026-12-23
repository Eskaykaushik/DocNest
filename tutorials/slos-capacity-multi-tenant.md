# SLOs, Capacity Planning & Multi-Tenant Reliability

"The app feels slow" and "we should probably add another GPU" are not engineering plans. Running AI systems reliably for paying organizations requires turning vague reliability goals into measurable **SLIs and SLOs**, sizing compute and quotas via **capacity planning**, isolating tenants so one noisy customer never starves or leaks into another, and designing for **high availability across regions**.

This tutorial wraps up the systems-engineering track by connecting [Designing an AI System](../tutorials/system-design-method.md) and [LLM Observability](../tutorials/llm-observability.md) to production reliability operations.

```callout
**In one sentence:** define SLIs/SLOs around user-perceived latency and quality, size concurrency from peak traffic with Little's Law, isolate every tenant's data and quota in code, and design multi-provider or multi-region fallbacks before an outage forces one.
```

## SLI, SLO, and SLA: measuring what users feel

Separate the three terms cleanly:

- **SLI (Service Level Indicator):** The actual metric you measure (e.g., `% of chat requests with TTFT < 1.0s`, `% of non-5xx responses`).
- **SLO (Service Level Objective):** Your internal target over a rolling window (e.g., `99.9%` availability and `p95 TTFT < 1.2s` over 28 days).
- **SLA (Service Level Agreement):** The contractual promise with external customers (often looser than your SLO, e.g., `99.5%`, with financial credits if breached).

The gap between `100%` and your SLO is your **error budget** (`0.1%` downtime over 30 days ≈ `43 minutes`). When error budget is healthy, ship prompt and model changes fast; when error budget burns out, freeze risky rollouts and fix reliability.

For AI apps, **availability alone lies**—a `200 OK` that takes `18s` or outputs empty JSON is still broken:

| Dimension | Good AI SLI | Typical interactive SLO |
| --- | --- | --- |
| **Responsiveness** | `TTFT` (Time to First Token) | `p95 < 1.2s`, `p99 < 2.5s` |
| **Completion speed** | `TPOT` / stream stall rate | `p95 < 50ms/token` |
| **Availability** | Non-5xx / non-timeout completions | `99.9%` over 28 days |
| **Format integrity** | Schema-valid tool/JSON rate | `>= 99.5%` after repair |

## Capacity planning: from DAU to concurrency and GPUs

Capacity planning turns product forecasts into **peak RPS**, **concurrent in-flight requests**, **TPM**, and **hardware/DB headroom**.

Use **Little's Law** to connect request rate and latency to concurrency:

$$L = \lambda \times W$$

- $\lambda$ = arrival rate (requests per second)
- $W$ = average request duration (seconds)
- $L$ = average concurrent in-flight requests (connections, workers, and active GPU KV slots)

Notice why AI capacity planning surprises web engineers: if average request duration rises from `50ms` (a DB lookup) to `4s` (an LLM stream), **concurrency $L$ jumps `80×` at the exact same RPS**. Always size for **peak hour (`3×–5×` daily average)** plus **N+1 / multi-AZ redundancy** so losing one node or zone does not breach your SLO.

## Multi-tenancy: isolating data, compute, and spend

In a B2B AI product, multiple customers share your gateway, caches, vector stores, and model quotas. Multi-tenancy fails in three places:

1. **Data & retrieval leakage:** Tenant A's RAG chunks or agent memories surface in Tenant B's prompt. Never trust prompt instructions for isolation—enforce `tenant_id` in **database row-level security (RLS)**, **vector store pre-filters/namespaces**, and **cache keys** (`sha256(tenant_id + prompt)`).
2. **Noisy-neighbor quota exhaustion:** Tenant A launches a 500-concurrency script and hits your global OpenAI/Anthropic TPM limit, causing `429` errors for Tenant B. Enforce **per-tenant rate limits and concurrency caps** at the AI gateway.
3. **Cost attribution blindness:** Tag every trace and token-usage record with `tenant_id` so you spot unprofitable heavy-context tenants early.

## High availability, multi-region, and disaster recovery

```mermaid
graph TD
    U[/Global<br/>users/] --> DNS(GeoDNS /<br/>global LB)
    DNS -->|primary| R1(Region A:<br/>app + DB primary)
    DNS -->|failover| R2(Region B:<br/>app + replica)
    R1 -->|cross-region| M1((LLM Provider<br/>or Endpoint A))
    R1 -.->|fallback| M2((Region B /<br/>Provider B))
    R1 -->|async backup| S3[(Multi-region<br/>object store)]
```

- **High availability (HA):** Eliminate single points of failure inside a region by running `>= 2` stateless app replicas across multiple availability zones (AZs), a multi-AZ database primary + standby, and `>= 2` GPU replicas for self-hosted models.
- **Multi-region architecture:** Run active-active stateless gateways/apps across regions for lower RTT, or active-passive failover for regional outages. For LLM inference, **multi-region / multi-provider routing** (e.g., US-East primary failing over to US-West or a secondary model vendor) is often the cheapest, highest-impact HA win because provider regions suffer outages far more often than your own web servers.
- **Disaster recovery (DR):** Define two targets up front:
  - **RPO (Recovery Point Objective):** How much data you can afford to lose (e.g., `5 minutes` via continuous WAL archiving + cross-region S3 replication).
  - **RTO (Recovery Time Objective):** How fast you must restore service (e.g., `15 minutes` via automated DB promotion and infrastructure-as-code). Test restores quarterly—untested backups are wishful thinking.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Average CPU is 20%, yet workers hit OOM/socket limits | Little's Law ignored: 5s LLM latency × RPS created huge concurrency $L$ | Size worker pools, timeouts, and KV cache using $L = \lambda \times W$ |
| One big customer triggers `429`s for every other tenant | Global provider quota shared with no per-tenant limits | Enforce per-tenant RPM/TPM and concurrency limits in the AI gateway |
| Tenant sees another customer's prompt cache or memory | `tenant_id` omitted from cache keys or vector namespaces | Prefix every cache key, vector namespace, and SQL query with `tenant_id` |
| Single LLM region outage takes whole product offline | Hardcoded single provider/region endpoint | Add multi-region / multi-provider circuit-breaker fallback |
| Backups exist, but outage takes 6 hours to recover | Never practiced failover (`RTO` unverified) | Run periodic restore & failover drills against staging |

## A checklist

- Are SLIs/SLOs defined for **TTFT, error rate, and schema validity** (not just HTTP 200s)?
- Have you computed peak concurrent in-flight requests using $L = \lambda \times W$?
- Are `tenant_id` boundaries enforced in DB queries, vector namespaces, and cache keys?
- Do per-tenant rate limits prevent noisy neighbors from draining shared LLM quotas?
- Can your AI gateway fail over across regions or model providers automatically?
- Are RPO/RTO targets written down and backups tested via real restore drills?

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
- **Error budget** — allowable unreliability (`100% − SLO`) used to balance feature velocity against stability work.
- **Little's Law ($L = \lambda \times W$)** — fundamental queuing law linking arrival rate and latency to average concurrency.
- **Multi-tenancy** — serving multiple isolated customers on shared infrastructure via strict data, quota, and cost boundaries.
- **RPO / RTO** — maximum tolerable data-loss window and maximum tolerable recovery time after a disaster.
- **N+1 redundancy** — provisioning one extra replica beyond peak capacity so a single node failure causes zero degradation.

## Wrapping up

Reliability is arithmetic plus isolation: measure SLIs that reflect real user experience (TTFT, validity, error rate), size concurrency with Little's Law for peak hours plus `N+1` headroom, enforce tenancy in every store and cache key, and keep multi-provider/multi-region fallbacks ready. Revisit [Designing an AI System](../tutorials/system-design-method.md) and [LLM Observability](../tutorials/llm-observability.md) to connect these metrics back into your design docs and traces.

## Sources

- Beyer, B., Jones, C., Petoff, J., & Murphy, N. R., *Site Reliability Engineering* (Google SRE Book) — SLIs, SLOs, SLAs, error budgets, and capacity planning.
- Little, J. D. C., *A Proof for the Queuing Formula: $L = \lambda W$*, Operations Research 1961 — concurrency sizing under steady-state flow.
- AWS Architecture Center, [Multi-Tenant SaaS Storage & Isolation](https://docs.aws.amazon.com/whitepapers/latest/saas-architecture-fundamentals/saas-architecture-fundamentals.html) — tenant isolation, noisy-neighbor throttling, and RPO/RTO planning.
