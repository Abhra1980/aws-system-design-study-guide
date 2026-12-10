# Chapter 11 · Caching with ElastiCache

**Part 2 — The AWS Toolbox** · ⏱️ ~9 min read

> [!NOTE]
> **In one line:** A cache is a small, very fast, temporary store that keeps answers to popular questions close at hand, so the database is not asked the same thing thousands of times.

## The big idea

Picture ShopStack during a sale. Fifty thousand people open the page for the same popular phone within ten minutes. Without a cache, each visit runs the same database query and gets the same answer. The database burns CPU repeating itself, and everyone waits longer.

A **cache** stores the result the first time it is fetched and serves it from **memory** for the next visitors. Memory is much faster than reading from a database on disk — often well under a millisecond compared with several milliseconds or more. Caching:

- makes responses **faster** (performance),
- takes load **off the database** (scalability),
- and can **lower cost**, because a small cache can replace a much bigger database.

The catch: a cache holds a **copy**. When the original changes, the copy can be out of date. Managing that — **cache invalidation** — is one of the classic hard problems in computing.

**Amazon ElastiCache** is AWS's managed in-memory caching service. It supports **Valkey**, **Redis OSS** and **Memcached**, and handles setup, patching, failover and backups for you.

## Real-life analogy

> [!TIP]
> **Spices on the kitchen counter.** A cook keeps salt, turmeric and chilli powder on the counter instead of walking to the storeroom for every pinch. The counter is small (limited memory), so only the most-used items live there. Each jar has a **"use within 7 days" sticker** (the TTL). And when a fresh batch arrives in the storeroom, the old jar on the counter must be thrown out — otherwise the cook keeps using stale spice (**invalidation**).

## How it works

### The cache-aside pattern (also called lazy loading)

This is the most common way to use a cache. The application is in charge:

1. Look in the cache first.
2. **Cache hit** — the data is there: return it immediately.
3. **Cache miss** — not there: read from the database, **store it in the cache with a TTL**, then return it.

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant U as Shopper
    end
    box rgb(255,237,213) Compute
        participant A as catalog-service
    end
    box rgb(254,226,226) Cache
        participant R as ElastiCache
    end
    box rgb(220,252,231) Data
        participant D as RDS PostgreSQL
    end
    U->>A: GET /v1/products/P-1001
    A->>R: GET product:P-1001
    alt Cache hit
        rect rgb(220,252,231)
            R-->>A: Product JSON
            A-->>U: 200 OK in about 5 ms
        end
    else Cache miss
        rect rgb(254,243,199)
            R-->>A: nil
            A->>D: SELECT product P-1001
            D-->>A: Product row
            A->>R: SET product:P-1001 with TTL 300 s
            A-->>U: 200 OK in about 40 ms
        end
    end
```

### TTL — the expiry sticker

A **TTL (time to live)** tells the cache how long an entry stays valid. After that it disappears, and the next request reloads fresh data. Short TTLs keep data fresher but cause more misses; long TTLs give more hits but risk staleness. Choose per data type: a product description can live for minutes, a stock count only seconds, a currency exchange rate perhaps an hour.

### Invalidation — removing stale copies

When the price of product P-1001 changes in the database, the old cached copy is now wrong. Common approaches:

```mermaid
flowchart LR
    Admin["Seller updates price"] --> Svc["catalog-service"]
    Svc -->|"1. UPDATE products"| Db["RDS PostgreSQL"]
    Svc -->|"2. DEL product:P-1001"| Cache["ElastiCache"]
    Next["Next shopper"] --> Svc2["catalog-service"]
    Svc2 -->|"miss → reload fresh"| Cache
    Svc2 --> Db
    Ttl["Safety net: TTL<br/>stale entries expire anyway"] -.-> Cache
    class Admin,Next client
    class Svc,Svc2 compute
    class Db data
    class Cache cache
    class Ttl good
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
```

Update the database **first**, then **delete** the cache key (rather than overwriting it), and always keep a TTL as a safety net in case a delete is ever missed.

Other strategies you will meet — **write-through** (write to cache and database together) and **write-behind** (write to cache first, database later) — are compared in detail in [Chapter 24](24-caching-strategies.md), along with cache stampedes.

### Caches live at many layers

```mermaid
flowchart LR
    Browser["Browser cache<br/>images, CSS"] --> Edge["CloudFront edge<br/>static and some API responses"]
    Edge --> Gw["API Gateway cache<br/>REST API responses"]
    Gw --> AppMem["In-process memory<br/>tiny, per server"]
    AppMem --> Redis["ElastiCache<br/>shared by all servers"]
    Redis --> Db["Database<br/>source of truth"]
    class Browser client
    class Edge,Gw edge
    class AppMem compute
    class Redis cache
    class Db data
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
```

The closer to the user the cache sits, the faster the response — and the harder it is to invalidate.

## On AWS

| | **Redis OSS / Valkey** | **Memcached** |
|---|---|---|
| Data types | Strings, hashes, lists, sets, **sorted sets**, streams, geospatial | Simple strings only |
| Replication and failover | Yes — replicas and automatic Multi-AZ failover | No replication |
| Persistence / backups | Snapshots available | None (pure cache) |
| Extra features | Pub/sub, Lua scripts, atomic counters, TTL per key | Multi-threaded, very simple |
| Typical use | Caching, sessions, leaderboards, rate limiters, presence | Simple, large, disposable object caches |

Practical notes:

- **Deployment options:** node-based clusters (you choose node types such as `cache.r7g.large`) or **ElastiCache Serverless**, which scales automatically.
- **Eviction:** when memory is full, the cache removes entries — usually the **least recently used (LRU)**. Size the cache so your hot data fits.
- **Watch the hit ratio** in CloudWatch (`CacheHits` vs `CacheMisses`). Below ~80 % for a read-heavy workload, something is off: TTLs too short, keys too specific, or cache too small.
- ElastiCache runs **inside your VPC** in private subnets; only your application's security group should reach it.

## Worked example

**ShopStack product pages.** A best-selling phone page gets **10,000 views per minute** during a sale.

- **Without a cache:** 10,000 database queries per minute for the identical result.
- **With cache-aside, TTL 300 s:** one query every 5 minutes reloads the entry; everything else is a hit. That is a reduction from 50,000 queries to **1** per 5-minute window for this product.
- Across the whole catalogue, a **95 % hit ratio** means the database sees only 5 % of read traffic — a **20× reduction** — which is why the product page meets its **p95 ≤ 400 ms** target.
- To avoid thousands of keys expiring at the same instant, ShopStack adds **jitter**: TTL = 300 s ± a random 0–60 s.
- When a seller changes the price, catalog-service updates RDS and deletes `product:{product_id}`.

**LinkLite** caches `link:{short_code}` → `long_url`. About 20 % of links receive roughly 80 % of clicks, so even a modest cache absorbs most of the 12,000 redirects per second, and DynamoDB only sees the long tail.

## Common mistakes

> [!WARNING]
> - **No TTL at all.** One missed invalidation and stale data lives forever.
> - **Caching data that must be exact right now**, like the last unit of stock, without a plan for staleness.
> - **Every key expiring at once** (same TTL, filled at the same time) → a sudden flood of database queries. Add jitter.
> - **Treating the cache as the source of truth.** Caches can be emptied or fail; the database must always have the real data.
> - **Caching per-user data with a shared key** — and showing one customer's cart to another. Include the user ID in the key.
> - **Ignoring the cost of a cache failure.** If the cache dies, can the database survive the full load for a while?

## 🎯 Interview tip

Do not stop at "add Redis". Say: "**Cache-aside** with a **TTL of five minutes plus jitter**, **invalidate on write** by deleting the key, and monitor the **hit ratio**. If the cache fails, requests fall back to the database, which is sized to survive a short spike." Naming the invalidation plan is what separates good answers from average ones.

## Key takeaways

> [!IMPORTANT]
> - A cache is fast, temporary memory that reduces repeated database work.
> - **Cache-aside**: check cache → hit returns → miss loads from DB, stores with TTL.
> - **TTL** limits how long data can be stale; **invalidation** removes it when it changes.
> - ElastiCache offers Valkey, Redis OSS and Memcached; Redis-style engines add data structures and failover.
> - Monitor the hit ratio, add TTL jitter, and never treat the cache as the source of truth.

## Quick check

**1. What is the difference between a cache hit and a cache miss?**

<details><summary>Answer</summary>

A hit means the requested data was found in the cache and returned immediately. A miss means it was not there, so the application read it from the database (and then usually stored it in the cache for next time).

</details>

**2. A product's price changed but customers still see the old price for 20 minutes. Name two fixes.**

<details><summary>Answer</summary>

Delete (invalidate) the product's cache key whenever the price is updated, and use a shorter TTL for price data so any missed invalidation corrects itself quickly.

</details>

**3. Why would you choose Redis/Valkey over Memcached for a leaderboard?**

<details><summary>Answer</summary>

Redis-compatible engines support sorted sets, which keep scores in order and return top-N rankings efficiently. They also offer replication and failover. Memcached only stores simple key-value strings.

</details>

---
[← Previous: Databases — RDS and DynamoDB](10-databases-rds-dynamodb.md) · [Contents](README.md) · [Next: Messaging — SQS, SNS and EventBridge →](12-messaging-sqs-sns-eventbridge.md)
