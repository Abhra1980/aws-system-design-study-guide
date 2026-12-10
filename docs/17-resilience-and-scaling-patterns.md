# 17 — Resilience and Scaling Patterns

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

This document collects the **reusable patterns** that let the four reference systems grow without falling over: how to keep servers interchangeable, how to scale databases step by step, how caches stay correct, how failures are contained, and how traffic is limited fairly. Every pattern ends with where it is used in LinkLite, PicShare, ChatPulse and ShopStack.

> In distributed systems, failure is normal. A database gets slow, a dependency times out, a whole AZ disappears. Good design assumes this will happen and decides **in advance** what the system does when it does.

## Table of contents

1. [Stateless vs stateful](#1-stateless-vs-stateful)
2. [Monolith vs microservices](#2-monolith-vs-microservices)
3. [The database scaling ladder](#3-the-database-scaling-ladder)
4. [Sharding](#4-sharding)
5. [CAP theorem and PACELC](#5-cap-theorem-and-pacelc)
6. [Caching strategies](#6-caching-strategies)
7. [Resilience patterns](#7-resilience-patterns)
8. [Rate limiting](#8-rate-limiting)
9. [Patterns applied to each product](#9-patterns-applied-to-each-product)
10. [Related documents](#related-documents)

---

## 1. Stateless vs stateful

A **stateless** server keeps nothing about a user between requests: no session in memory, no files on local disk. Every request carries what it needs (a signed JWT) or fetches it from a shared store. A **stateful** component remembers previous interactions: a database, a cache, or a WebSocket connection.

```mermaid
flowchart LR
    subgraph Stateful["Stateful app tier - fragile"]
        U1["User"] --> Lb1["Load balancer<br/>sticky sessions"]
        Lb1 --> A1["Server A<br/>holds session in memory"]
        Lb1 -.->|"A dies - user logged out"| B1["Server B<br/>knows nothing"]
    end
    subgraph Stateless["Stateless app tier - scalable"]
        U2["User with JWT"] --> Lb2["Load balancer<br/>any target"]
        Lb2 --> A2["Server A"]
        Lb2 --> B2["Server B"]
        A2 --> Shared["Shared Redis and databases"]
        B2 --> Shared
    end
    classDef client fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef edge fill:#C4B5FD,stroke:#6D28D9,stroke-width:2px,color:#2E1065
    classDef network fill:#93C5FD,stroke:#1D4ED8,stroke-width:2px,color:#172554
    classDef compute fill:#FDBA74,stroke:#C2410C,stroke-width:2px,color:#431407
    classDef data fill:#86EFAC,stroke:#15803D,stroke-width:2px,color:#052E16
    classDef cache fill:#FCA5A5,stroke:#B91C1C,stroke-width:2px,color:#450A0A
    classDef storage fill:#5EEAD4,stroke:#0F766E,stroke-width:2px,color:#042F2E
    classDef messaging fill:#F9A8D4,stroke:#BE185D,stroke-width:2px,color:#500724
    classDef security fill:#CBD5E1,stroke:#334155,stroke-width:2px,color:#0F172A
    classDef observe fill:#67E8F9,stroke:#0E7490,stroke-width:2px,color:#083344
    classDef external fill:#E5E7EB,stroke:#6B7280,stroke-width:2px,stroke-dasharray:5 5,color:#111827
    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    class U1,U2 client
    class Lb1,Lb2 network
    class A1 compute
    class B1 bad
    class A2,B2 compute
    class Shared cache
    style Stateful fill:#FFF1F2,stroke:#BE123C,stroke-width:2px,stroke-dasharray:6 4
    style Stateless fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
```

| | Stateless tier | Stateful component |
|---|---|---|
| Scaling | Add or remove copies freely | Needs replication, partitioning or failover |
| Failure | Another copy takes over instantly | Needs a replica, a standby or reconnection |
| Deployment | Blue/green and rolling are trivial | Needs draining (connections) or migration (data) |
| Examples here | All ECS services, all Lambdas | RDS, DynamoDB, Redis, API Gateway WebSocket connections |

**Rule of thumb:** push state **down** into managed stores that are built to be stateful, and keep everything above them stateless ([ADR-003](16-architecture-decision-records.md#adr-003)).

---

## 2. Monolith vs microservices

A **monolith** is one codebase deployed as one unit. **Microservices** split the system into small services, each owning one business capability and its own data, and talking over APIs or events.

| Aspect | Monolith | Microservices |
|---|---|---|
| Getting started | Fast: one repo, one deploy, one database | Slower: service template, CI/CD per service, contracts |
| Scaling | Scale the whole app even if only one part is hot | Scale only the hot service (e.g. `search-service` during a sale) |
| Failure isolation | One memory leak can take everything down | A failing service degrades one feature |
| Team autonomy | Teams step on each other in one codebase | Teams own and release services independently |
| Data consistency | Easy: one database transaction | Hard: events, outbox, sagas, eventual consistency |
| Operations | One thing to monitor | Distributed tracing, service discovery, many dashboards |

**When to choose which:** start with a **modular monolith** when the team is small or the domain is still unclear. Move to microservices when there are independent scaling needs, several teams, or very different reliability requirements per capability. Microservices are **not automatically better**: the architecture should fit the business and the team.

**In this package:** LinkLite is effectively a tiny monolith split into functions by trigger. PicShare uses 4 services. ShopStack uses 8, because checkout, search and recommendations have very different scaling and reliability profiles.

---

## 3. The database scaling ladder

When the database becomes the bottleneck, climb the ladder **one rung at a time**. Each rung costs more complexity than the one below it, so only climb when measurements say you must.

```mermaid
flowchart TB
    S1["1. Optimise queries<br/>EXPLAIN ANALYZE, remove N+1 calls"] --> S2["2. Add the right indexes<br/>match real query patterns"]
    S2 --> S3["3. Cache hot reads<br/>ElastiCache cache-aside"]
    S3 --> S4["4. Read replicas<br/>route read-only queries"]
    S4 --> S5["5. Scale up the primary<br/>bigger instance class"]
    S5 --> S6["6. Partition or shard<br/>split data across databases"]
    S1 -.- Cheap["Cheap and simple"]
    S6 -.- Costly["Powerful but complex"]
    classDef client fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef edge fill:#C4B5FD,stroke:#6D28D9,stroke-width:2px,color:#2E1065
    classDef network fill:#93C5FD,stroke:#1D4ED8,stroke-width:2px,color:#172554
    classDef compute fill:#FDBA74,stroke:#C2410C,stroke-width:2px,color:#431407
    classDef data fill:#86EFAC,stroke:#15803D,stroke-width:2px,color:#052E16
    classDef cache fill:#FCA5A5,stroke:#B91C1C,stroke-width:2px,color:#450A0A
    classDef storage fill:#5EEAD4,stroke:#0F766E,stroke-width:2px,color:#042F2E
    classDef messaging fill:#F9A8D4,stroke:#BE185D,stroke-width:2px,color:#500724
    classDef security fill:#CBD5E1,stroke:#334155,stroke-width:2px,color:#0F172A
    classDef observe fill:#67E8F9,stroke:#0E7490,stroke-width:2px,color:#083344
    classDef external fill:#E5E7EB,stroke:#6B7280,stroke-width:2px,stroke-dasharray:5 5,color:#111827
    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    class S1,S2 good
    class S3 cache
    class S4,S5 data
    class S6 bad
    class Cheap good
    class Costly bad
```

### 3.1 Indexing

Without an index, finding one user by email among 10 M rows means a **full table scan**, reading every row. A **B-tree index** keeps the indexed column sorted in a balanced tree. The database walks from the root down to the right leaf in about `log(n)` steps, which is only a handful of page reads even for millions of rows. Then it jumps straight to the row.

| | Benefit | Cost |
|---|---|---|
| Reads | Lookups, range scans and `ORDER BY` on the indexed columns become fast | — |
| Writes | — | Every `INSERT`/`UPDATE`/`DELETE` must also update each index |
| Storage | — | Each index takes disk and memory |

**Practice:** index for **real query patterns** only. Examples: `users(username)` unique, `follows(followee_id)` for "who follows me", `orders(customer_id, created_at DESC)` for order history. Review unused indexes quarterly. In DynamoDB the same idea appears as the **partition/sort key design** and **GSIs**.

### 3.2 Read replicas vs Multi-AZ

| | Multi-AZ standby | Read replica |
|---|---|---|
| Purpose | **High availability**: automatic failover | **Read scaling**: offload read traffic |
| Replication | Synchronous | Asynchronous (so **replication lag** is possible) |
| Serves reads? | No, the standby is idle in the classic setup | Yes |
| Used here | Every RDS database in `prod` | PicShare `users`/`follows`, ShopStack catalog reads |

Replica lag means a user might not see their own write right away. Read-your-own-writes paths (for example, "show my order right after I place it") go to the **primary**.

---

## 4. Sharding

**Sharding** splits one large dataset horizontally across several databases (shards). Each shard holds a subset of rows chosen by a **shard key**. It raises storage and write capacity beyond what one primary can handle, at the price of real complexity.

```mermaid
flowchart LR
    Req["Query for user_id 8841"] --> Router["Shard router<br/>hash of user_id on a ring"]
    Router --> Ring{"Consistent hash ring"}
    Ring -->|"range A"| Sh1["Shard 1"]
    Ring -->|"range B"| Sh2["Shard 2"]
    Ring -->|"range C"| Sh3["Shard 3"]
    Ring -.->|"add shard 4 - only one range moves"| Sh4["Shard 4 new"]
    classDef client fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef edge fill:#C4B5FD,stroke:#6D28D9,stroke-width:2px,color:#2E1065
    classDef network fill:#93C5FD,stroke:#1D4ED8,stroke-width:2px,color:#172554
    classDef compute fill:#FDBA74,stroke:#C2410C,stroke-width:2px,color:#431407
    classDef data fill:#86EFAC,stroke:#15803D,stroke-width:2px,color:#052E16
    classDef cache fill:#FCA5A5,stroke:#B91C1C,stroke-width:2px,color:#450A0A
    classDef storage fill:#5EEAD4,stroke:#0F766E,stroke-width:2px,color:#042F2E
    classDef messaging fill:#F9A8D4,stroke:#BE185D,stroke-width:2px,color:#500724
    classDef security fill:#CBD5E1,stroke:#334155,stroke-width:2px,color:#0F172A
    classDef observe fill:#67E8F9,stroke:#0E7490,stroke-width:2px,color:#083344
    classDef external fill:#E5E7EB,stroke:#6B7280,stroke-width:2px,stroke-dasharray:5 5,color:#111827
    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    class Req client
    class Router,Ring compute
    class Sh1,Sh2,Sh3 data
    class Sh4 good
```

| Concern | What it means | How we handle it |
|---|---|---|
| **Shard key choice** | Decides which shard a row lives on. A good key spreads load **and** keeps related data together | Use a high-cardinality key that matches the main access pattern: `follower_id` for "who do I follow", `conversation_id` for messages |
| **Hot shards** | One key gets far more traffic than the rest (a celebrity, a flash-sale SKU) | Avoid keys with skew; add a random suffix ("write sharding") for very hot keys; cache hot reads |
| **Cross-shard queries** | A query that needs data from every shard is slow and complex | Design so the common queries hit one shard; send global queries to a search index or analytics store |
| **Rebalancing** | Adding shards moves data | **Consistent hashing** maps keys onto a ring, so adding a shard moves only the keys in one range, not almost all of them as `hash mod N` would |
| **Transactions and joins** | No easy multi-shard transactions | Keep transactional data on one shard; use events for cross-shard workflows |

**Before sharding, exhaust the ladder:** query tuning, indexes, caching, replicas and a bigger instance. In this package, **DynamoDB shards automatically** by partition key, which is why key design matters so much there. The one planned relational partitioning is PicShare's `follows` table, partitioned by `follower_id` once it approaches about 2 TB ([doc 14 §5.2](14-non-functional-requirements.md#52-picshare)).

---

## 5. CAP theorem and PACELC

**CAP** says that when a **network partition** splits a distributed system (some nodes cannot talk to others), the system must choose between:

- **Consistency (C):** every read sees the latest write, or gets an error.
- **Availability (A):** every request gets a non-error answer, which might be stale.

Partition tolerance (P) is not optional in real networks. The real choice is **C or A during a partition**.

```mermaid
flowchart TB
    Part["Network partition happens<br/>nodes cannot reach each other"] --> Choice{"What matters more<br/>for this data?"}
    Choice -->|"correctness"| Cp["Choose consistency<br/>reject or delay requests"]
    Choice -->|"staying up"| Ap["Choose availability<br/>serve possibly stale data"]
    Cp --> Bank["Bank balance, payments,<br/>ShopStack inventory and orders"]
    Ap --> Social["Like counts, feeds,<br/>presence and last-seen"]
    classDef client fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef edge fill:#C4B5FD,stroke:#6D28D9,stroke-width:2px,color:#2E1065
    classDef network fill:#93C5FD,stroke:#1D4ED8,stroke-width:2px,color:#172554
    classDef compute fill:#FDBA74,stroke:#C2410C,stroke-width:2px,color:#431407
    classDef data fill:#86EFAC,stroke:#15803D,stroke-width:2px,color:#052E16
    classDef cache fill:#FCA5A5,stroke:#B91C1C,stroke-width:2px,color:#450A0A
    classDef storage fill:#5EEAD4,stroke:#0F766E,stroke-width:2px,color:#042F2E
    classDef messaging fill:#F9A8D4,stroke:#BE185D,stroke-width:2px,color:#500724
    classDef security fill:#CBD5E1,stroke:#334155,stroke-width:2px,color:#0F172A
    classDef observe fill:#67E8F9,stroke:#0E7490,stroke-width:2px,color:#083344
    classDef external fill:#E5E7EB,stroke:#6B7280,stroke-width:2px,stroke-dasharray:5 5,color:#111827
    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    class Part bad
    class Choice compute
    class Cp,Bank data
    class Ap,Social messaging
```

| Example | Choice | Why |
|---|---|---|
| A bank balance | **Consistency** | Showing a wrong balance, or allowing a double spend, is worse than a short "try again" |
| ShopStack inventory and payments | **Consistency** | Overselling or double-charging is unacceptable (NFR-REL-02/03) |
| A social feed or like count | **Availability** | A feed a few seconds old is fine; an error page is not |
| ChatPulse presence ("online") | **Availability** | Slightly stale presence is harmless |
| ChatPulse message store | **Consistency per conversation** | Acknowledged messages must never be lost or reordered |

**PACELC** extends CAP: if there is a **P**artition, choose **A** or **C**; **E**lse (normal operation), choose between **L**atency and **C**onsistency. Even with no failure, synchronous replication and strongly consistent reads cost latency. DynamoDB makes this explicit: **eventually consistent reads** are cheaper and faster, while **strongly consistent reads** return the latest write. LinkLite redirects use eventual consistency. ChatPulse `sync` reads after a write use strong consistency.

---

## 6. Caching strategies

| Strategy | How it works | Best for | Watch out for |
|---|---|---|---|
| **Cache-aside** (lazy loading) | App reads the cache; on a miss it reads the DB and fills the cache | Read-heavy data. **Default in this package** ([ADR-011](16-architecture-decision-records.md#adr-011)) | First read is slow; stale until TTL or invalidation |
| **Write-through** | App writes to the cache **and** the DB in the same write path | Data that is read right after being written | Caches data that may never be read; slower writes |
| **Write-behind** (write-back) | App writes to the cache; the cache flushes to the DB asynchronously | Very write-heavy counters | Data loss if the cache fails before flushing |
| **Read-through** | The cache library itself loads from the DB on a miss | Simplifying app code | Needs a cache layer that supports loaders |

```mermaid
flowchart LR
    subgraph Through["Write-through"]
        W1["App write"] --> C1["Cache"]
        W1 --> D1["Database"]
    end
    subgraph Behind["Write-behind"]
        W2["App write"] --> C2["Cache"]
        C2 -.->|"async flush later"| D2["Database"]
    end
    subgraph Aside["Cache-aside on update"]
        W3["App write"] --> D3["Database first"]
        W3 -->|"then DEL key"| C3["Cache"]
    end
    classDef client fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef edge fill:#C4B5FD,stroke:#6D28D9,stroke-width:2px,color:#2E1065
    classDef network fill:#93C5FD,stroke:#1D4ED8,stroke-width:2px,color:#172554
    classDef compute fill:#FDBA74,stroke:#C2410C,stroke-width:2px,color:#431407
    classDef data fill:#86EFAC,stroke:#15803D,stroke-width:2px,color:#052E16
    classDef cache fill:#FCA5A5,stroke:#B91C1C,stroke-width:2px,color:#450A0A
    classDef storage fill:#5EEAD4,stroke:#0F766E,stroke-width:2px,color:#042F2E
    classDef messaging fill:#F9A8D4,stroke:#BE185D,stroke-width:2px,color:#500724
    classDef security fill:#CBD5E1,stroke:#334155,stroke-width:2px,color:#0F172A
    classDef observe fill:#67E8F9,stroke:#0E7490,stroke-width:2px,color:#083344
    classDef external fill:#E5E7EB,stroke:#6B7280,stroke-width:2px,stroke-dasharray:5 5,color:#111827
    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    class W1,W2,W3 compute
    class C1,C2,C3 cache
    class D1,D2,D3 data
    style Through fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Behind fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
    style Aside fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
```

### 6.1 TTL and invalidation

- **TTL (time to live)** puts an upper bound on staleness. Our defaults: LinkLite mappings 24 h, PicShare feed pages 60 s, ShopStack product pages 5 min, and stock counts 10 s (checkout always re-checks stock in the database).
- **Invalidation** on change: write to the database first, **then delete** the cache key. If we deleted first, a concurrent reader could re-fill the cache with the old value between the two steps.
- **Disabled or deleted** links, posts and products are invalidated immediately, because serving stale data there is a correctness or abuse problem, not only a freshness one.

### 6.2 Cache stampede protection

A **stampede** (thundering herd) happens when a very hot key expires and thousands of requests miss at the same moment, all regenerating it against the database together.

| Technique | How it helps |
|---|---|
| **Request coalescing** (single-flight) | Only the first miss takes a short Redis lock (`SET key:lock NX PX 2000`) and rebuilds the value. Others wait briefly or get the stale value |
| **TTL jitter** | Add ±10 % randomness to TTLs so keys written together do not expire together |
| **Early (probabilistic) refresh** | Refresh a hot key **before** it expires when its remaining TTL is low, so it never actually goes cold |
| **Serve stale on error** | If the database is struggling, return the last cached value with a short extra TTL rather than an error |

---

## 7. Resilience patterns

### 7.1 Timeouts

Every network call has an explicit timeout that is shorter than its caller's own deadline. Examples: the LinkLite SQS click send gets 50 ms, ShopStack recommendations 120 ms, the payment provider 3 s. A call with no timeout can hang threads until the whole service stalls.

### 7.2 Retries with exponential backoff and jitter

Retry only **transient** failures (timeouts, throttling, 5xx), only for **idempotent** operations, and only a few times. Each retry waits roughly twice as long as the last (`base × 2^attempt`, capped), with **random jitter** so clients that failed together do not retry together.

| Attempt | Base delay (100 ms × 2ⁿ) | With full jitter |
|---|---|---|
| 1 | 100 ms | random 0–100 ms |
| 2 | 200 ms | random 0–200 ms |
| 3 | 400 ms | random 0–400 ms |
| give up | — | return error or send to DLQ |

### 7.3 Circuit breaker

When service A keeps calling a failing service B, each call wastes time and adds load to B while it is trying to recover. A **circuit breaker** stops calling B for a while, then lets a few trial calls through to check whether it has recovered.

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Closed : call succeeds
    Closed --> Open : failure rate above 50 percent in 20 calls
    Open --> Open : calls fail fast with fallback
    Open --> HalfOpen : cool-down of 30 s expires
    HalfOpen --> Closed : 3 trial calls succeed
    HalfOpen --> Open : any trial call fails
    state "Half-open" as HalfOpen
    classDef okState fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef badState fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    classDef warnState fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    class Closed okState
    class Open badState
    class HalfOpen warnState
```

| State | Behaviour |
|---|---|
| **Closed** | Normal: calls pass through; failures are counted |
| **Open** | Calls fail immediately (or use a fallback) without touching B |
| **Half-open** | A small number of trial calls test whether B has recovered |

### 7.4 Bulkheads

Like the watertight compartments in a ship's hull, **bulkheads** isolate resources so one failing dependency cannot drain everything. Examples: separate connection pools per downstream service, separate SQS queues per consumer, Lambda **reserved concurrency** per function, and separate ECS services for checkout and browsing.

### 7.5 Graceful degradation

Decide in advance what to switch off when things go wrong:

- ShopStack recommendations down → show "popular in this category".
- PicShare ranking slow → show the feed in plain reverse-chronological order.
- LinkLite Redis down → read DynamoDB directly (slower, still correct).
- ChatPulse push provider down → messages wait in `pending_deliveries` and arrive on the next sync.

### 7.6 Dead-letter queues and load shedding

- **DLQs:** after `maxReceiveCount = 5` failed attempts a message moves to `<queue>-dlq`. That stops a "poison" message from blocking the queue forever. An alarm fires when any DLQ is not empty, and messages are replayed after the fix.
- **Load shedding:** when saturated, reject low-priority work early (`429` / `503` with `Retry-After`) to protect critical paths. During a sale, ShopStack sheds recommendation and review traffic before it touches checkout.

---

## 8. Rate limiting

Rate limiting caps how often a client can call us (e.g. **100 requests per minute per user**). It protects backends, keeps usage fair and slows abuse such as credential stuffing or link spam.

| Algorithm | How it works | Bursts | Memory | Notes |
|---|---|---|---|---|
| **Token bucket** | A bucket refills at a steady rate. Each request spends a token. An empty bucket means reject | Allows bursts up to bucket size | O(1) per client | **Default here**; also what API Gateway throttling uses |
| **Leaky bucket** | Requests join a queue that drains at a fixed rate | Smooths bursts into a steady flow | Queue per client | Good for protecting a fragile downstream |
| **Fixed window counter** | Count requests per clock window (e.g. per minute) | Allows double bursts at window edges | O(1) | Simplest; edge spikes |
| **Sliding window log** | Keep the timestamp of every request in the window | Exact | O(requests) | Accurate but memory-hungry |
| **Sliding window counter** | Weighted blend of the current and previous window counts | Close to exact | O(1) | Good balance of accuracy and cost |

```mermaid
flowchart LR
    Client["Client request"] --> Waf["AWS WAF<br/>rate-based rule per IP"]
    Waf -->|"under limit"| Gw["API Gateway<br/>stage and usage-plan throttling"]
    Waf -.->|"over limit"| Block1["403 blocked at edge"]
    Gw -->|"under limit"| App["Service<br/>per-user token bucket in Redis"]
    Gw -.->|"over limit"| Block2["429 Too Many Requests"]
    App -->|"tokens left"| Work["Handle request"]
    App -.->|"bucket empty"| Block3["429 with Retry-After"]
    classDef client fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef edge fill:#C4B5FD,stroke:#6D28D9,stroke-width:2px,color:#2E1065
    classDef network fill:#93C5FD,stroke:#1D4ED8,stroke-width:2px,color:#172554
    classDef compute fill:#FDBA74,stroke:#C2410C,stroke-width:2px,color:#431407
    classDef data fill:#86EFAC,stroke:#15803D,stroke-width:2px,color:#052E16
    classDef cache fill:#FCA5A5,stroke:#B91C1C,stroke-width:2px,color:#450A0A
    classDef storage fill:#5EEAD4,stroke:#0F766E,stroke-width:2px,color:#042F2E
    classDef messaging fill:#F9A8D4,stroke:#BE185D,stroke-width:2px,color:#500724
    classDef security fill:#CBD5E1,stroke:#334155,stroke-width:2px,color:#0F172A
    classDef observe fill:#67E8F9,stroke:#0E7490,stroke-width:2px,color:#083344
    classDef external fill:#E5E7EB,stroke:#6B7280,stroke-width:2px,stroke-dasharray:5 5,color:#111827
    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    class Client client
    class Waf,Gw edge
    class App cache
    class Work good
    class Block1,Block2,Block3 bad
```

**Where to enforce:**

| Layer | Tool | Granularity | Purpose |
|---|---|---|---|
| Edge | **AWS WAF rate-based rules** | Per IP (or header) over a 5-minute window | Stop floods and scrapers before they cost us anything |
| API | **API Gateway throttling** (stage, method, usage plans) | Per API / per API key | Protect the backend from overload. Treat it as a safety net, **not** as a precise hard quota |
| Application | **Token bucket in Redis** (atomic Lua script) | Per user, per action | Business limits, e.g. "50 links per hour per free account" |

Responses over the limit use **`429 Too Many Requests`** with a `Retry-After` header, so well-behaved clients back off.

---

## 9. Patterns applied to each product

| Pattern | LinkLite | PicShare | ChatPulse | ShopStack |
|---|---|---|---|---|
| Stateless tier | Lambdas | ECS services | Lambdas; state in `connections` + Redis | ECS services |
| Scaling ladder rung reached | DynamoDB + Redis (auto-partitioned) | Read replicas; `follows` partitioning planned | DynamoDB partition by `conversation_id` | Caching + read replicas; schema per service |
| Shard / partition key | `short_code` | `user_id` (`feed_items`), `post_id` | `conversation_id`, `recipient_id` | `cart_owner_id` (carts) |
| CAP leaning | AP (eventual reads) | AP for feeds/likes | C per conversation, AP for presence | CP for orders, payments, inventory |
| Cache strategy | Cache-aside, 24 h TTL + jitter | Cache-aside feed pages, 60 s | Presence keys with short TTL | Cache-aside product pages 5 min, stock 10 s |
| Stampede protection | Single-flight on viral links | Celebrity digest pre-merged | — | Single-flight on sale product pages |
| Timeouts / retries | SQS send 50 ms, no retry | Resizer retries via S3 event + DLQ | `@connections` post retries ×2, then offline path | Payment 3 s, retry with same idempotency key |
| Circuit breaker | URL reputation service | Ranking service | Push provider | Payment provider, recommendations |
| Graceful degradation | Redis down → DynamoDB | Ranking off → chronological | Push down → sync on reconnect | Recommendations down → popular items |
| DLQs | `linklite-click-events-dlq` | `picshare-feed-fanout-dlq`, `picshare-notifications-dlq` | `chatpulse-offline-push-dlq` | Every `shopstack-*-queue-dlq` |
| Rate limits | WAF per IP + 50 links/h per free user | 30 uploads/h per user | 20 messages/s per connection | 10 order attempts/min per customer |

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md): names, keys and decisions referenced here
- [14-non-functional-requirements.md](14-non-functional-requirements.md): targets these patterns help meet
- [16-architecture-decision-records.md](16-architecture-decision-records.md): ADR-002, 003, 009, 011, 013, 014 and 015 in detail
- [10-event-driven-and-messaging.md](10-event-driven-and-messaging.md): queues, DLQs and idempotency in depth
- [04-data-architecture-and-erd.md](04-data-architecture-and-erd.md): keys and partitioning per table
- [diagrams/ARCHITECTURE.md](diagrams/ARCHITECTURE.md): ASCII views of each system
