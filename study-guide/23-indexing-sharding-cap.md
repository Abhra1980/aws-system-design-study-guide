# Chapter 23 · Indexing, Sharding and the CAP Theorem

**Part 4 — Advanced Concepts** · ⏱️ ~11 min read

> [!NOTE]
> **In one line:** Indexes help a database find rows without reading everything, sharding splits data across many databases when one is no longer enough, and the CAP theorem explains what a distributed database must give up when its parts cannot talk to each other.

## The big idea

As data grows, three questions appear in this order:

1. **"Why is this query slow?"** → usually a missing **index**.
2. **"One database can't keep up, even with indexes, caching and replicas."** → time to **shard**.
3. **"Our data now lives in many places — what happens when the network between them breaks?"** → the **CAP theorem**.

## Real-life analogy

> [!TIP]
> - An **index** is the index at the back of a textbook. To find "Kubernetes", you don't read all 600 pages — you look it up and jump to page 212. But every time the author adds a page, the index must be updated too.
> - **Sharding** is a library that outgrows one building and opens branches: books by authors A–F in branch 1, G–M in branch 2, and so on. Each branch is smaller and faster, but a question like "list every book published in 2024" now means visiting every branch.
> - **CAP** is two branch librarians whose phone line goes dead. A customer asks one of them "is this book available?" The librarian can either refuse to answer until the line is fixed (**consistency**), or answer from their own possibly out-of-date list (**availability**).

## How it works

### 1. Indexes — finding rows fast

```mermaid
flowchart LR
    Query["SELECT * FROM users<br/>WHERE email = 'asha@mail.example'"]
    subgraph NoIdx["❌ Without an index"]
        Scan["Full table scan<br/>read all 10,000,000 rows"]
    end
    subgraph WithIdx["✅ With an index on email"]
        Tree["B-tree index<br/>~24 steps to the right leaf"]
        Row["Jump straight to the row"]
        Tree --> Row
    end
    Query --> Scan
    Query --> Tree
    class Query client
    class Scan bad
    class Tree,Row good
    style NoIdx fill:#FFF1F2,stroke:#BE123C,stroke-width:2px
    style WithIdx fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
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

- A **primary index** is built on the primary key (e.g. `user_id`) — every table has one.
- A **secondary index** is an extra index on another column you search by (e.g. `email`). In DynamoDB the equivalent is a **GSI** (Global Secondary Index), such as LinkLite's `owner_id-created_at-index`.
- A **composite index** covers several columns in order, e.g. `(customer_id, created_at)` for "my orders, newest first".

**Indexes are not free.** Each one takes storage, and every `INSERT`, `UPDATE` or `DELETE` must also update every affected index — so writes get slower. Create indexes for the queries you **actually run**, not "just in case".

### 2. Scaling a database — climb the ladder before you shard

```mermaid
flowchart LR
    S1["1. Fix slow queries<br/>(EXPLAIN plans)"]
    S2["2. Add the right<br/>indexes"]
    S3["3. Cache hot reads<br/>(ElastiCache)"]
    S4["4. Read replicas<br/>for read traffic"]
    S5["5. Bigger instance<br/>(scale up)"]
    S6["6. Shard<br/>(scale out writes)"]
    S1 --> S2 --> S3 --> S4 --> S5 --> S6
    class S1,S2 good
    class S3 cache
    class S4,S5 data
    class S6 bad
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

Each rung is cheaper and simpler than the next. Sharding is the **last** rung because it permanently adds complexity.

### 3. Sharding — splitting data across databases

**Sharding** (horizontal partitioning) puts different *rows* in different databases. Each database — a **shard** — holds a slice of the data, chosen by a **shard key**.

```mermaid
flowchart TB
    App["order-service"]
    Router["Shard router<br/>shard = hash(user_id) mod 4"]
    Sh0[("Shard 0<br/>~25 M users")]
    Sh1[("Shard 1<br/>~25 M users")]
    Sh2[("Shard 2<br/>~25 M users")]
    Sh3[("Shard 3<br/>~25 M users")]
    Hot["⚠️ Bad key example:<br/>shard by country → one huge<br/>'IN' shard = hot partition"]
    App --> Router
    Router --> Sh0
    Router --> Sh1
    Router --> Sh2
    Router --> Sh3
    Router -.-> Hot
    class App compute
    class Router network
    class Sh0,Sh1,Sh2,Sh3 data
    class Hot bad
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

| Sharding style | How rows are placed | Good | Watch out |
|---|---|---|---|
| **Hash** | `hash(key) mod N` | Spreads load evenly | Range queries hit every shard; changing N moves lots of data |
| **Range** | Key ranges (A–F, G–M…) | Range queries stay on one shard | New or popular ranges become hot |
| **Directory / lookup** | A table maps key → shard | Flexible, easy to move tenants | The directory itself must be fast and highly available |

The hard parts of sharding:
- **Choosing the shard key.** It should spread load evenly and keep related data together (all of one user's orders on one shard).
- **Hot partitions.** A celebrity user or a viral product can overload one shard. Fixes: better keys, splitting hot keys, caching.
- **Cross-shard queries.** "Top 10 products across all users" now needs a query on every shard plus a merge — or a separate analytics store.
- **Rebalancing.** Adding a shard means moving data. **Consistent hashing** places keys on a ring so adding a node moves only about `1/N` of the keys instead of most of them.
- **Transactions across shards** are slow and complex; design so most transactions stay inside one shard.

**On AWS, DynamoDB shards for you.** The **partition key** decides which internal partition stores an item, and DynamoDB splits partitions automatically as data and traffic grow. Your only job — an important one — is to choose a partition key with many distinct, evenly used values (`short_code`, `user_id`, `conversation_id`), not something like `status` or `country`.

### 4. The CAP theorem — choosing under a network split

In a distributed database, three properties are desirable:
- **C — Consistency:** every read sees the most recent write.
- **A — Availability:** every request gets a (non-error) response.
- **P — Partition tolerance:** the system keeps working even if the network between its nodes breaks.

Networks *do* fail, so P is not optional. CAP says: **during a partition**, you must choose between C and A.

```mermaid
flowchart TB
    Split["🔌 Network partition:<br/>Node A cannot reach Node B"]
    Write["A user updates their balance on Node A"]
    Read["Another request reads from Node B"]
    Choice{"What should Node B do?"}
    Cp["Choose C (CP)<br/>Refuse or wait:<br/>'try again later'<br/>e.g. bank balance, inventory"]
    Ap["Choose A (AP)<br/>Answer with possibly<br/>stale data<br/>e.g. likes count, feed"]
    Split --> Write --> Read --> Choice
    Choice -->|"correctness first"| Cp
    Choice -->|"always respond"| Ap
    class Split bad
    class Write,Read client
    class Choice network
    class Cp data
    class Ap cache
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

- A **bank** prefers **consistency**: showing a wrong balance is worse than saying "please try again".
- A **social feed** prefers **availability**: a like count that is a few seconds old is fine; an error page is not.
- Many real systems choose **per feature**. ShopStack's inventory is CP-style (RDS with an atomic update); its product listing and search are AP-style (cached, eventually consistent).

A useful extension, **PACELC**, adds: *Else* (when there is no partition), you still trade **Latency** against **Consistency** — strongly consistent reads usually cost more time.

## On AWS

| Concept | AWS feature |
|---|---|
| Secondary indexes | RDS/PostgreSQL `CREATE INDEX`; DynamoDB **GSI** and **LSI** |
| Query analysis | `EXPLAIN ANALYZE` in PostgreSQL; RDS **Performance Insights** |
| Automatic partitioning | DynamoDB partition keys |
| Read scaling | RDS **read replicas** (asynchronous — expect replica lag) |
| Consistency choice per read | DynamoDB `ConsistentRead=true` (strong) or default (eventual) |
| Multi-region | DynamoDB **global tables** (eventually consistent across regions, last writer wins) |

## Worked example

PicShare's `users` table has **10 million** rows. A login looks up a user by `username`.

- **No index:** PostgreSQL scans up to 10 M rows. At ~1 M rows per 100 ms that is roughly a second per login — and it burns CPU for everyone else.
- **B-tree index on `username`:** about log₂(10,000,000) ≈ **24** comparisons → well under a millisecond.
- **Cost:** the index adds some storage and makes each sign-up insert slightly slower. A great trade for a read-heavy lookup.

Now imagine 100 M users and heavy writes. With **4 hash shards**, each holds ~25 M users. If we later move to **5 shards** with simple `mod N`, about **80 %** of users change shard (a huge migration). With **consistent hashing**, only about **20 %** move.

## Common mistakes

> [!WARNING]
> - **Indexing every column.** Writes crawl and storage balloons; most indexes are never used.
> - **Sharding too early** instead of fixing queries, adding indexes, caching and using read replicas.
> - **A low-cardinality shard/partition key** (`status`, `country`, `date`) → hot partitions.
> - **Assuming replicas are instantly up to date.** Read-your-own-write after an update should go to the primary.
> - **Saying "we pick CA"** in an interview. In a distributed system partitions happen; the real choice is C or A *during* a partition.

## 🎯 Interview tip

When someone says "the database is slow", walk the ladder out loud: *queries → indexes → cache → read replicas → bigger instance → sharding*. Then, if you do shard, state your **shard key and why** ("`user_id`, because almost every query is per user and it spreads evenly"), and name one downside (cross-shard queries). For CAP, give a **per-feature** answer: "inventory consistent, feed available".

## Key takeaways

> [!IMPORTANT]
> - **Indexes** turn full scans into quick lookups but slow down writes — create them from real query patterns.
> - Climb the **scaling ladder** before sharding; sharding is powerful but permanent complexity.
> - A good **shard / partition key** has many evenly used values and keeps related data together.
> - **CAP:** during a network partition, choose **consistency** or **availability** — often per feature.
> - DynamoDB partitions automatically by partition key; global tables are eventually consistent.

## Quick check

1. Why can too many indexes hurt performance?
2. Is `country` a good partition key for 100 M users? Why?
3. A shopping site shows "Only 1 left!" Which CAP choice fits the stock check at checkout, and which fits the product listing page?

<details><summary>Answer</summary>

1. Every write must update every index, so inserts/updates slow down, and each index uses storage and memory.
2. No — a few countries hold most users, creating **hot partitions**; there are also too few distinct values. A high-cardinality key like `user_id` spreads load evenly.
3. Checkout stock check → **consistency** (never oversell). Listing page → **availability** (a slightly stale "1 left" badge is acceptable).

</details>

---
[← Previous: Stateless Servers and Microservices](22-stateless-and-microservices.md) · [Contents](README.md) · [Next: Caching Strategies in Depth →](24-caching-strategies.md)
