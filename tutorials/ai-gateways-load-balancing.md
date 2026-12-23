# API Gateways, Load Balancing & Streaming Protocols

Before a single token reaches an LLM, your request crosses a client-server network path: DNS, TLS termination, a reverse proxy or API gateway, load balancing across app servers, and a second hop to model providers or self-hosted GPU replicas. Most streaming freezes, uneven GPU utilization, and silent auth/quota leaks happen in this networking layer—not inside the prompt.

This tutorial covers the front-door architecture for AI applications, extending [Designing an AI System](../tutorials/system-design-method.md) and [Serving LLM Applications](../tutorials/serving-llm-apps.md).

```callout
**In one sentence:** use an L7 reverse proxy / AI gateway for auth, rate limits, streaming timeouts, and model fallback—and choose prefix-aware load balancing and SSE/WebSocket protocols built for long-lived connections rather than 20ms JSON responses.
```

## Client-server path: reverse proxies vs. AI gateways

In a standard web stack, a **reverse proxy** (Nginx, Envoy, Cloudflare) terminates TLS, compresses payloads, shields backend IPs, and routes traffic. An **API gateway** adds application-level controls: JWT/API key validation, per-tenant rate limits, request logging, and versioning.

For AI workloads, an **AI gateway** (LiteLLM proxy, Portkey, Envoy AI Gateway, or a custom FastAPI/Go service) sits between your app servers and model backends:

```mermaid
graph TD
    C[/Client app/] --> RP(Reverse proxy<br/>TLS + L7 LB)
    RP --> APP(App<br/>servers)
    APP --> GW(AI gateway<br/>auth + limits)
    GW -->|primary| P1((Provider A<br/>or vLLM))
    GW -->|fallback| P2((Provider B))
    GW --> LOG[(Usage &<br/>traces)]
```

Why put a gateway in front of LLM calls instead of letting every microservice call OpenAI/vLLM directly?

- **Centralized keys and PII redaction:** Providers' keys stay in one place, and prompt scrubbing runs at one boundary.
- **Unified schema and model fallback:** Swap `gpt-4o-mini` → `claude-haiku` or self-hosted `vLLM` on `429`/`5xx` without redeploying 6 services.
- **Token-aware rate limiting & cost attribution:** Standard API gateways count *requests per second*; AI gateways count *tokens per minute (TPM)* and tag spend per `tenant_id` or `feature`.

## Horizontal vs. vertical scaling and load balancing

- **Vertical scaling** (bigger CPU/RAM/GPU box) removes network hops and simplifies state—great up to a point, especially when fitting larger model weights onto a single NVLink node.
- **Horizontal scaling** (adding stateless app replicas behind a **load balancer**) gives fault tolerance and elastic throughput.

The catch with AI backends is **how** the load balancer chooses the next target:

| LB algorithm | How it picks a server | When it works | When it breaks for AI |
| --- | --- | --- | --- |
| **Round-robin** | Rotates evenly through targets | Stateless REST APIs with uniform 20ms requests | Destroys GPU prefix cache hits; overloads workers stuck on 30-second generations |
| **Least-connections** | Sends to backend with fewest active requests | Streaming LLM apps with variable response times (`1s–25s`) | Doesn't know which GPU holds a shared prompt prefix |
| **Prefix / sticky-hash** | Hashes system prompt prefix (e.g., first 512 tokens) | Self-hosted vLLM/SGLang with prefix caching | One viral tenant prefix can hot-spot a single replica without bounded-load fallback |

For **stateless app servers** (FastAPI/Node orchestrators), **least-connections** works well. For **self-hosted LLM workers**, use **prefix-aware routing with a load cap** (consistent hashing on prefix, spilling over when a replica's KV cache or active queue exceeds a threshold).

**L4 vs. L7 load balancing:** L4 (TCP/UDP) is ultra-fast and preserves long-lived connections, while L7 (HTTP/gRPC) inspects headers, paths, and JWT claims for per-tenant routing and retries—at the cost of terminating and re-parsing HTTP.

## Choosing the streaming and RPC protocol

AI apps mix short control calls with multi-second token streams and bidirectional voice/multimodal loops:

| Protocol | Direction | Transport | Best fit in AI systems | Watch out for |
| --- | --- | --- | --- | --- |
| **REST (HTTP/JSON)** | Request → Response | HTTP/1.1 or 2 | Auth, CRUD, feedback, eval triggers | Blocking UX if used for multi-second chat replies |
| **SSE (`text/event-stream`)** | Server → Client stream | Plain HTTP | Text chat streaming (`POST /chat` or `GET`) | Proxies buffering chunks (`proxy_buffering off` needed) or 60s idle timeouts |
| **WebSockets** | Full-duplex (both ways) | Upgraded TCP | Voice/realtime audio, interruptible agents, live collab | Stateful connections complicate rolling deploys and LB draining |
| **gRPC** | Strongly typed, bidirectional | HTTP/2 + Protobuf | Internal microservice ↔ vector DB / inference worker hops | Browser support needs gRPC-Web proxy; HTTP/2 single-TCP pinning can skew naive L4 LBs |

Note on **proxy buffering**: Nginx and managed ALBs often buffer upstream responses by default or enforce a `60s` idle timeout. For SSE token streaming, disable response buffering (`X-Accel-Buffering: no`) and raise upstream read timeouts above your slowest reasoning-model pause, or the proxy will hold tokens and dump them all at once—or drop the stream mid-answer.

## Common failure modes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Streaming arrives in big 3-second chunks | Reverse proxy / CDN buffering SSE frames | Set `X-Accel-Buffering: no` and disable gzip/buffering on stream routes |
| Stream drops at exactly 60 seconds | Default LB / gateway idle timeout | Raise read timeout (e.g., `180s`) and emit SSE heartbeat comments |
| One backend hits 100% while others idle | L4 load balancer pinning HTTP/2/gRPC onto one TCP connection | Use L7 HTTP/2 load balancing (`Envoy`) so streams balance per-RPC |
| Prefix cache hit rate collapses | Round-robin LB across GPU replicas | Route by prompt-prefix hash with least-load spillover |
| Rolling deploy kills active voice sessions | WebSocket servers drained immediately on SIGTERM | Drain gracefully with reconnect tokens and short session checkpoints |

## A checklist

- Are reverse proxy response buffering and gzip disabled on SSE streaming routes?
- Do proxy/gateway idle timeouts exceed the worst-case reasoning pause (`TTFT`)?
- Does your AI gateway track TPM/cost per tenant and support provider fallback?
- Are stateless app servers using least-connections (not round-robin) for variable-length LLM requests?
- Do internal gRPC services use L7 (per-request) load balancing rather than connection-level L4?

## Worked example

````worked
title: Fixing buffered streams and uneven GPU load behind Nginx

### Problem
A team deploys 4 stateless FastAPI app servers and 4 vLLM GPU replicas behind Nginx. Users complain that (1) streamed answers hang for `6` seconds and appear all at once, (2) streams drop whenever a reasoning query pauses for `65` seconds, and (3) prefix caching on vLLM shows only `~22%` hit rate despite `88%` of requests sharing the same 4,000-token system prompt.

### Given
`4` FastAPI instances; `4` vLLM replicas with prefix caching enabled; default Nginx `proxy_pass` config (`proxy_buffering on`, `proxy_read_timeout 60s`, round-robin upstream).

### Find
The three proxy/LB configuration fixes and their operational effect.

### Step: Fix the 6-second bursty delivery
Nginx defaults to `proxy_buffering on`, collecting upstream bytes into memory buffers before flushing. Setting `proxy_buffering off;` (or `X-Accel-Buffering: no` from FastAPI) flushes each SSE `data: ...` token frame immediately, dropping perceived latency back to TTFT (`~400ms`).

### Step: Fix the 65-second drops
Default `proxy_read_timeout 60s` closes the connection if a thinking model pauses >60s between tokens. Raising `proxy_read_timeout 300s` and emitting a `:\n\n` SSE keepalive comment every `15s` keeps the tunnel open across proxies and CDNs.

### Step: Fix the 22% prefix cache hit rate
Round-robin splits shared-prefix requests evenly across 4 replicas (`1/4 ≈ 25%` cache affinity). Switching the vLLM upstream to **prefix-aware / consistent-hash routing** (or `hash $http_x_prompt_prefix consistent;` with health/queue spillover) raises prefix cache hits toward `~88%`.

### Answer
Disable proxy buffering on SSE routes, extend read timeouts + emit heartbeats, and replace round-robin with prefix-aware L7 routing for vLLM.

### Takeaway
Default web-proxy settings are tuned for fast, buffered HTML/JSON responses—always tune buffering, idle timeouts, and routing locality explicitly for LLM streams.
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

- **Reverse proxy** — server sitting in front of backends to handle TLS, routing, caching, and connection shielding.
- **API / AI gateway** — L7 entry point enforcing auth, token/request rate limits, model routing, and provider fallbacks.
- **L4 vs. L7 load balancing** — routing at the TCP connection layer (L4) vs. inspecting HTTP/gRPC messages per request (L7).
- **Least-connections** — load-balancing strategy sending new work to the backend with the fewest active in-flight requests.
- **SSE (Server-Sent Events)** — unidirectional HTTP streaming format (`text/event-stream`) ideal for LLM token delivery.
- **gRPC** — HTTP/2 + Protobuf RPC framework commonly used for low-overhead internal service-to-service calls.

## Wrapping up

Treat the network front door as part of your AI architecture: keep keys, limits, and fallbacks in an AI gateway, disable proxy buffering and extend timeouts for streams, use least-connections for app servers and prefix-aware routing for GPU workers, and reserve WebSockets/gRPC for bidirectional or internal high-throughput hops. Next, see how persistence and consistency behave behind the gateway in [Storage, Replication & Consistency in AI Systems](../tutorials/storage-consistency-ai-apps.md).

## Sources

- Envoy Proxy Documentation, [Architecture, HTTP/2 & Load Balancing](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/arch_overview) — L4 vs. L7 proxying, gRPC balancing, and circuit breaking.
- Nginx Documentation, [ngx_http_proxy_module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) — `proxy_buffering`, `proxy_read_timeout`, and consistent hashing.
- MDN Web Docs, [Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) — `text/event-stream` framing and reconnect semantics.
