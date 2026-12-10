# Chapter 24 · Caching Strategies in Depth

**Part 4 — Advanced Concepts** · ⏱️ ~10 min read

> [!NOTE]
> **In one line:** A cache keeps copies of popular answers close at hand; the strategy you pick decides *when* copies are written, *how long* they live, and *how* you stop them from going stale or causing a stampede.

## The big idea

[Chapter 11](11-caching-elasticache.md) introduced caching with ElastiCache and the cache-aside pattern. This chapter goes deeper into the questions that decide whether a cache *helps* or quietly *hurts*:

1. **Where** should data be cached?
2. **When** is the cache filled — on reads or on writes?
3. **How long** does an entry stay valid, and how do we remove it when the source changes?
4. **What happens** when a hugely popular entry expires and thousands of requests miss at once?

## Real-life analogy

> [!TIP]
> Think of a **busy café**. The barista keeps the five most-ordered pastries on the counter (**cache**) instead of walking to the back store (**database**) for every order.
> - Restock the counter only when someone asks for something missing → **cache-aside**.
> - Whenever a new tray is baked, put some on the counter *and* in the store at the same time → **write-through**.
> - Put fresh trays on the counter now and carry the paperwork to the store later → **write-behind**.
> - Throw out pastries after 4 hours even if unsold → **TTL** (time to live).
> - If the croissants run out at 8 am and fifty customers all send runners to the store at once, that's a **cache stampede** — better that *one* runner goes and everyone else waits a moment (**request coalescing**).

## How it works

### Where caches live

```mermaid
flowchart LR
    Browser["Browser / app cache<br/>(HTTP cache headers)"]
    Cdn["CloudFront edge<br/>static files, images,<br/>cacheable API answers"]
    Gw["API Gateway<br/>response cache"]
    AppMem["In-process memory<br/>(tiny, per server)"]
    Redis["ElastiCache Redis<br/>shared across servers"]
    Db[("Database<br/>own buffer cache")]
    Browser --> Cdn --> Gw --> AppMem --> Redis --> Db
    class Browser client
    class Cdn,Gw edge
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

The closer to the user, the faster the answer — and the harder it is to invalidate. A browser cache cannot be "deleted" by you; a Redis key can.

### The read and write strategies

**Cache-aside (lazy loading)** — the application manages the cache itself. This is the default in all four reference products (ADR-011).

```mermaid
sequenceDiagram
    autonumber
    box rgb(255,237,213) Application
        participant A as catalog-service
    end
    box rgb(254,226,226) Cache
        participant R as Redis
    end
    box rgb(220,252,231) Database
        participant D as RDS
    end
    A->>R: GET product 42
    alt Cache hit
        R-->>A: Product data (about 1 ms)
    else Cache miss
        R-->>A: nothing
        A->>D: SELECT product 42
        D-->>A: Product data (about 10 ms)
        A->>R: SET product 42 with TTL 300 s plus jitter
    end
    rect rgb(254,243,199)
        Note over A,D: On update - write to RDS first, then DELETE the cache key
    end
```

| Strategy | Write path | Read path | Strength | Weakness |
|---|---|---|---|---|
| **Cache-aside** | Write DB, then delete cache key | Check cache → on miss read DB and fill | Simple; cache holds only what is used; survives cache loss | First read after a miss is slow; small stale window |
| **Read-through** | (same as above) | The cache library loads from DB on a miss | Cleaner app code | Needs cache-side loader support |
| **Write-through** | Write cache **and** DB together, as one operation | Always from cache | Cache is always fresh | Every write is slower; caches data that may never be read |
| **Write-behind** (write-back) | Write cache now; DB updated **asynchronously** later | From cache | Very fast writes; batches DB work | Risk of losing writes if the cache fails before flushing |
| **Write-around** | Write DB only | Cache-aside on reads | Avoids filling cache with write-once data | Recently written data misses at first |

```mermaid
flowchart TB
    subgraph Through["Write-through"]
        W1["App writes"]
        C1["Cache updated"]
        D1[("DB updated<br/>(same request)")]
        W1 --> C1 --> D1
        Ok1["✅ Always fresh<br/>⚠️ slower writes"]
    end
    subgraph Behind["Write-behind"]
        W2["App writes"]
        C2["Cache updated<br/>reply immediately"]
        Q2["Async flush<br/>(batched)"]
        D2[("DB updated later")]
        W2 --> C2 --> Q2 --> D2
        Ok2["✅ Fastest writes<br/>⚠️ data loss risk"]
    end
    class W1,W2 client
    class C1,C2 cache
    class D1,D2 data
    class Q2 messaging
    class Ok1 good
    class Ok2 bad
    style Through fill:#F0FDF4,stroke:#15803D,stroke-width:2px
    style Behind fill:#FFF1F2,stroke:#BE123C,stroke-width:2px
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

Use write-behind only for data you can afford to lose or rebuild (view counters, analytics) — never for orders or payments.

### Keeping the cache honest: invalidation

There is a famous joke that the two hardest problems in computing are naming things and **cache invalidation**. Tools for the job:

- **TTL** — every entry expires on its own. Short TTLs mean fresher data but more misses.
- **Delete on write** — after updating the database, delete the key; the next read reloads it. (Delete rather than overwrite, to avoid racing updates writing old values.)
- **Event-driven eviction** — a change event (e.g. ShopStack's `catalog.product_updated` on EventBridge) tells every cache to drop the key.
- **Versioned keys** — include a version in the key (`product:42:v7`); bumping the version makes old entries simply unused.
- **Negative caching** — briefly cache "not found" (LinkLite caches unknown short codes for 60 s) so bots cannot hammer the database with junk keys.

When the cache is full, an **eviction policy** decides what to drop. Redis typically uses **LRU** (least recently used) or **LFU** (least frequently used) via its `maxmemory-policy` setting.

### The cache stampede (thundering herd)

```mermaid
flowchart TB
    Expire["⏰ Hot key 'product 42' expires<br/>at 12:00:00.000"]
    Herd["2,000 requests arrive<br/>in the same second"]
    subgraph Bad["❌ No protection"]
        AllMiss["All 2,000 miss the cache"]
        DbStorm[("2,000 identical DB queries<br/>DB overloaded")]
        AllMiss --> DbStorm
    end
    subgraph Good["✅ With protection"]
        Lock["Request coalescing:<br/>first request takes a short lock<br/>and reloads the key"]
        Wait["Other 1,999 wait briefly<br/>or get the stale copy"]
        OneQuery[("1 DB query")]
        Lock --> OneQuery
        Wait -.-> Lock
    end
    Expire --> Herd
    Herd --> AllMiss
    Herd --> Lock
    Herd --> Wait
    class Expire,Herd client
    class AllMiss,DbStorm bad
    class Lock,Wait cache
    class OneQuery good
    style Bad fill:#FFF1F2,stroke:#BE123C,stroke-width:2px
    style Good fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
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

Ways to prevent stampedes:
1. **Request coalescing** (also called "single flight") — only one request reloads a key; the others wait for its result. In Redis this can be a short lock: `SET lock:product:42 <id> NX PX 3000`.
2. **TTL jitter** — add a random amount to each TTL (e.g. 300 s ± 30 s) so thousands of keys written at the same moment do not all expire at the same moment.
3. **Early / background refresh** — refresh a hot key shortly *before* it expires, so it never actually goes missing.
4. **Serve stale while revalidating** — return the slightly old value while one worker fetches the new one.

## On AWS

| Need | AWS option |
|---|---|
| Shared application cache | **ElastiCache for Redis** (rich data types, replication, Multi-AZ) or **Memcached** (simple, multi-threaded) |
| DynamoDB-specific cache | **DAX** (DynamoDB Accelerator) — read-through/write-through cache with microsecond reads |
| Edge cache | **CloudFront** cache policies, TTLs, invalidations |
| API response cache | **API Gateway** stage caching (REST APIs) |
| Watch it | CloudWatch `CacheHits`, `CacheMisses`, `Evictions`, `CurrConnections`, memory usage |

## Worked example

ShopStack's product page peaks at **12,000 requests/s** during a sale.

- With a **95 % hit ratio**, the database sees only 5 % → **600 queries/s** instead of 12,000 — a 20× reduction.
- Hot product data is about **500 MB** (100,000 products × 5 KB) — tiny for a Redis node.
- TTL = **300 s + random(0–30 s)**. On a price change, the catalog writes RDS, then deletes the key and emits `catalog.product_updated`.
- A celebrity-endorsed product gets 2,000 requests in the second its key expires. With **request coalescing**, the database receives **1** query, not 2,000.
- **Checkout never trusts the cache for price or stock** — it re-reads RDS, because a stale price there would cost real money.

## Common mistakes

> [!WARNING]
> - **No TTL at all** — stale data lives forever and memory fills up.
> - **Same TTL for everything written at once** — a synchronised mass expiry (use jitter).
> - **Updating the cache before the database** — if the DB write fails, the cache now lies.
> - **Caching money-critical data** (final price, stock at checkout, balances) without a database check.
> - **Treating the cache as the source of truth** — caches are allowed to lose data; the system must still be correct without them.
> - **Ignoring the hit ratio** — a cache with a 20 % hit ratio is mostly an extra network hop.

## 🎯 Interview tip

Whenever you add a cache to a diagram, immediately answer three questions out loud: **"What's the TTL? How is it invalidated on writes? What happens on a stampede or if the cache dies?"** For example: *"Cache-aside on Redis, 5-minute TTL with jitter, delete-on-write plus an update event, request coalescing for hot keys, and if Redis fails we fall back to the database."*

## Key takeaways

> [!IMPORTANT]
> - Caches exist at many layers: browser, CDN, API Gateway, app memory, Redis, database.
> - **Cache-aside** is the safe default; **write-through** keeps caches fresh; **write-behind** is fast but risky.
> - Invalidate with **TTL + delete-on-write**, events or versioned keys; use **negative caching** for junk keys.
> - Prevent **stampedes** with request coalescing, **TTL jitter**, early refresh and serve-stale.
> - The cache is an optimisation — the system must stay correct when it is empty or down.

## Quick check

1. Why add random jitter to TTLs?
2. Which write strategy risks losing data if the cache node crashes, and why?
3. A product's price changes. In a cache-aside design, what should the service do, and in which order?

<details><summary>Answer</summary>

1. So that keys written at the same time don't all expire at the same time, which would cause a burst of misses (a stampede) on the database.
2. **Write-behind** — writes are acknowledged once they reach the cache and flushed to the database later; if the cache dies first, those writes are lost.
3. Update the **database first**, then **delete** the cache key (and optionally publish an update event). The next read misses and reloads the new price.

</details>

---
[← Previous: Indexing, Sharding and the CAP Theorem](23-indexing-sharding-cap.md) · [Contents](README.md) · [Next: Resilience Patterns and Rate Limiting →](25-resilience-and-rate-limiting.md)
