# 01 — Vision and Scope

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

---

## Contents

1. [Vision statement](#1-vision-statement)
2. [Why this package exists](#2-why-this-package-exists)
3. [Scope](#3-scope)
4. [The four products and why each was chosen](#4-the-four-products-and-why-each-was-chosen)
5. [Who reads this package](#5-who-reads-this-package)
6. [Product personas](#6-product-personas)
7. [Key use cases](#7-key-use-cases)
8. [Context: how everything fits together](#8-context-how-everything-fits-together)
9. [Guiding design principles](#9-guiding-design-principles)
10. [Assumptions and constraints](#10-assumptions-and-constraints)
11. [Success criteria for the package](#11-success-criteria-for-the-package)
12. [Glossary](#glossary)

---

## 1. Vision statement

> **Help anyone, from a first-year student to a working engineer, *think* like a cloud architect: understand a problem first, choose AWS building blocks for clear reasons, and explain what happens when things grow or break.**

This package designs four products that everyone already uses, so the *problems* feel familiar and the *solutions* become memorable. Each design starts small and grows, and every choice is justified in plain English.

---

## 2. Why this package exists

| What usually happens | What this package does instead |
|---|---|
| Services are learned one by one, in isolation | Services are introduced **when a problem needs them** |
| Diagrams are memorised | Every box in a diagram answers "**why is this here?**" |
| Designs show only the happy path | Every design covers **failure, scale, security and cost** |
| Interview answers sound rehearsed | Trade-offs are written down as **decision records** you can reason about |
| Theory never meets code | The first product ships as a **working MVP** |

> [!TIP]
> **Real-life analogy:** learning cloud services from a list is like learning to cook by reading the labels in a supermarket. This package hands you four recipes and explains why each ingredient is in the pot.

---

## 3. Scope

```mermaid
mindmap
  root((Package scope))
    Foundations
      Four pillars
      Scaling up versus out
      Stateless design
    AWS building blocks
      Compute
      Storage
      Databases
      Caching
      Messaging
      Networking
      Security
      Observability
    Real designs
      LinkLite
      PicShare
      ChatPulse
      ShopStack
    Advanced topics
      Sharding and CAP
      Resilience patterns
      Disaster recovery
      Cost optimisation
      Deployment strategies
    Deliverables
      Study guide
      Docs package
      PDF and slides
      LinkLite MVP
```

### 3.1 In scope

| Area | Included |
|---|---|
| Fundamentals | Scalability, availability, reliability, performance; vertical vs horizontal scaling; stateless vs stateful; monolith vs microservices |
| AWS compute | EC2, Auto Scaling groups, ALB/NLB/GWLB, ECS, EKS, Fargate, Lambda |
| AWS data | S3, EBS, EFS, RDS (Multi-AZ, read replicas), DynamoDB, ElastiCache, OpenSearch |
| AWS integration | SQS (standard, FIFO, DLQ), SNS, EventBridge, API Gateway (REST and WebSocket) |
| AWS edge and network | Route 53, CloudFront, VPC, subnets, NAT gateways, security groups, VPC endpoints |
| AWS security | IAM, roles, OIDC, Secrets Manager, Parameter Store, KMS, WAF, Shield, ACM, Cognito |
| Operations | CloudWatch, X-Ray, OpenTelemetry, SLI/SLO/SLA, DR (RTO/RPO), cost optimisation, deployments |
| Designs | Four complete product designs: requirements, HLD, LLD, data, APIs, flows, decisions |
| Code | A working LinkLite MVP |

### 3.2 Out of scope

| Area | Reason |
|---|---|
| Native mobile app code | The package designs the back end and the API contracts |
| Machine-learning model building | Recommendations use a managed endpoint; model quality is a separate discipline |
| Multi-cloud or on-premises | One cloud is enough to learn the principles |
| Exact pricing | Prices change; the package teaches *cost levers*, not price lists |
| Compliance certification (PCI-DSS, SOC 2) | Practices are aligned but certification is an organisational process |
| Multitenancy and tenant isolation | None of the four products is a multi-tenant SaaS platform |

---

## 4. The four products and why each was chosen

| Product | Think of it like… | Why it was chosen | The "aha" moment it teaches |
|---|---|---|---|
| **LinkLite** | a URL shortener | The simplest product that still has real scale (12,000 redirects/s peak) | Most systems are **read-heavy**: cache the hot data and the database relaxes |
| **PicShare** | a photo-sharing app | Big files plus a social graph | **Never** put files in a database; do slow work in the **background**; celebrities break naive feeds |
| **ChatPulse** | a messaging app | Real-time, two-way communication | Some apps need a **connection that stays open**; "delivered" and "stored" are different promises |
| **ShopStack** | an online store | Money, stock and many services | **Idempotency**, **atomic updates** and **events** keep money and stock correct when parts fail |

Together they cover almost every AWS building block a system-design interview or a real project will need.

---

## 5. Who reads this package

| Audience | What they want | Where to start |
|---|---|---|
| **Learner** (student, career-switcher) | Understand the basics without jargon | Study guide Parts 1–2, then this document's [glossary](#glossary) |
| **Interview candidate** (cloud, DevOps, SRE, backend, solutions architect) | Structured answers and trade-offs | Study guide Parts 3–5, [02 HLD](02-hld-high-level-design.md), [16 ADRs](16-architecture-decision-records.md) |
| **Builder** (engineer, tech lead) | Something they can implement | [Canonical reference](_canonical-reference.md), [PRD](PRD.md), [03 LLD](03-lld-low-level-design.md), MVP code |
| **Reviewer** (architect, manager) | Confidence that the designs are sound | [02 HLD](02-hld-high-level-design.md), [14 NFRs](14-non-functional-requirements.md), [11 Security](11-security-architecture.md) |

---

## 6. Product personas

| Persona | Product | Goals | Pain points | What the design must guarantee |
|---|---|---|---|---|
| **Meera — campaign marketer** | LinkLite | Short, trustworthy links; know which channel drives clicks | Long links break in SMS; no channel-level numbers | Fast redirects, accurate daily stats, custom aliases |
| **Arjun — everyday creator** | PicShare | Post photos quickly; see friends' posts | Uploads fail on weak networks; slow feeds | Direct-to-S3 uploads, CDN delivery, fast feed |
| **Zoya — influencer (2 M followers)** | PicShare | Every post reaches fans quickly | Posting to huge audiences is slow on naive systems | Hybrid fan-out that never writes millions of rows per post |
| **Kabir — family chatter** | ChatPulse | Messages arrive instantly and are never lost | Missed messages after being offline; duplicates | Store-before-ack, offline sync, de-duplication |
| **Ananya — online shopper** | ShopStack | Find products fast; pay once; get what she paid for | Double charges; "sold out" after paying | Idempotent orders, no overselling, verified payments |
| **Dev — on-call engineer** | All | Calm nights and quick diagnosis | Noisy alerts, no tracing, risky releases | SLO alerts, end-to-end tracing, safe deployments |

```mermaid
flowchart LR
    Meera["Meera<br/>campaign marketer"]
    Arjun["Arjun<br/>everyday creator"]
    Zoya["Zoya<br/>influencer"]
    Kabir["Kabir<br/>family chatter"]
    Ananya["Ananya<br/>online shopper"]
    Dev["Dev<br/>on-call engineer"]

    LL["LinkLite"]
    PS["PicShare"]
    CP["ChatPulse"]
    SS["ShopStack"]
    Obs["CloudWatch + X-Ray<br/>dashboards and alarms"]

    Meera -->|"shortens links,<br/>reads stats"| LL
    Arjun -->|"uploads, scrolls feed"| PS
    Zoya -->|"posts to 2 M fans"| PS
    Kabir -->|"chats in real time"| CP
    Ananya -->|"searches, buys"| SS
    Dev -->|"operates"| Obs
    Obs -.-> LL
    Obs -.-> PS
    Obs -.-> CP
    Obs -.-> SS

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

    class Meera,Arjun,Zoya,Kabir,Ananya,Dev client
    class LL,PS,CP,SS compute
    class Obs observe
```

---

## 7. Key use cases

| ID | Use case | Product | Primary persona | Why it is architecturally interesting |
|---|---|---|---|---|
| UC-01 | Shorten a URL (generated code or custom alias) | LinkLite | Meera | Unique ID generation without collisions |
| UC-02 | Follow a short link | LinkLite | Any visitor | 100 : 1 read/write ratio, cache-aside, async click counting |
| UC-03 | View click statistics | LinkLite | Meera | Aggregating events off the hot path |
| UC-04 | Upload a photo | PicShare | Arjun | Pre-signed URLs, S3 events, background resizing |
| UC-05 | Publish a post to followers | PicShare | Zoya | Push vs pull fan-out, celebrity problem |
| UC-06 | Scroll the home feed | PicShare | Arjun | Merging pushed and pulled posts, caching, cursors |
| UC-07 | Send a message to an online friend | ChatPulse | Kabir | WebSockets, connection registry, sub-second delivery |
| UC-08 | Receive messages after being offline | ChatPulse | Kabir | Store-and-forward, push notifications, sync |
| UC-09 | Search the catalogue | ShopStack | Ananya | Search engine vs database, relevance, filters |
| UC-10 | Place an order and pay | ShopStack | Ananya | Idempotency, outbox, events, payment webhooks |
| UC-11 | Buy the last item during a flash sale | ShopStack | Ananya | Atomic conditional updates, no overselling |
| UC-12 | Recover from a region outage | All | Dev | RTO/RPO-driven DR strategies |

---

## 8. Context: how everything fits together

The package has three layers. **Learning material** explains the ideas. **Design documents** apply them to the four products. **Running code** proves the first design works.

```mermaid
flowchart TB
    Reader["Reader<br/>learner, candidate, builder"]

    subgraph Learn["Learn"]
        Guide["Study guide<br/>30 chapters"]
        PDF["PDF edition"]
        Deck["Slide deck"]
    end

    subgraph Design["Design"]
        Canon["Canonical reference"]
        PRD["PRD"]
        HLD["02 HLD"]
        LLD["03 LLD"]
        Deep["04 to 17<br/>data, APIs, flows,<br/>security, ops, ADRs"]
    end

    subgraph Build["Build"]
        MVP["LinkLite MVP<br/>Node.js"]
        AWSDeploy["AWS deployment<br/>API Gateway + Lambda<br/>+ DynamoDB"]
    end

    Reader --> Guide
    Guide --> PDF
    Guide --> Deck
    Guide --> PRD
    Canon --> PRD
    Canon --> HLD
    PRD --> HLD --> LLD --> Deep
    LLD --> MVP --> AWSDeploy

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

    class Reader client
    class Guide,PDF,Deck edge
    class Canon,PRD,HLD,LLD,Deep data
    class MVP,AWSDeploy compute

    style Learn fill:#F5F3FF,stroke:#6D28D9,stroke-width:2px,stroke-dasharray:6 4
    style Design fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style Build fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
```

---

## 9. Guiding design principles

These principles appear again and again across the four designs. When two options look equally good, the principles break the tie.

```mermaid
flowchart LR
    P1["1 Understand the problem<br/>before picking services"]
    P2["2 Start simple,<br/>scale out later"]
    P3["3 Prefer managed services"]
    P4["4 Keep app servers stateless"]
    P5["5 Design for failure"]
    P6["6 Do slow work<br/>asynchronously"]
    P7["7 Least privilege<br/>everywhere"]
    P8["8 Measure everything"]
    P9["9 Pay only for what<br/>you use"]

    P1 --> P2 --> P3 --> P4 --> P5
    P5 --> P6 --> P7 --> P8 --> P9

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

    class P1 client
    class P2 good
    class P3 edge
    class P4 compute
    class P5 bad
    class P6 messaging
    class P7 security
    class P8 observe
    class P9 data
```

| # | Principle | In plain English | Where you see it |
|---|---|---|---|
| 1 | Understand the problem first | Count users, reads, writes and data size before drawing boxes | Capacity estimates in every HLD section |
| 2 | Start simple, scale out | Begin with the smallest design that works; add pieces when numbers demand it | LinkLite MVP → multi-region |
| 3 | Prefer managed services | Let AWS run the undifferentiated work (patching, backups, failover) | RDS, DynamoDB, Fargate, Lambda |
| 4 | Stateless app servers | Any server can handle any request; state lives in shared stores | Cognito JWTs, Redis, ADR-003 |
| 5 | Design for failure | Assume every component will fail; limit the blast radius | Multi-AZ, DLQs, circuit breakers |
| 6 | Asynchronous slow work | Answer the user fast; finish heavy work in the background | Image resizing, fan-out, order workflow |
| 7 | Least privilege | Every person and program gets only the permissions it needs | IAM roles, OIDC, SG chaining |
| 8 | Measure everything | Metrics, logs and traces tell you what broke and where | CloudWatch, X-Ray, SLOs |
| 9 | Pay for what you use | Scale with demand and switch off what is idle | Autoscaling, Lambda, S3 lifecycle |

---

## 10. Assumptions and constraints

### 10.1 Assumptions

| ID | Assumption |
|---|---|
| A-1 | Traffic figures in the canonical reference are realistic planning numbers, not measurements. |
| A-2 | Most users are in South Asia, so Mumbai (`ap-south-1`) is the primary region; global users are served through CloudFront edge locations. |
| A-3 | Mobile and web clients exist and follow the API contracts in [06](06-api-specification.md). |
| A-4 | A third-party payment provider handles card data, so ShopStack never stores card numbers. |
| A-5 | The team is comfortable with containers but not with running Kubernetes control planes, so ECS Fargate is preferred over EKS. |
| A-6 | Peak traffic is about 10× the daily average (5–10× for chat, up to 50× for ShopStack sale events on order placement). |

### 10.2 Constraints

| ID | Constraint | Consequence |
|---|---|---|
| C-1 | AWS is the only cloud provider | Designs use AWS-native services |
| C-2 | No long-lived credentials anywhere | IAM roles and OIDC federation only |
| C-3 | Every environment is built from Terraform | No manual changes in `prod` |
| C-4 | Personal data stays in the primary and DR regions only | No other regions store user data |
| C-5 | API Gateway WebSocket connections last at most 2 hours and close after 10 minutes idle | ChatPulse clients send heartbeats and reconnect gracefully |
| C-6 | Money is stored as integers in minor units | No floating-point rounding errors |

---

## 11. Success criteria for the package

| Criterion | How we know |
|---|---|
| A beginner can explain the four pillars and scaling out after Part 1 of the study guide | Self-quiz in study guide chapter 30 |
| A candidate can whiteboard any of the four products in 45 minutes, including failure cases | Practice using the 4-week plan |
| An engineer can implement LinkLite from the docs alone | The MVP was built from [03 LLD](03-lld-low-level-design.md) and the canonical reference |
| Every design choice is traceable to a reason | Each major choice links to an ADR |

---

## Glossary

Plain-English definitions of the terms used across the package, in alphabetical order.

| Term | Plain-English meaning |
|---|---|
| **Active-active** | Two or more regions serve real traffic at the same time; if one fails, the others carry on. |
| **ALB (Application Load Balancer)** | A traffic director for web requests that can route by URL path or host name, e.g. `/api/orders` to the order service. |
| **API Gateway** | AWS's managed "front door" for APIs: handles authentication, throttling, validation and routing to your code. |
| **Auto Scaling group (ASG)** | A rule set that adds servers when busy and removes them when quiet, within a minimum and maximum. |
| **Availability** | The share of time a system is usable. 99.9 % allows about 43 minutes of downtime a month. |
| **Availability Zone (AZ)** | One or more separate data centres inside a region, with independent power and networking. |
| **Base62** | Writing numbers with 62 symbols (0–9, a–z, A–Z) so they become short text codes like `aZ3kQ9x`. |
| **Blue/green deployment** | Run the old (blue) and new (green) versions side by side, then switch traffic to green in one step, with an instant way back. |
| **Cache** | A small, very fast store that keeps copies of popular data so the database is asked less often. |
| **Cache hit / miss** | A hit means the answer was already in the cache; a miss means we had to fetch it from the database. |
| **Cache invalidation** | Removing or updating a cached copy when the original data changes, so nobody sees stale data for long. |
| **Cache stampede** | Many requests try to rebuild the same expired cache entry at once and overwhelm the database. |
| **Canary deployment** | Send a small slice of traffic (e.g. 5 %) to a new version first and widen it only if metrics stay healthy. |
| **CAP theorem** | During a network split, a distributed system must choose between staying consistent and staying available. |
| **CDN (Content Delivery Network)** | Servers around the world that keep copies of content close to users; CloudFront is AWS's CDN. |
| **Circuit breaker** | A safety switch that stops calling a failing service for a while, then tests it carefully before resuming. |
| **CloudWatch** | AWS's service for metrics, logs, dashboards and alarms. |
| **Cognito** | AWS's managed sign-up and sign-in service that issues JWT tokens. |
| **Container** | A packaged app with everything it needs to run, so it behaves the same everywhere. |
| **Cursor pagination** | Fetching the next page with a bookmark ("after this item") instead of page numbers; stable even when new items arrive. |
| **DLQ (Dead-Letter Queue)** | A side queue for messages that failed processing several times, so they can be inspected instead of lost. |
| **Durability** | How unlikely it is that stored data is ever lost. Different from availability (whether you can reach it right now). |
| **DynamoDB** | AWS's managed NoSQL key-value and document database with predictable, fast access at any scale. |
| **EBS (Elastic Block Store)** | A virtual hard disk attached to one EC2 instance. |
| **EC2 (Elastic Compute Cloud)** | Virtual servers you rent by the second. |
| **ECS / EKS** | AWS services that run and manage containers; ECS is AWS's own orchestrator, EKS is managed Kubernetes. |
| **EFS (Elastic File System)** | A shared network drive many servers can use at once. |
| **ElastiCache** | AWS's managed Redis or Memcached in-memory cache. |
| **Error budget** | The amount of unreliability an SLO allows (e.g. 0.05 % of requests); spending it all pauses risky releases. |
| **EventBridge** | AWS's event bus that routes events to targets using rules. |
| **Fan-out on write (push)** | When someone posts, copy a reference into every follower's feed immediately. Fast reads, expensive writes. |
| **Fan-out on read (pull)** | Build the feed when the user opens it by fetching recent posts from the people they follow. Cheap writes, slower reads. |
| **Fargate** | Runs containers without you managing any servers. |
| **Horizontal scaling (scale out)** | Adding more machines to share the work. |
| **Hot partition** | One slice of a database receiving far more traffic than the rest, usually because of a poor partition key. |
| **IAM (Identity and Access Management)** | Decides who or what can do which actions on which AWS resources. |
| **Idempotency** | Doing the same request twice has the same effect as doing it once, e.g. a retried payment charges only once. |
| **Index (database)** | A lookup structure that finds rows without scanning the whole table, like the index at the back of a book. |
| **JWT (JSON Web Token)** | A signed token that proves who a user is, so any server can verify it without a session lookup. |
| **KMS (Key Management Service)** | AWS's service for creating and controlling encryption keys. |
| **Lambda** | Runs your function when an event happens; you pay per request and per millisecond, with no servers to manage. |
| **Latency** | How long one request takes. p95 = 95 % of requests are at least this fast. |
| **Least privilege** | Give every user or program only the permissions it truly needs. |
| **Load balancer** | Spreads incoming traffic across many healthy servers and skips unhealthy ones. |
| **Microservices** | Splitting an app into small services that each own one business capability and can be deployed independently. |
| **Monolith** | One application deployed as a single unit. Simpler at first, harder to scale teams later. |
| **Multi-AZ** | Keeping a synchronous standby copy of a database in another AZ for automatic failover. |
| **NAT gateway** | Lets servers in private subnets reach the internet (for updates or APIs) without being reachable from it. |
| **NLB (Network Load Balancer)** | A very fast load balancer for TCP/UDP traffic with static IPs. |
| **Observability** | Being able to understand what a system is doing from its metrics, logs and traces. |
| **OIDC (OpenID Connect)** | A standard that lets, for example, GitHub Actions prove its identity to AWS and get short-lived credentials. |
| **OpenSearch** | AWS's managed search engine for full-text search, filtering and ranking. |
| **Outbox pattern** | Save the business change and the event to publish in one database transaction, then publish the event separately, so events are never lost. |
| **Partition key** | The attribute DynamoDB uses to decide where an item lives; a good one spreads traffic evenly. |
| **Pilot light** | DR strategy keeping only the critical core (data replication) running in the second region; the rest starts on demand. |
| **Pre-signed URL** | A temporary, signed link that lets a client upload or download one specific S3 object without AWS credentials. |
| **RDS (Relational Database Service)** | AWS-managed SQL databases (PostgreSQL, MySQL, MariaDB, Oracle, SQL Server). |
| **Rate limiting** | Capping how many requests a client can make in a time window. |
| **Read replica** | A read-only copy of a database that takes read traffic off the primary; may lag slightly behind. |
| **Region** | A geographic area (e.g. Mumbai) containing several Availability Zones. |
| **Reliability** | The system does the right thing consistently, without losing or corrupting data. |
| **Rolling deployment** | Replace servers with the new version a few at a time while the rest keep serving. |
| **Route 53** | AWS's DNS service; turns names into addresses and can route by latency, weight, health or location. |
| **RPO (Recovery Point Objective)** | The maximum data loss you can accept, measured in time (e.g. 5 minutes). |
| **RTO (Recovery Time Objective)** | The maximum downtime you can accept before service is restored (e.g. 30 minutes). |
| **S3 (Simple Storage Service)** | Object storage for files of any size, designed for eleven nines (99.999999999 %) durability. |
| **Scalability** | The ability to handle more work by adding resources. |
| **Security group** | A virtual firewall around a resource that says which traffic may come in. |
| **Serverless** | You write code or configure services; AWS runs, scales and patches the servers. |
| **Sharding** | Splitting one big dataset across several databases by a shard key, so each holds a part. |
| **SLI / SLO / SLA** | **Indicator** (what we measure), **Objective** (the target we aim for) and **Agreement** (the promise made to customers, often with penalties). |
| **SNS (Simple Notification Service)** | Publish once, deliver to many subscribers (queues, functions, email, mobile push). |
| **SQS (Simple Queue Service)** | A managed message queue that lets one part of a system hand work to another without waiting. |
| **Stateless** | A server keeps nothing about a user between requests, so any server can handle any request. |
| **Subnet** | A smaller slice of a VPC's IP range that lives in one Availability Zone; public or private. |
| **Throughput** | How much work a system completes per second. |
| **Token bucket** | A rate-limiting method: tokens refill at a steady rate and each request spends one. |
| **TTL (Time To Live)** | How long cached or stored data stays valid before it expires automatically. |
| **ULID** | A unique ID that also sorts by creation time, handy for messages and posts. |
| **Vertical scaling (scale up)** | Making one machine bigger (more CPU and memory). Simple, but limited and pricier. |
| **VPC (Virtual Private Cloud)** | Your own private, isolated network inside AWS. |
| **WAF (Web Application Firewall)** | Filters malicious web requests such as SQL injection or floods before they reach your app. |
| **Warm standby** | DR strategy keeping a smaller, fully working copy in the second region that is scaled up during a disaster. |
| **WebSocket** | A connection that stays open so server and client can both send messages at any time. |

---

## Related documents

- [00-index.md](00-index.md): package index
- [_canonical-reference.md](_canonical-reference.md): names, numbers and decisions
- [PRD.md](PRD.md): requirements, user stories and KPIs
- [02-hld-high-level-design.md](02-hld-high-level-design.md): architecture of each product
- [14-non-functional-requirements.md](14-non-functional-requirements.md): quality targets in detail
- [../study-guide/README.md](../study-guide/README.md): the plain-English study guide
