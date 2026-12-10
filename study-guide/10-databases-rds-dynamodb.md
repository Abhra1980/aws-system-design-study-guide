# Chapter 10 · Databases: RDS and DynamoDB

**Part 2 — The AWS Toolbox** · ⏱️ ~10 min read

> [!NOTE]
> **In one line:** Use **Amazon RDS** when your data is relational and needs transactions; use **Amazon DynamoDB** when you need massive scale with simple, predictable key-based lookups — and in both cases, design around how the data will be read.

## The big idea

Choosing a database is one of the most important decisions in system design. It affects how far you can scale, how consistent your data is, how fast queries run and how reliable the whole system feels. Broadly there are two families:

- **Relational (SQL) databases** store data in **tables** with fixed columns and **relationships** between them (an order belongs to a customer). They support powerful queries (joins, filters, aggregates) and **transactions** — several changes that succeed or fail together. Examples: PostgreSQL, MySQL.
- **Non-relational (NoSQL) databases** trade some of that flexibility for **scale and speed**. A key-value store such as DynamoDB finds an item by its key in single-digit milliseconds whether you store a thousand items or a hundred billion.

Neither is "better". They answer different questions.

## Real-life analogy

> [!TIP]
> - **RDS is a well-kept accounts ledger.** Every column is defined, entries cross-reference each other, and the accountant can answer complex questions like "total sales by city last quarter". Very powerful, but one ledger can only get so big.
> - **DynamoDB is a wall of numbered lockers.** If you know the locker number, you get your item instantly, no matter how many thousands of lockers exist. But asking "which lockers contain a red umbrella?" means opening every locker. Know your locker numbers — your **access patterns** — in advance.

## How it works

### Amazon RDS — managed relational databases

**RDS (Relational Database Service)** runs MySQL, PostgreSQL, MariaDB, Oracle or SQL Server for you (plus Amazon Aurora, AWS's cloud-built MySQL/PostgreSQL-compatible engine). AWS handles the boring-but-critical work: provisioning, automated **backups** with point-in-time recovery, software **patching** within maintenance windows, storage scaling and monitoring.

Two RDS features are constantly confused. Learn the difference once and you will never mix them up.

**1) Multi-AZ = high availability.** RDS keeps a **standby** copy in a different Availability Zone and replicates every write to it **synchronously** (the write is confirmed only when both copies have it). If the primary fails, RDS **automatically fails over** to the standby, usually within one to two minutes, and the database's DNS endpoint now points to the new primary. Your application must **reconnect**, so expect a brief interruption. In the classic Multi-AZ setup, the standby **does not serve reads** — it is purely a spare.

```mermaid
flowchart LR
    App["Application"] -->|"reads and writes<br/>via one endpoint"| Primary["Primary DB<br/>ap-south-1a"]
    Primary ==>|"synchronous copy<br/>of every write"| Standby["Standby DB<br/>ap-south-1b<br/>no read traffic"]
    Primary -.->|"fails"| Boom["Hardware or AZ failure"]
    Boom -.->|"automatic failover<br/>about 1 to 2 min"| Standby
    Standby -.->|"promoted: endpoint<br/>now points here"| App
    class App compute
    class Primary data
    class Standby good
    class Boom bad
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

**2) Read replicas = read scalability.** Many apps read far more than they write — shoppers view products thousands of times for every price change. **Read replicas** are extra copies that serve **read-only** queries. Writes still go to the primary, which copies changes to replicas **asynchronously** (in the background). That means a replica can be slightly behind — this delay is called **replication lag**. A user who just updated their profile might briefly see the old version if their next read hits a lagging replica.

```mermaid
flowchart LR
    App["Application"] -->|"all writes"| Primary["Primary DB"]
    App -->|"reads"| R1["Read replica 1"]
    App -->|"reads"| R2["Read replica 2"]
    App -->|"reads"| R3["Read replica 3<br/>can be in another region"]
    Primary -.->|"asynchronous copy<br/>small lag possible"| R1
    Primary -.->|"asynchronous copy"| R2
    Primary -.->|"asynchronous copy"| R3
    class App compute
    class Primary data
    class R1,R2,R3 good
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

| | **Multi-AZ standby** | **Read replica** |
|---|---|---|
| Main purpose | **High availability** (survive failures) | **Read scalability** (more read capacity) |
| Replication | Synchronous | Asynchronous (replication lag) |
| Serves reads? | No (classic Multi-AZ instance) | Yes |
| Failover | Automatic | Manual promotion |
| Across regions? | No — another AZ in the same region | Yes, can be cross-region |

> [!TIP]
> **Understudy vs photocopies.** A Multi-AZ standby is an *understudy* waiting backstage — it does nothing until the lead actor falls ill, then takes over. Read replicas are *photocopies of the menu* handed to many diners so the single original is not passed around — useful, but a freshly changed dish might not be on every copy yet.

### Amazon DynamoDB — NoSQL at any scale

**DynamoDB** is a fully managed, serverless **key-value and document** database. There are no servers or instance sizes; you choose **on-demand** capacity (pay per request) or **provisioned** capacity (set reads/writes per second, optionally auto-scaled). It delivers consistently fast responses at huge scale, which makes it ideal for shopping carts, session data, user preferences, gaming leaderboards, event data and chat messages.

Every item has a **primary key**:

- **Partition key** (required) — DynamoDB hashes this value to decide which physical **partition** stores the item.
- **Sort key** (optional) — orders items that share the same partition key, enabling range queries such as "messages in this chat, newest first".

The partition key is the most important design decision in DynamoDB. A poor choice creates a **hot partition**: most traffic lands on one small slice of the table and gets throttled while other partitions sit idle.

```mermaid
flowchart TB
    subgraph BadKey["Poor key: partition key = date"]
        direction LR
        W1["All of today's writes"] --> HotP["Partition for 2026-12-10<br/>HOT · throttled"]
        ColdA["Partition for 2026-12-09<br/>idle"]
        ColdB["Partition for 2026-12-08<br/>idle"]
    end
    subgraph GoodKey["Good key: partition key = user_id"]
        direction LR
        W2["Writes from millions of users"] --> P1["Partition A<br/>users 1..n"]
        W2 --> P2["Partition B"]
        W2 --> P3["Partition C"]
        W2 --> P4["Partition D"]
    end
    class W1,W2 compute
    class HotP bad
    class ColdA,ColdB data
    class P1,P2,P3,P4 good
    style BadKey fill:#FFF1F2,stroke:#BE123C,stroke-width:2px,stroke-dasharray:6 4
    style GoodKey fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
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

**Consistency options.** By default DynamoDB reads are **eventually consistent** — a read straight after a write might briefly return the old value, but costs half as much. You can request **strongly consistent** reads (always the latest value) where correctness matters more than cost and latency. Other features: **Global Secondary Indexes (GSIs)** for extra access patterns, **TTL** to auto-delete expired items, **Streams** to react to changes, **global tables** for multi-region replication, and a maximum item size of **400 KB**.

## On AWS

| Question | Lean towards **RDS (relational)** | Lean towards **DynamoDB (NoSQL)** |
|---|---|---|
| Data shape | Many related entities, joins | Self-contained items looked up by key |
| Queries | Ad-hoc, complex, reporting | Known, simple access patterns |
| Transactions | Rich multi-table ACID transactions | Supported, but limited in scope |
| Scale | Vertical + read replicas; sharding is hard | Horizontal and automatic, virtually unlimited |
| Operations | Instance sizes, storage, maintenance windows | Serverless, no instances |
| Typical | Orders, payments, inventory, user accounts | Carts, sessions, feeds, chat messages, URL mappings |

**Rule of thumb:** with DynamoDB, **write down your access patterns first** ("get feed for user X, newest first"), then design keys to serve them. With RDS, design a clean schema and add indexes for the queries you actually run ([Chapter 23](23-indexing-sharding-cap.md)).

## Worked example

**PicShare** uses both — this is called **polyglot persistence**:

- **RDS PostgreSQL, Multi-AZ, plus 2 read replicas** holds `users` and `follows`. Relationships and constraints matter ("a user can follow another user only once"), and profile reads are spread across replicas.
- **DynamoDB** holds the high-volume data:
  - `posts` — partition key `post_id`.
  - `feed_items` — partition key `user_id`, sort key `created_at#post_id`, so "give me user 42's newest 20 feed items" is a single fast query that reads one partition in sort order.
  - `likes` — partition key `post_id`, sort key `user_id`; a like is naturally idempotent because the same user cannot create two items with the same key.

**LinkLite** uses only DynamoDB: every redirect is "look up `short_code`, return `long_url`" — the perfect key-value access pattern.

## Common mistakes

> [!WARNING]
> - **Thinking Multi-AZ adds read capacity.** It is for availability; use read replicas for reads.
> - **Reading from a replica straight after a write** and being surprised by stale data. Send "read-your-own-write" queries to the primary.
> - **Low-cardinality partition keys** (status, country, date) that create hot partitions.
> - **Designing DynamoDB tables like SQL tables** and then needing scans for every query.
> - **Forgetting that the app must reconnect** after a Multi-AZ failover — use retry logic and short DNS caching.

## 🎯 Interview tip

When you pick a database, say *why* using access patterns: "Redirects are a pure key lookup at 12,000 reads per second, so DynamoDB with `short_code` as the partition key fits perfectly. Orders need multi-table transactions, so they go to RDS PostgreSQL with Multi-AZ for availability and read replicas for reporting." Then mention the consistency trade-off you accept.

## Key takeaways

> [!IMPORTANT]
> - RDS = managed relational databases with backups, patching and failover handled for you.
> - **Multi-AZ = availability** (synchronous standby, automatic failover); **read replicas = read scaling** (asynchronous, possible lag).
> - DynamoDB = serverless key-value/document store with predictable low latency at any scale.
> - The **partition key** decides data distribution; a bad one causes hot partitions.
> - Start from **access patterns**; many real systems use both databases.

## Quick check

**1. Your product catalogue gets 50 reads for every write and the primary database is overloaded with reads. Multi-AZ or read replicas?**

<details><summary>Answer</summary>

Read replicas. They add read capacity; route read-only queries to them. Multi-AZ improves availability but its standby does not serve reads in the classic setup.

</details>

**2. Why is `country` a poor DynamoDB partition key for a global user table?**

<details><summary>Answer</summary>

It has few distinct values and very uneven traffic (one large country would receive most requests), creating hot partitions. A high-cardinality key such as `user_id` spreads load evenly.

</details>

**3. What is replication lag and when does it hurt?**

<details><summary>Answer</summary>

It is the delay before a change on the primary appears on an asynchronous replica. It hurts when a user writes something and immediately reads it back from a replica, seeing old data. Route such reads to the primary.

</details>

---
[← Previous: Storage — S3, EBS and EFS](09-storage-s3-ebs-efs.md) · [Contents](README.md) · [Next: Caching with ElastiCache →](11-caching-elasticache.md)
