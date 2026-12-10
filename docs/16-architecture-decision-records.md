# 16 — Architecture Decision Records

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

An **Architecture Decision Record (ADR)** is a short note that captures one important design decision: the situation at the time, what was decided, which options were rejected and what the decision costs us. ADRs answer the question every new team member eventually asks: *"Why on earth did we build it this way?"*

Every ADR below follows the same template: **Status · Date · Context · Decision · Alternatives considered · Consequences · Related**. All 21 decisions are listed in the [canonical reference](_canonical-reference.md#10-architecture-decision-records-index). This document holds the full reasoning.

## Table of contents

1. [ADR index](#1-adr-index)
2. [Platform decisions (ADR-001 – ADR-003)](#2-platform-decisions)
3. [LinkLite decisions (ADR-004 – ADR-007)](#3-linklite-and-compute-decisions)
4. [Media, feed and data decisions (ADR-008 – ADR-011)](#4-media-feed-and-data-decisions)
5. [ChatPulse and ShopStack decisions (ADR-012 – ADR-016)](#5-chatpulse-and-shopstack-decisions)
6. [Security, operations and delivery decisions (ADR-017 – ADR-021)](#6-security-operations-and-delivery-decisions)
7. [How to add a new ADR](#7-how-to-add-a-new-adr)
8. [Related documents](#related-documents)

---

## 1. ADR index

| ADR | Title | Status | Date | Products |
|---|---|---|---|---|
| [ADR-001](#adr-001) | AWS as the cloud; `ap-south-1` primary, `ap-southeast-1` DR | Accepted | 2026-12-01 | All |
| [ADR-002](#adr-002) | Scale out (horizontal) rather than up for all stateless tiers | Accepted | 2026-12-01 | All |
| [ADR-003](#adr-003) | Stateless app tier: Cognito JWTs + shared Redis for session data | Accepted | 2026-12-01 | All |
| [ADR-004](#adr-004) | LinkLite stores mappings in DynamoDB | Accepted | 2026-12-02 | LL |
| [ADR-005](#adr-005) | LinkLite short codes: counter ranges + permutation + Base62 | Accepted | 2026-12-02 | LL |
| [ADR-006](#adr-006) | LinkLite uses HTTP 302 by default with optional 301 | Accepted | 2026-12-02 | LL |
| [ADR-007](#adr-007) | Serverless for LinkLite & ChatPulse; ECS Fargate for PicShare & ShopStack | Accepted | 2026-12-03 | All |
| [ADR-008](#adr-008) | Media in S3, never in a database; pre-signed uploads | Accepted | 2026-12-03 | PS, CP, SS |
| [ADR-009](#adr-009) | PicShare hybrid feed fan-out, threshold 100,000 followers | Accepted | 2026-12-04 | PS |
| [ADR-010](#adr-010) | Polyglot persistence: RDS PostgreSQL + DynamoDB | Accepted | 2026-12-04 | All |
| [ADR-011](#adr-011) | Cache-aside on ElastiCache for Redis with TTL + jitter | Accepted | 2026-12-04 | LL, PS, SS |
| [ADR-012](#adr-012) | ChatPulse uses API Gateway WebSocket APIs | Accepted | 2026-12-05 | CP |
| [ADR-013](#adr-013) | Asynchronous order workflow via SNS → SQS, idempotent consumers, DLQs | Accepted | 2026-12-06 | SS |
| [ADR-014](#adr-014) | Inventory reservation by conditional atomic update | Accepted | 2026-12-06 | SS |
| [ADR-015](#adr-015) | Transactional outbox for reliable event publishing | Accepted | 2026-12-06 | SS |
| [ADR-016](#adr-016) | Product search on Amazon OpenSearch Service | Accepted | 2026-12-07 | SS |
| [ADR-017](#adr-017) | Three-tier VPC with security-group chaining; databases never public | Accepted | 2026-12-07 | All |
| [ADR-018](#adr-018) | Least-privilege IAM roles; GitHub OIDC for CI; no long-lived keys | Accepted | 2026-12-08 | All |
| [ADR-019](#adr-019) | CloudWatch + X-Ray + OpenTelemetry with SLO-based alerting | Accepted | 2026-12-08 | All |
| [ADR-020](#adr-020) | DR strategy chosen per product from its RTO/RPO | Accepted | 2026-12-09 | All |
| [ADR-021](#adr-021) | Blue/green for ECS APIs, canary for Lambda, rolling for workers | Accepted | 2026-12-09 | All |

---

## 2. Platform decisions

<a id="adr-001"></a>
### ADR-001 — AWS as the cloud; `ap-south-1` primary, `ap-southeast-1` DR

- **Status:** Accepted · **Date:** 2026-12-01

**Context.** All four products need managed compute, databases, queues, CDN and identity services, and most of their users are in India. Running everything close to the users keeps latency low. A second region must be close enough for fast replication but far enough away that it does not share the same failures.

**Decision.** Build on AWS. Use `ap-south-1` (Mumbai, 3 AZs) as the primary region and `ap-southeast-1` (Singapore) as the disaster-recovery region. A service control policy blocks every other region.

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **AWS, Mumbai + Singapore** (chosen) | Lowest latency to Indian users; every required managed service available; short replication distance | Singapore adds roughly 60–70 ms for Indian users during a failover |
| AWS, Mumbai + Hyderabad (`ap-south-2`) | Both regions in India (data residency, latency) | Some managed features arrive later in newer regions; fewer AZ options historically |
| Multi-cloud | No single-provider dependency | Doubles the platform work; lowest-common-denominator services; much harder to operate |
| On-premises | Full control | Capital expense, slow provisioning, no elastic scale |

**Consequences.** ➕ One provider, one IAM model, one toolchain. ➕ Low latency for the core audience. ➖ We accept provider concentration risk, mitigated by multi-region DR. ➖ Residency-sensitive data would need a review if regulation required in-country DR.

**Related:** ADR-020, [doc 13](13-deployment-and-infrastructure.md).

<a id="adr-002"></a>
### ADR-002 — Scale out (horizontal) rather than up for all stateless tiers

- **Status:** Accepted · **Date:** 2026-12-01

**Context.** Traffic is spiky: LinkLite redirects peak at roughly 10× the average and ShopStack sales at roughly 40× the average order rate. Making a single server bigger (vertical scaling) is simple, but it hits a hard ceiling, has a single point of failure and costs more at the top end.

**Decision.** Every stateless tier scales **out** by adding identical instances, tasks or function copies behind a load balancer or an event source. Vertical scaling is used only for stateful stores where scale-out is hard, such as an RDS primary, and even there only up to a planned limit (see the [scaling ladder](17-resilience-and-scaling-patterns.md#3-the-database-scaling-ladder)).

```mermaid
flowchart LR
    subgraph Up["Scale up - one bigger server"]
        U1["Small EC2"] -->|"resize"| U2["Large EC2"] -->|"resize"| U3["Largest EC2<br/>hard ceiling"]
    end
    subgraph Out["Scale out - more servers"]
        Lb["Load balancer"] --> O1["Task 1"]
        Lb --> O2["Task 2"]
        Lb --> O3["Task 3"]
        Lb --> O4["Task N<br/>added on demand"]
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
    class U1,U2 compute
    class U3 bad
    class Lb network
    class O1,O2,O3 compute
    class O4 good
    style Up fill:#FFF1F2,stroke:#BE123C,stroke-width:2px,stroke-dasharray:6 4
    style Out fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Horizontal scaling** (chosen) | Near-linear capacity growth; no single point of failure; pay per unit of demand | Requires stateless design, load balancing and shared data stores |
| Vertical scaling | No code changes; simple | Hard ceiling; downtime to resize; one failure takes everything down; premium price for top sizes |

**Consequences.** ➕ Autoscaling can follow demand minute by minute. ➕ AZ failures remove only a fraction of capacity. ➖ Application code must not keep user state in local memory or disk (ADR-003). ➖ The data tier becomes the scaling bottleneck, so it needs caching, replicas and careful keys.

**Related:** ADR-003, ADR-007, [doc 17](17-resilience-and-scaling-patterns.md).

<a id="adr-003"></a>
### ADR-003 — Stateless app tier: Cognito JWTs + shared Redis for session data

- **Status:** Accepted · **Date:** 2026-12-01

**Context.** Horizontal scaling (ADR-002) means any request may land on any instance. If a user's login session lives in one server's memory, the next request to a different server would "forget" them.

**Decision.** Users authenticate with **Amazon Cognito**, which issues signed **JWT** access tokens. Every service validates the token signature locally, so no session lookup is needed. Short-lived data that must be shared, such as ChatPulse presence, rate-limit counters and feed page caches, lives in **ElastiCache for Redis**, never in instance memory.

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **JWT + shared Redis** (chosen) | Any instance can serve any request; no sticky sessions; scales freely | Token revocation needs short expiry (15 min) plus refresh tokens |
| Sticky sessions on the load balancer | No code change | Uneven load; sessions lost when an instance dies; blocks scale-in |
| Server-side sessions in RDS | Easy revocation | Adds a database read to every request |

**Consequences.** ➕ Instances are disposable, so autoscaling and blue/green deployments are trivial. ➖ Revocation is not instant. High-risk actions (payments, password change) re-check the token against Cognito.

**Related:** ADR-002, ADR-011, [doc 11](11-security-architecture.md).

---

## 3. LinkLite and compute decisions

<a id="adr-004"></a>
### ADR-004 — LinkLite stores mappings in DynamoDB

- **Status:** Accepted · **Date:** 2026-12-02

**Context.** LinkLite's main access pattern is a single lookup: "given `short_code`, return `long_url`", at up to 12,000 requests per second, over 100 M records. There are no joins and no multi-row transactions.

**Decision.** Store mappings in a DynamoDB table `links` with partition key `short_code`, in on-demand capacity mode, with TTL on `expires_at`.

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **DynamoDB** (chosen) | Single-digit-millisecond key lookups at any scale; serverless; global tables for active-active (ADR-020) | Ad-hoc queries are awkward; access patterns must be known upfront |
| RDS PostgreSQL | Flexible queries; familiar | Read replicas and connection management needed at 12,000 req/s; harder multi-region writes |
| Redis as the primary store | Fastest | Memory-priced storage for 50 GB; durability concerns |

**Consequences.** ➕ The redirect path has no capacity planning cliff. ➕ High-cardinality random keys spread evenly across partitions. ➖ "List my links" needs a GSI (`owner_id-created_at-index`). ➖ Analytics are aggregated separately into `link_daily_stats`.

**Related:** ADR-005, ADR-010, ADR-011.

<a id="adr-005"></a>
### ADR-005 — LinkLite short codes: counter ranges + permutation + Base62 (7 chars)

- **Status:** Accepted · **Date:** 2026-12-02

**Context.** Codes must be short, unique, impossible to guess in sequence, and generated by many Lambda copies at once without collisions.

**Decision.** Each Lambda instance reserves a block of **1,000** numeric IDs from the DynamoDB `id_ranges` counter with an atomic `UpdateItem ADD`. Each ID is passed through a reversible **multiplicative permutation** over the range `[0, 62⁷)`, then **Base62**-encoded (`0-9a-zA-Z`) and left-padded to **7 characters**. The result is 62⁷ ≈ 3.5 trillion codes. Custom aliases use a conditional put with `attribute_not_exists(short_code)`.

```mermaid
flowchart LR
    Counter["DynamoDB id_ranges<br/>ADD 1000"] -->|"block 41000 to 41999"| Lambda["Lambda instance<br/>hands out IDs from memory"]
    Lambda -->|"id 41007"| Perm["Permutation<br/>scramble order, stay unique"]
    Perm -->|"2918840517322"| B62["Base62 encode<br/>pad to 7 chars"]
    B62 -->|"code like aZ3kQ9x"| Put["Conditional PutItem<br/>into links"]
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
    class Counter,Put data
    class Lambda,Perm compute
    class B62 good
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Counter ranges + permutation + Base62** (chosen) | Collision-free by construction; one DynamoDB write per 1,000 links; codes look random | A crashed instance wastes the rest of its block (harmless with 3.5 trillion codes) |
| Random 7-char code + existence check | Simple; no coordination | Collision probability grows as the table fills; an extra read or conditional retry on every create |
| Hash of the long URL (MD5/SHA) truncated | Same URL gives the same code | Truncation collisions; cannot create two codes for one URL; reveals duplicates |
| Plain sequential Base62 | Simplest | Codes are guessable, so anyone can enumerate everyone's links |

**Consequences.** ➕ No collision retries on the hot path. ➕ Enumeration attacks are impractical. ➖ The permutation constants are a secret that must stay stable; they are kept in SSM Parameter Store.

**Related:** ADR-004, [doc 03](03-lld-low-level-design.md), [`../mvp/linklite`](../mvp/linklite/README.md).

<a id="adr-006"></a>
### ADR-006 — LinkLite uses HTTP 302 by default (analytics) with optional 301

- **Status:** Accepted · **Date:** 2026-12-02

**Context.** A **301 (Moved Permanently)** tells browsers and proxies to remember the destination, so later clicks may never reach LinkLite. A **302 (Found / temporary)** makes every click come back to us.

**Decision.** Return **302** by default so every click is counted and links can be disabled or edited. Owners may choose **301** per link (`redirect_type`) when they care more about speed than analytics.

```mermaid
flowchart TB
    Click["User clicks short link"] --> Choice{"redirect_type"}
    Choice -->|"302 default"| Every["Every click reaches LinkLite"]
    Every --> Counted["Click counted, link can be<br/>disabled or edited later"]
    Choice -->|"301 opt-in"| Cached["Browser caches the destination"]
    Cached --> Skips["Repeat clicks skip LinkLite<br/>faster, but not counted"]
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
    class Click client
    class Choice compute
    class Every,Counted good
    class Cached cache
    class Skips bad
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **302 default, 301 opt-in** (chosen) | Accurate analytics; links can be revoked (abuse takedowns) | More traffic reaches the origin |
| 301 everywhere | Fewer origin hits; fastest repeat clicks | Lost analytics; a malicious link cannot be fully taken down from browsers that cached it |
| 307/308 | Preserve the HTTP method | Irrelevant for `GET` redirects; less familiar |

**Consequences.** ➕ Abuse takedowns work immediately. ➖ Higher request volume, which the cache-aside design (ADR-011) absorbs.

**Related:** ADR-004, ADR-011, NFR-SEC-09.

<a id="adr-007"></a>
### ADR-007 — Serverless (API Gateway + Lambda) for LinkLite & ChatPulse; ECS Fargate for PicShare & ShopStack

- **Status:** Accepted · **Date:** 2026-12-03

**Context.** LinkLite does tiny, short, bursty work. ChatPulse is event-driven per message and gets managed WebSocket connections from API Gateway. PicShare and ShopStack run richer, longer-lived services with connection pools to PostgreSQL and steady baseline traffic.

**Decision.** LinkLite and ChatPulse run on **API Gateway + Lambda**. PicShare and ShopStack run containerised services on **ECS Fargate** behind an ALB. Event-driven side jobs everywhere (image resizing, click aggregation, push sending) use Lambda.

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Mix by workload** (chosen) | Each product gets the cheapest, simplest fit | Two operational models to master |
| Lambda everywhere | No servers or containers to manage | Connection storms against RDS; per-request cost at steady high load; 15-minute limit |
| ECS everywhere | One model; cheap at steady load | Idle cost for spiky, tiny workloads; we would have to manage WebSocket fleets ourselves |
| EKS | Kubernetes portability and ecosystem | Cluster operations overhead without a Kubernetes-specific need |
| EC2 with Auto Scaling | Full control | Patching, AMIs and capacity management fall on us |

**Consequences.** ➕ Pay-per-use where traffic is spiky, efficient containers where it is steady. ➖ Lambda in a VPC (for Redis access) needs subnet IP planning. ➖ RDS-backed services must use connection pooling (RDS Proxy for any Lambda that touches PostgreSQL).

**Related:** ADR-002, ADR-012, ADR-021.

---

## 4. Media, feed and data decisions

<a id="adr-008"></a>
### ADR-008 — Media lives in S3 (never in a database); clients upload via pre-signed URLs

- **Status:** Accepted · **Date:** 2026-12-03

**Context.** Photos, chat media and product images are large binary objects. Storing them in a database bloats backups, slows queries and is expensive. Sending uploads through our API servers wastes compute and bandwidth.

**Decision.** Binary media is stored in **S3**. Databases hold only the **object key**. Clients request a short-lived (5 minutes) **pre-signed PUT URL** and upload directly to S3. Delivery happens through **CloudFront** with origin access control, so buckets stay private.

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **S3 + pre-signed uploads + CloudFront** (chosen) | 11 nines of design durability; API servers never touch the bytes; global edge delivery | Upload completion is asynchronous (needs S3 events) |
| BLOBs in RDS/DynamoDB | Single store | Item size limits (DynamoDB 400 KB); huge, slow backups; costly |
| Upload through the API, then copy to S3 | Easy validation | Doubles bandwidth; API tier must scale with upload volume |
| EFS shared file system | POSIX semantics | Higher cost per GB; no native CDN integration; not needed here |

**Consequences.** ➕ The upload path scales independently of our services. ➖ We must validate content type and size in the pre-signed policy and verify again in the resizer.

**Related:** ADR-009, [doc 12](12-frontend-and-edge-delivery.md).

<a id="adr-009"></a>
### ADR-009 — PicShare hybrid feed fan-out, celebrity threshold 100,000 followers

- **Status:** Accepted · **Date:** 2026-12-04

**Context.** **Fan-out on write (push)** copies a new post reference into every follower's feed, which makes reads fast. For an author with 10 M followers, though, one post means 10 M writes. **Fan-out on read (pull)** assembles feeds at read time, which is cheap to write but slow and expensive to read for users who follow many accounts.

**Decision.** Use a **hybrid**. Authors with **≤ 100,000 followers** are pushed into followers' `feed_items`. Authors above that threshold (`is_celebrity = true`) are **pulled** at read time and merged with the pushed items.

```mermaid
flowchart LR
    Post["New post is READY"] --> Check{"Author followers<br/>above 100,000?"}
    Check -->|"no - normal author"| Push["Push: write reference into<br/>each follower feed_items"]
    Check -->|"yes - celebrity"| Skip["No fan-out<br/>post stays on author timeline"]
    Read["Follower opens feed"] --> Merge["feed-service merges<br/>pushed items + celebrity posts"]
    Push --> Merge
    Skip --> Merge
    Merge --> Page["Ranked feed page<br/>cached 60 s in Redis"]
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
    class Post,Read client
    class Check,Merge compute
    class Push data
    class Skip storage
    class Page cache
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Hybrid, 100 k threshold** (chosen) | Fast reads for most users; bounded write amplification | Two code paths; merge logic at read time |
| Pure push | Simplest reads | A celebrity post creates millions of writes and a fan-out backlog |
| Pure pull | No write amplification | Slow, expensive reads for users following hundreds of accounts |

**Consequences.** ➕ Write amplification is capped. ➕ Celebrity posts appear instantly for everyone. ➖ The threshold is a tunable that needs monitoring. ➖ A user crossing it needs a one-time backfill job.

**Related:** ADR-011, ADR-013, [doc 08](08-sequence-diagrams.md).

<a id="adr-010"></a>
### ADR-010 — Polyglot persistence: RDS PostgreSQL for relational/transactional, DynamoDB for high-scale key-value

- **Status:** Accepted · **Date:** 2026-12-04

**Context.** Some data needs relations, constraints and multi-row transactions: users and follows, orders, payments, inventory. Other data is huge, simple key-value with predictable access: links, feeds, messages, carts.

**Decision.** Use **RDS PostgreSQL (Multi-AZ)** where relational integrity and transactions matter, and **DynamoDB** where scale and simple key-based access matter. Each microservice owns its own schema or tables. No service reads another service's tables directly.

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **PostgreSQL + DynamoDB** (chosen) | Right tool per access pattern | Two technologies to operate and model |
| PostgreSQL only | One skill set; SQL everywhere | Sharding needed for feeds and messages; harder at 25,000 writes/s |
| DynamoDB only | One serverless store | Orders and payments need careful transaction modelling; ad-hoc reporting is hard |
| Aurora PostgreSQL | Faster failover, storage auto-scaling | Higher baseline cost. A valid upgrade path later |

**Consequences.** ➕ Each workload is fast and scalable. ➖ Cross-store consistency relies on events (ADR-013, ADR-015). ➖ Engineers need to learn DynamoDB single-table and access-pattern design.

**Related:** ADR-004, ADR-013, ADR-015.

<a id="adr-011"></a>
### ADR-011 — Cache-aside on ElastiCache for Redis with TTL + jitter

- **Status:** Accepted · **Date:** 2026-12-04

**Context.** Hot data (popular links, product pages, feed pages) is read far more often than it changes. Hitting the database every time wastes money and adds latency.

**Decision.** Use the **cache-aside** pattern on ElastiCache for Redis. The app reads the cache first. On a miss it reads the database, writes the result to the cache with a **TTL plus random jitter (±10 %)** so keys don't all expire together, and returns. On updates, the app **deletes** the key (invalidation) rather than overwriting it.

```mermaid
sequenceDiagram
    autonumber
    box rgb(255,237,213) Compute
        participant App as App service
    end
    box rgb(254,226,226) Cache
        participant Redis as ElastiCache Redis
    end
    box rgb(220,252,231) Data
        participant Db as Database
    end
    App->>Redis: GET key
    alt cache hit
        Redis-->>App: value
    else cache miss
        Redis-->>App: nil
        App->>Db: read row
        Db-->>App: row
        App->>Redis: SET key value with TTL plus jitter
    end
    Note over App,Db: On update - write the database first, then DEL key
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Cache-aside** (chosen) | Simple; the cache holds only hot data; a cache outage degrades gracefully | First read after expiry is slow; brief staleness possible |
| Write-through | Cache always fresh after writes | Caches data nobody reads; every write pays double |
| Write-behind | Very fast writes | Risk of data loss if the cache fails before flushing; complex |
| DynamoDB Accelerator (DAX) | Transparent for DynamoDB | DynamoDB-only; does not cover RDS-backed data |

**Consequences.** ➕ 80–90 %+ of hot reads never touch a database. ➖ Stampede risk on very hot keys is handled with request coalescing ([doc 17](17-resilience-and-scaling-patterns.md#6-caching-strategies)).

**Related:** ADR-003, ADR-004, NFR-PERF-09.

---

## 5. ChatPulse and ShopStack decisions

<a id="adr-012"></a>
### ADR-012 — ChatPulse uses API Gateway WebSocket APIs (ECS gateway fleet as scale-out path)

- **Status:** Accepted · **Date:** 2026-12-05

**Context.** Chat needs a persistent, two-way connection so the server can push messages instantly. Running our own WebSocket servers means tracking which server holds which user's connection and routing messages between servers.

**Decision.** Use **API Gateway WebSocket APIs**. API Gateway holds the connections. We store `connection_id ↔ user_id` in DynamoDB and push messages through the `@connections` management API. Beyond about 1 M concurrent connections per region, the documented scale-out path is an **ECS Fargate WebSocket gateway fleet behind an NLB** with Redis pub/sub for cross-node routing.

```mermaid
flowchart TB
    subgraph Chosen["Chosen - managed connections"]
        C1["Mobile clients"] --> Ws["API Gateway<br/>WebSocket API"]
        Ws --> Fn["Lambda route handlers"]
        Fn --> Conn["DynamoDB connections"]
        Fn -->|"POST to connection"| Ws
    end
    subgraph Later["Scale-out path - self-managed fleet"]
        C2["Mobile clients"] --> Nlb["NLB<br/>TCP and TLS"]
        Nlb --> G1["ECS gateway node A"]
        Nlb --> G2["ECS gateway node B"]
        G1 <-->|"pub-sub routing"| Bus["Redis pub-sub"]
        G2 <-->|"pub-sub routing"| Bus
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
    class C1,C2 client
    class Ws edge
    class Fn,G1,G2 compute
    class Conn data
    class Nlb network
    class Bus cache
    style Chosen fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style Later fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **API Gateway WebSocket API** (chosen) | No connection servers to run; cross-server routing solved by `@connections`; pay per use | Per-message and connection-minute pricing at very high scale; connection-rate quotas |
| ECS gateway fleet + NLB + Redis pub/sub | Lowest unit cost at huge scale; full protocol control | We build connection tracking, routing, draining and scaling ourselves |
| HTTP long polling | Works everywhere | Higher latency and request overhead; wasteful |
| AWS AppSync subscriptions | Managed GraphQL real-time | Ties the client protocol to GraphQL; less control over delivery semantics |

**Consequences.** ➕ Fastest path to a reliable launch. ➖ Quotas must be raised early (risk R1 in [doc 15](15-implementation-roadmap.md#8-risks-and-mitigations)). ➖ A migration path is needed if the unit cost crosses the fleet's break-even point.

**Related:** ADR-007, [doc 08](08-sequence-diagrams.md).

<a id="adr-013"></a>
### ADR-013 — ShopStack order workflow is asynchronous via SNS → SQS with idempotent consumers and DLQs

- **Status:** Accepted · **Date:** 2026-12-06

**Context.** Placing an order touches inventory, payment, notifications and analytics. Doing all of that synchronously inside one HTTP request is slow, and if any one dependency is down, the whole checkout fails.

**Decision.** `order-service` records the order as `PENDING` and returns **202 Accepted**. It then publishes `order.placed` to SNS `shopstack-order-events`, which fans out to dedicated SQS queues (inventory, payment, notification, analytics). Each consumer is **idempotent**, because standard SQS delivers at least once. Each queue has a **DLQ** with `maxReceiveCount = 5`.

```mermaid
flowchart LR
    Order["order-service"] --> Topic["SNS<br/>shopstack-order-events"]
    Topic --> Q1["SQS inventory queue"]
    Topic --> Q2["SQS payment queue"]
    Topic --> Q3["SQS notification queue"]
    Topic --> Q4["SQS analytics queue"]
    Q1 --> Inv["inventory-service"]
    Q2 --> Pay["payment-service"]
    Q3 --> Notify["notification-service"]
    Q4 --> Analytics["analytics consumer"]
    Q2 -.->|"after 5 failed receives"| Dlq["payment queue DLQ<br/>alarm when not empty"]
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
    class Order,Inv,Pay,Notify,Analytics compute
    class Topic,Q1,Q2,Q3,Q4 messaging
    class Dlq bad
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **SNS → SQS fan-out** (chosen) | Each consumer scales and fails independently; buffering absorbs sale spikes; DLQs isolate poison messages | Eventual consistency; the client polls (or is notified) for the final status |
| Synchronous REST chain | Immediate final answer | Slow; one failing dependency fails checkout; retry storms |
| AWS Step Functions orchestration | Visual workflow, built-in retries | Central orchestrator couples services. Kept as an option for complex returns flows |
| Kafka / Amazon MSK | Replay, ordering, high throughput | Cluster to run; more than this scale requires |

**Consequences.** ➕ Checkout stays available even if notifications or analytics are down. ➖ Every consumer must handle duplicates and out-of-order delivery. ➖ Placing a payment request on a queue is **not** payment success: only a verified provider result confirms an order.

**Related:** ADR-014, ADR-015, [doc 10](10-event-driven-and-messaging.md).

<a id="adr-014"></a>
### ADR-014 — Inventory reservation by conditional atomic update (no overselling)

- **Status:** Accepted · **Date:** 2026-12-06

**Context.** Two customers may try to buy the last unit at the same instant. A naive "read stock, then write stock − 1" lets both reads see `1`, so both purchases succeed and we oversell.

**Decision.** Reserve stock with a **single conditional statement**:
`UPDATE inventory SET available_qty = available_qty - :qty, reserved_qty = reserved_qty + :qty WHERE sku = :sku AND available_qty >= :qty`.
If zero rows are updated, the item is out of stock. Each reservation is recorded in `inventory_reservations` with a **15-minute expiry**. It is committed on payment success and released on failure, cancellation or timeout.

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Customers
        participant A as Customer A
        participant B as Customer B
    end
    box rgb(255,237,213) Compute
        participant Inv as inventory-service
    end
    box rgb(220,252,231) Data
        participant Db as RDS inventory row with 1 left
    end
    A->>Inv: reserve 1 unit
    B->>Inv: reserve 1 unit
    Inv->>Db: conditional UPDATE for A, only if available is at least 1
    Db-->>Inv: 1 row updated
    Inv->>Db: conditional UPDATE for B, only if available is at least 1
    Db-->>Inv: 0 rows updated
    Inv-->>A: reserved - HELD for 15 min
    Inv-->>B: out of stock
    Note over Db: The row lock serialises both updates, so stock never goes below zero
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Conditional atomic update** (chosen) | One round trip; correct under concurrency; no long locks | Hot SKUs serialise on one row during flash sales |
| `SELECT … FOR UPDATE` then update | Explicit pessimistic lock | Two round trips; longer lock hold; deadlock risk across SKUs |
| Optimistic version column + retry | No locks held | Retry storms on hot SKUs |
| Decrement in Redis, reconcile later | Very fast | Risk of drift and oversell if Redis and the database disagree |

**Consequences.** ➕ NFR-REL-02 (0 oversold units) is enforced by the database itself. ➖ Flash sales on one SKU need queue-based admission control to limit contention.

**Related:** ADR-013, ADR-015.

<a id="adr-015"></a>
### ADR-015 — Transactional outbox for reliable event publishing

- **Status:** Accepted · **Date:** 2026-12-06

**Context.** `order-service` must both save the order **and** publish `order.placed`. If it writes to the database and then crashes before publishing, the order is stuck. If it publishes first and then the database write fails, other services act on an order that does not exist. This is the "dual write" problem.

**Decision.** In the **same database transaction** as the order rows, insert an event row into the `outbox` table. A separate **outbox relay** reads unpublished rows, publishes them to SNS and sets `published_at`. Consumers de-duplicate by `event_id`.

```mermaid
flowchart LR
    Api["POST /v1/orders"] --> Tx["One RDS transaction"]
    subgraph Txn["Atomic - both or neither"]
        Tx --> Orders["orders + order_items rows"]
        Tx --> Outbox["outbox row<br/>order.placed"]
    end
    Outbox --> Relay["Outbox relay<br/>polls unpublished rows"]
    Relay --> Topic["SNS shopstack-order-events"]
    Relay -->|"set published_at"| Outbox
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
    class Api client
    class Tx,Relay compute
    class Orders,Outbox data
    class Topic messaging
    style Txn fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Transactional outbox** (chosen) | No lost or phantom events; uses the database we already have | Relay to operate; small publish delay (p99 ≤ 5 s, NFR-REL-06) |
| Publish after commit, best effort | Simple | Events silently lost on crash |
| Distributed transaction (2PC) | Strong guarantee | SNS/SQS don't take part in 2PC; fragile |
| Change data capture (e.g. logical replication → stream) | No polling | Extra infrastructure; schema-coupled events |

**Consequences.** ➕ Database state and published events never disagree for long. ➖ Events can be published more than once (relay retry), so consumers must be idempotent (ADR-013).

**Related:** ADR-013, ADR-014, [doc 10](10-event-driven-and-messaging.md).

<a id="adr-016"></a>
### ADR-016 — Product search on Amazon OpenSearch Service (not SQL `LIKE`)

- **Status:** Accepted · **Date:** 2026-12-07

**Context.** Shoppers type free text ("red running shoes size 9"), expect typo tolerance, relevance ranking and filters (price, brand, rating), and want answers in under half a second across 10 M products. `WHERE title LIKE '%red%'` cannot use normal indexes and has no idea of relevance.

**Decision.** Index products into an **Amazon OpenSearch Service** `products` index. `catalog-service` stays the source of truth and emits `catalog.product_updated` on EventBridge `shopstack-bus`. A search indexer consumes those events and updates OpenSearch. `search-service` queries OpenSearch and enriches the results with live availability.

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **OpenSearch Service** (chosen) | Full-text relevance, fuzziness, facets, aggregations; managed, multi-AZ | Another cluster to size and pay for; eventually consistent with the catalog |
| PostgreSQL full-text search | No new system | Weaker relevance tuning and facets at 10 M products and 2,300 queries/s |
| SQL `LIKE` | Trivial | Full table scans; no ranking; no typo tolerance |
| Third-party hosted search | Rich features | Data leaves our AWS boundary; vendor cost |

**Consequences.** ➕ Search meets p95 ≤ 500 ms with rich filtering. ➖ The index can lag the catalog by seconds. Price and stock shown at checkout always come from the source of truth.

**Related:** ADR-010, ADR-013.

---

## 6. Security, operations and delivery decisions

<a id="adr-017"></a>
### ADR-017 — Three-tier VPC with security-group chaining; databases never public

- **Status:** Accepted · **Date:** 2026-12-07

**Context.** Exposing databases or application servers directly to the internet makes the attack surface much larger. We want each layer to be reachable only from the layer in front of it.

**Decision.** Every product uses the shared VPC layout `10.0.0.0/16` across 3 AZs. **Public** subnets hold only load balancers and NAT gateways. **Private app** subnets hold ECS tasks and VPC Lambdas. **Isolated data** subnets hold RDS, ElastiCache and OpenSearch, with no route to the internet. Security groups chain **`sg-alb` → `sg-app` → `sg-db`**, each allowing traffic only from the one before it.

```mermaid
flowchart TB
    Internet["Internet users"] -->|"HTTPS 443"| AlbNode["ALB in sg-alb"]
    subgraph Public["Public subnets 10.0.0.0/20, .16, .32"]
        AlbNode
        Nat["NAT gateways"]
    end
    subgraph PrivateApp["Private app subnets 10.0.64.0/20, .80, .96"]
        App["ECS tasks and Lambdas in sg-app"]
    end
    subgraph Isolated["Isolated data subnets 10.0.128.0/20, .144, .160"]
        Db["RDS 5432 and Redis 6379 in sg-db"]
    end
    AlbNode -->|"only from sg-alb"| App
    App -->|"only from sg-app"| Db
    App -->|"outbound updates"| Nat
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
    class Internet client
    class AlbNode,Nat network
    class App compute
    class Db data
    style Public fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Isolated fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Three tiers + SG chaining** (chosen) | Defence in depth; least-privilege network paths; easy to audit | NAT gateway cost; VPC endpoints needed to avoid NAT for AWS APIs |
| Two tiers (public + private) | Simpler | Data stores share routing with app tier; weaker isolation |
| Everything public with security groups only | Cheapest | One mis-set rule exposes a database to the internet |

**Consequences.** ➕ Databases are unreachable from the internet by design (NFR-SEC-05). ➖ Interface endpoints (SQS, SNS, Secrets Manager, ECR, Logs) are needed to keep AWS API traffic off NAT and lower its cost.

**Related:** ADR-018, [doc 09](09-networking-and-traffic-routing.md), [doc 11](11-security-architecture.md).

<a id="adr-018"></a>
### ADR-018 — Least-privilege IAM roles everywhere; GitHub OIDC for CI; no long-lived keys

- **Status:** Accepted · **Date:** 2026-12-08

**Context.** Leaked access keys are one of the most common causes of cloud breaches. Broad permissions turn one small bug into a full compromise.

**Decision.** Workloads get **IAM roles** (ECS task roles, Lambda execution roles) scoped to named resources and actions. CI/CD assumes `gha-deploy-role` through **GitHub OIDC** and receives temporary credentials. Workload accounts contain no IAM users with access keys. Secrets live in **Secrets Manager**, with rotation every 30 days for DB credentials.

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Roles + OIDC + Secrets Manager** (chosen) | Temporary credentials only; auditable; nothing to leak in Git | Policy authoring effort; OIDC trust must be scoped to repo and branch |
| IAM users with access keys in CI secrets | Quick to set up | Long-lived keys leak and are rarely rotated |
| Broad `AdministratorAccess` for workloads | No permission errors | Any compromise becomes total compromise |

**Consequences.** ➕ NFR-SEC-03/04 are enforceable by Access Analyzer and Security Hub. ➖ Permission errors appear during development. They are fixed by narrowing policies, never by widening them to `*`.

**Related:** ADR-017, [doc 11](11-security-architecture.md).

<a id="adr-019"></a>
### ADR-019 — Observability: CloudWatch + X-Ray + OpenTelemetry with SLO-based alerting

- **Status:** Accepted · **Date:** 2026-12-08

**Context.** A request may pass through CloudFront, API Gateway, several services, queues and databases. When a user reports "it's slow", we must find **where** quickly. Alerting on raw CPU or error spikes produces noise and misses slow burns.

**Decision.** Use **CloudWatch** for metrics, logs, alarms and dashboards and **AWS X-Ray** for traces. Services are instrumented with **OpenTelemetry** through the ADOT collector, so the code is not tied to one backend. Paging is driven by **SLO burn-rate alarms** ([doc 14](14-non-functional-requirements.md#63-burn-rate-alerting)). Resource alarms open tickets.

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **CloudWatch + X-Ray + OpenTelemetry** (chosen) | Native integration with every AWS service; vendor-neutral instrumentation | CloudWatch Logs cost needs retention discipline |
| Self-hosted Prometheus + Grafana + Jaeger | Powerful, open source | We operate the stack; storage scaling is our problem |
| Third-party SaaS observability | Rich UX | Cost at high volume; data leaves the AWS boundary |

**Consequences.** ➕ One trace shows the full request path. ➕ Pages map to user pain, not to machine noise. ➖ Teams must define good SLIs and keep dashboards as code.

**Related:** ADR-020, [doc 14](14-non-functional-requirements.md).

<a id="adr-020"></a>
### ADR-020 — DR strategy chosen per product from its RTO/RPO

- **Status:** Accepted · **Date:** 2026-12-09

**Context.** Faster recovery costs more money and adds complexity. A URL shortener used by millions is cheap to run twice, while a photo platform with petabytes of media is expensive to duplicate. One strategy for all products would either overspend or under-protect.

**Decision.** Choose each product's strategy from its business RTO/RPO: **LinkLite: multi-site active-active** (≤ 5 min / ≤ 1 min). **ChatPulse: warm standby** (≤ 15 min / ≤ 1 min). **ShopStack: warm standby** (≤ 30 min / ≤ 5 min). **PicShare: pilot light** (≤ 2 h / ≤ 15 min). Each product runs a real regional failover drill twice a year.

```mermaid
flowchart LR
    Br["Backup and restore<br/>hours to a day<br/>lowest cost"] --> Pl["Pilot light<br/>tens of minutes to hours<br/>PicShare"]
    Pl --> Ws["Warm standby<br/>minutes<br/>ChatPulse and ShopStack"]
    Ws --> Aa["Multi-site active-active<br/>near zero<br/>LinkLite"]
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
    class Br external
    class Pl storage
    class Ws client
    class Aa good
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Per-product strategy** (chosen) | Spend matches business impact | Four runbooks to maintain and drill |
| Active-active for everything | Fastest recovery everywhere | Multi-region writes for RDS-based products are complex and costly |
| Backup and restore for everything | Cheapest | Hours of downtime for checkout and chat are unacceptable |

**Consequences.** ➕ Recovery targets are explicit and tested. ➖ Copying data to another region is **not** a DR plan by itself: DNS, IAM, configuration, secrets and database promotion steps are part of every drill.

**Related:** ADR-001, [doc 13](13-deployment-and-infrastructure.md), [doc 14](14-non-functional-requirements.md).

<a id="adr-021"></a>
### ADR-021 — Blue/green for ECS APIs, canary for Lambda, rolling for workers

- **Status:** Accepted · **Date:** 2026-12-09

**Context.** Releases are the most common trigger for incidents. Each workload type supports a different safe-release mechanism.

**Decision.** **ECS APIs** use **blue/green** through CodeDeploy: the new version (green) is deployed beside the old one (blue), tested, then traffic shifts, with instant rollback by shifting back. **Lambda** functions use **canary** through aliases: **5 % for 10 minutes**, then 100 %, with automatic rollback on alarms. **Queue workers** use **rolling** updates, replacing a few tasks at a time while healthy capacity stays available.

```mermaid
flowchart TB
    subgraph Rolling["Rolling - queue workers"]
        R1["v1 v1 v1 v1"] --> R2["v2 v2 v1 v1"] --> R3["v2 v2 v2 v2"]
    end
    subgraph BlueGreen["Blue-green - ECS APIs"]
        Blue["Blue v1<br/>100 % traffic"] -->|"test green, then switch"| Green["Green v2<br/>100 % traffic"]
        Green -.->|"rollback = switch back"| Blue
    end
    subgraph Canary["Canary - Lambda"]
        C1["5 % to v2<br/>for 10 min"] -->|"alarms quiet"| C2["100 % to v2"]
        C1 -.->|"alarm fires"| C3["Auto rollback to v1"]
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
    class R1,R2 compute
    class R3 good
    class Blue network
    class Green good
    class C1 client
    class C2 good
    class C3 bad
    style Rolling fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
    style BlueGreen fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Canary fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px,stroke-dasharray:6 4
```

**Alternatives considered.**

| Option | Pros | Cons |
|---|---|---|
| **Per-workload strategy** (chosen) | Safest native mechanism for each runtime | Three pipelines to template |
| Rolling everywhere | One mechanism; no extra capacity | Slow rollback; mixed versions serve users during the rollout |
| Blue/green everywhere | Instant rollback | Double capacity during deploys; overkill for queue workers |
| Big-bang replace | Simple | Downtime and no safety net |

**Consequences.** ➕ NFR-AVAIL-07 (no SLO breach from a release) is achievable. ➖ Database schema changes must be **backward-compatible** (expand → migrate → contract) so that blue and green can run against the same data.

**Related:** ADR-007, ADR-019, [doc 13](13-deployment-and-infrastructure.md).

---

## 7. How to add a new ADR

1. Copy the template: **Status · Date · Context · Decision · Alternatives considered · Consequences · Related**.
2. Number it sequentially (`ADR-022`, …). ADRs are never deleted. A replaced decision is marked **Superseded by ADR-0xx**.
3. Add it to the index table above and to the [canonical reference](_canonical-reference.md#10-architecture-decision-records-index).
4. Get review from at least one engineer outside the owning team.

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md): the one-line summary of every decision
- [02-hld-high-level-design.md](02-hld-high-level-design.md): architecture these decisions shape
- [03-lld-low-level-design.md](03-lld-low-level-design.md): implementation detail (ID generation, idempotency, outbox relay)
- [13-deployment-and-infrastructure.md](13-deployment-and-infrastructure.md): deployment and DR mechanics
- [14-non-functional-requirements.md](14-non-functional-requirements.md): targets these decisions are judged against
- [17-resilience-and-scaling-patterns.md](17-resilience-and-scaling-patterns.md): patterns referenced by several ADRs
