# API Gateways, Load Balancing & Streaming Protocols

Before a single token reaches an **LLM (Large Language Model)**, every request travels through a network pipeline. Most frozen chat streams, uneven **GPU (Graphics Processing Unit)** utilization, and silent quota leaks happen in this networking layer—not inside the prompt.

This tutorial covers the front-door architecture for AI applications, extending [Designing an AI System](../tutorials/system-design-method.md) and [Serving LLM Applications](../tutorials/serving-llm-apps.md).

```callout
**In one sentence:** use a Layer-7 reverse proxy / AI gateway for authentication, token-aware rate limits, streaming timeouts, and model fallback—and choose prefix-aware load balancing and SSE/WebSocket protocols built for long-lived connections rather than 20ms JSON responses.
```

## Fundamentals: the network path of an AI request

When a user clicks "Send" in a browser or mobile app, four foundational networking components carry the request before your AI model even starts thinking:

- **DNS (Domain Name System):** The internet's address book, translating a human-readable domain like `api.example.com` into a server's numeric IP address.
- **TLS (Transport Layer Security):** The encryption handshake (HTTPS) that scrambles traffic in transit so passwords, prompts, and responses cannot be read or tampered with on the wire.
- **Load balancer:** A traffic director that spreads incoming requests across multiple healthy backend servers so no single machine overloads.
- **Reverse proxy vs. API gateway:** A **reverse proxy** sits in front of your servers to terminate TLS, shield internal IP addresses, and forward traffic; an **API (Application Programming Interface) gateway** adds application rules such as identity checks, rate limits, and logging.

Standard web apps answer in `20` milliseconds with one **JSON (JavaScript Object Notation)** payload. AI apps hold connections open for `5` to `30` seconds while streaming tokens, which breaks default web proxy settings unless you tune them deliberately.

## Client-server path: reverse proxies vs. AI gateways

In practice, teams pair a general web reverse proxy (**Nginx**, **Envoy**, **Cloudflare**) at the public edge with an **AI gateway** (**LiteLLM proxy**, **Portkey**, **Envoy AI Gateway**, or a custom FastAPI/Go service) between app servers and model backends:

```mermaid
graph TD
    C[/"Client app"/] --> RP("Reverse proxy<br/>TLS + L7 LB")
    RP --> APP("App<br/>servers")
    APP --> GW("AI gateway<br/>auth + limits")
    GW -->|"primary"| P1(("Provider A<br/>or vLLM"))
    GW -->|"fallback"| P2(("Provider B"))
    GW --> LOG[("Usage &<br/>traces")]
```

Why put a dedicated AI gateway in front of LLM calls instead of letting every microservice call OpenAI or **vLLM** (an open-source, high-throughput GPU inference server) directly?

- **Centralized secrets and PII scrubbing:** Vendor API keys stay in one locked service, and **PII (Personally Identifiable Information)**—such as emails, phone numbers, or credit card numbers—can be redacted at one boundary.
- **Unified schema and model fallback:** Switch from `gpt-4o-mini` to `claude-haiku` or self-hosted `vLLM` on HTTP `429` (rate limit) or `5xx` (server error) without redeploying six microservices.
- **Token-aware rate limits and cost tracking:** Standard API gateways count **RPS (Requests Per Second)**; AI gateways count **TPM (Tokens Per Minute)** and tag spend per `tenant_id` (customer organization) or feature.

**Trade-off (when to skip a separate AI gateway):** A small early-stage app calling one model provider from one backend service can keep gateway logic inside a shared Python/TypeScript client wrapper and add a standalone proxy later when multi-provider fallback or multi-team quotas are needed.

## Horizontal vs. vertical scaling and load balancing

To handle more traffic, systems scale in two ways:

- **Vertical scaling (scaling up):** Buying a larger server with more CPU, RAM, or GPU memory removes network hops and simplifies state—essential when fitting big model weights onto one **NVLink** (high-speed GPU-to-GPU interconnect) machine.
- **Horizontal scaling (scaling out):** Running multiple stateless app or model replicas behind a **load balancer** gives fault tolerance and elastic capacity.

The catch for AI workloads is **how** the load balancer chooses which replica gets the next request. Self-hosted engines like **vLLM** and **SGLang** use **prefix caching**—keeping the **KV cache** (Key-Value cache, the GPU memory holding intermediate attention math for earlier prompt tokens) warm so shared system prompts are not recomputed from scratch.

| LB algorithm | How it picks a server | When it works | When it breaks for AI |
| --- | --- | --- | --- |
| **Round-robin** | Rotates evenly (`1, 2, 3, 1...`) | Stateless **REST** (standard HTTP/JSON) APIs with uniform `20ms` calls | Destroys GPU prefix cache hits; piles work onto replicas stuck on `30s` generations |
| **Least-connections** | Picks the server with fewest active requests | Streaming app servers with variable response times (`1s–25s`) | Does not know which GPU replica already holds a shared prompt prefix |
| **Prefix / sticky-hash** | Hashes the leading prompt tokens (e.g., first 512 tokens) | Self-hosted `vLLM` / `SGLang` with prefix caching | One viral tenant prefix can hot-spot one GPU without a load-spillover cap |

For **stateless app servers** (FastAPI/Node orchestrators), **least-connections** is the right default. For **self-hosted GPU replicas**, use **prefix-aware routing with a load cap** (consistent hashing on the prompt prefix, spilling over to the least-loaded GPU when a replica's active queue exceeds a threshold).

### L4 vs. L7 load balancing

Network load balancers operate at two different layers of the internet stack:

- **L4 (Layer 4 — Transport Layer):** Routes raw **TCP** (reliable ordered byte stream) or **UDP** (connectionless datagrams) connections by IP and port without reading the contents. It is ultra-fast, yet **connection-sticky**: once a client opens a persistent connection, every request on that socket hits the same backend pod.
- **L7 (Layer 7 — Application Layer):** Terminates **HTTP (Hypertext Transfer Protocol)** or **gRPC (Google Remote Procedure Call)** and inspects headers, URLs, and **JWT (JSON Web Token)**—a signed digital identity credential—to route and retry individual requests across pods.

Use **L4** for raw TCP pass-through when extreme packet speed matters and connections are short, and **L7** when you need per-request routing, tenant header inspection, or HTTP/2 stream balancing.

## Choosing the streaming and RPC protocol

AI applications mix fast metadata calls with multi-second text streams and real-time voice loops. Choosing the wrong protocol causes frozen UIs or dropped mobile sessions:

| Protocol | Direction | Transport | Best fit in AI systems | Watch out for |
| --- | --- | --- | --- | --- |
| **REST (HTTP/JSON)** | Request → Single response | HTTP/1.1 or HTTP/2 | Auth, feedback, CRUD, triggering async jobs | Blocking UX if used for multi-second chat replies |
| **SSE (`text/event-stream`)** | Server → Client one-way stream | Plain HTTP | Text chat token streaming | Proxies buffering chunks or dropping idle connections at `60s` |
| **WebSockets** | **Full-duplex** (both ways at once) | Upgraded persistent TCP | Live voice/audio, interruptible agents, collaborative editing | Stateful sockets complicate rolling deploys and draining |
| **gRPC** | Strongly typed, bidirectional | **HTTP/2** + **Protobuf** (compact binary messages) | Internal microservice ↔ vector DB / GPU worker calls | Browsers need a gRPC-Web proxy; HTTP/2 connection pinning breaks naive L4 LBs |

**Critical rule on proxy buffering:** Reverse proxies like Nginx and cloud **ALBs (Application Load Balancers)** often buffer upstream responses in memory or close idle sockets after `60` seconds. For SSE token streaming, explicitly disable buffering (`X-Accel-Buffering: no`) and raise upstream read timeouts past your slowest reasoning-model pause so chunks flush immediately and streams never drop mid-thought.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Streamed reply freezes for 3–6s, then dumps all at once | Reverse proxy or **CDN (Content Delivery Network)** buffering SSE chunks | Set `X-Accel-Buffering: no` (`proxy_buffering off`) and disable gzip on stream routes |
| Stream drops abruptly at exactly `60` seconds | Default LB or gateway idle read timeout | Raise `proxy_read_timeout` (e.g., `300s`) and emit SSE heartbeat comments every `15s` |
| One backend pod hits 100% CPU while 3 others sit idle | L4 load balancer pinning multiplexed HTTP/2 / gRPC onto one TCP socket | Switch internal gRPC balancing to L7 (`Envoy`) so each RPC balances independently |
| GPU prefix cache hit rate collapses | Round-robin LB scattering identical system prompts across replicas | Route GPU traffic by prompt-prefix hash with least-load spillover |
| Rolling deploy cuts off active voice sessions | **WebSocket** pods killed immediately on **SIGTERM** (OS shutdown signal) | Drain connections gracefully with reconnect tokens and short session checkpoints |

## A checklist

- Are reverse-proxy response buffering and gzip disabled on SSE streaming routes?
- Do proxy and gateway idle timeouts exceed the worst-case reasoning pause before **TTFT (Time to First Token)**?
- Does your AI gateway track TPM and cost per tenant and support automatic provider fallback?
- Are stateless app servers using least-connections (not round-robin) for variable-duration LLM calls?
- Do internal gRPC services use L7 (per-request) load balancing rather than connection-level L4?

## Worked example

````worked
title: Fixing buffered streams and uneven GPU load behind Nginx

### Problem
A team deploys `4` stateless FastAPI app servers and `4` vLLM GPU replicas behind an Nginx reverse proxy. Users report that (1) streamed answers hang for `6` seconds and appear all at once, (2) streams drop whenever a reasoning model pauses for `65` seconds, and (3) GPU prefix caching shows only a `~22%` hit rate even though `88%` of requests share the exact same `4,000`-token system prompt.

### Given
`4` FastAPI instances; `4` vLLM replicas with prefix caching enabled; default Nginx `proxy_pass` settings (`proxy_buffering on`, `proxy_read_timeout 60s`, round-robin upstream).

### Find
The three proxy and load-balancer configuration fixes and their operational effect.

### Step: Fix the 6-second bursty delivery
Nginx defaults to `proxy_buffering on`, holding upstream bytes in memory buffers before sending them to the browser. Setting `proxy_buffering off;` (or returning `X-Accel-Buffering: no` from FastAPI) flushes every SSE `data: ...` token frame immediately, restoring perceived latency to TTFT (`~400ms`).

### Step: Fix the 65-second drops
The default `proxy_read_timeout 60s` kills any socket silent for more than `60` seconds while a reasoning model thinks. Raising `proxy_read_timeout 300s;` and emitting an empty SSE keepalive comment (`:\n\n`) every `15s` keeps the connection open through proxies and CDNs.

### Step: Fix the 22% prefix cache hit rate
Round-robin splits shared-prefix requests evenly across `4` GPU replicas (`1/4 ≈ 25%` cache affinity). Switching the vLLM upstream to **prefix-aware consistent hashing** (with active-queue spillover if one GPU saturates) raises prefix cache hits toward `~88%`.

### Answer
Disable proxy buffering on SSE routes, raise read timeouts to `300s` with `15s` heartbeats, and replace round-robin with prefix-aware L7 routing for vLLM.

### Takeaway
Default web-proxy settings are built for fast, buffered JSON responses—always tune buffering, idle timeouts, and routing locality explicitly for LLM streams.
````

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Why does an L4 (connection-level) load balancer often distribute internal gRPC traffic unevenly across 4 backend pods?",
      "options": ["gRPC uses UDP instead of TCP", "HTTP/2 multiplexes many requests over one long-lived TCP connection, so L4 pins all traffic from a client to whichever single pod accepted that TCP socket", "Protobuf disables load balancing", "L4 strips TLS certificates"],
      "answer": 1,
      "why": "L4 balances TCP connections, not individual HTTP/2 streams; L7 load balancing (or client-side round-robin) is required to spread gRPC calls across pods."
    },
    {
      "q": "A FastAPI SSE endpoint yields tokens every 30ms locally, yet behind Nginx in production users see nothing for 5 seconds and then the entire answer appears at once. What is the most likely cause?",
      "options": ["BPE tokenization stalled", "Reverse-proxy response buffering (`proxy_buffering on`) held the stream chunks before flushing", "SSE requires WebSockets", "The LLM ignored `stream=True`"],
      "answer": 1,
      "why": "Reverse proxies often buffer upstream responses by default unless `proxy_buffering off` or `X-Accel-Buffering: no` is set."
    },
    {
      "q": "When is WebSocket strictly preferable over SSE (`text/event-stream`)?",
      "options": ["One-way token streaming for text chat", "Low-latency bidirectional streams like live audio/voice where the client sends audio frames while receiving streamed responses", "Static JSON config endpoints", "Nightly batch jobs"],
      "answer": 1,
      "why": "SSE handles server-to-client text streams over plain HTTP cleanly; WebSockets shine when client and server both stream continuously."
    }
  ]
}
```

## Glossary

- **DNS / TLS** — domain-to-IP address lookup (DNS) and encrypted HTTPS transport (TLS).
- **Reverse proxy** — server sitting in front of backends to terminate TLS, shield IPs, and route traffic.
- **API / AI gateway** — L7 entry point enforcing auth, token/request rate limits, model routing, and provider fallbacks.
- **L4 vs. L7 load balancing** — routing at the TCP connection layer (L4) vs. inspecting HTTP/gRPC messages per request (L7).
- **Least-connections** — load-balancing strategy sending new work to the backend with the fewest active in-flight requests.
- **SSE (Server-Sent Events)** — unidirectional HTTP streaming format (`text/event-stream`) ideal for LLM token delivery.
- **WebSockets** — persistent, full-duplex TCP connection for real-time bidirectional voice or interactive sessions.
- **gRPC** — HTTP/2 + Protobuf framework commonly used for fast, strongly typed internal service-to-service calls.

## Wrapping up

Treat the network front door as part of your AI architecture: keep secrets, token limits, and fallbacks in an AI gateway, disable proxy buffering and extend timeouts for streams, use least-connections for app servers and prefix-aware routing for GPU replicas, and reserve WebSockets or gRPC for bidirectional or internal high-throughput hops. Next, see how persistence and consistency behave behind the gateway in [Storage, Replication & Consistency in AI Systems](../tutorials/storage-consistency-ai-apps.md).

## Sources

- Envoy Proxy Documentation, [Architecture, HTTP/2 & Load Balancing](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/arch_overview) — L4 vs. L7 proxying, gRPC balancing, and circuit breaking.
- Nginx Documentation, [ngx_http_proxy_module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) — `proxy_buffering`, `proxy_read_timeout`, and consistent hashing.
- MDN Web Docs, [Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) — `text/event-stream` framing and reconnect semantics.
