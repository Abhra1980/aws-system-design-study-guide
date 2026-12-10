# Chapter 3 · Scaling Up vs Scaling Out

**Part 1 — Foundations** · ⏱️ ~8 min read

> [!NOTE]
> **In one line:** You can make a system handle more work by giving one machine more power (**vertical scaling**, "scaling up") or by adding more machines that share the work (**horizontal scaling**, "scaling out") — and modern systems mostly rely on the second.

## The big idea

Sooner or later every successful application needs more capacity. There are only two fundamental ways to get it:

1. **Vertical scaling (scale up):** replace your server with a bigger one — more CPU, more memory, faster disk.
2. **Horizontal scaling (scale out):** keep your servers the same size but run **more of them**, and split incoming requests between them.

Vertical scaling is simple: no code changes, just a bigger box. But it has a **ceiling** (even the largest machine has a limit), it gets **expensive** quickly, resizing usually means a short **restart**, and you still have **one machine** whose failure takes everything down.

Horizontal scaling has almost no ceiling and gives you redundancy for free — if one of five servers dies, four keep working. The price is that you must now think about **how requests are shared** (a load balancer), **where shared data lives** (not on any one server's disk) and whether your **application design** allows any server to handle any request.

## Real-life analogy

> [!TIP]
> **A delivery business.** Scaling *up* is replacing your van with a bigger truck. It is easy — one vehicle, one driver — until you need something bigger than the biggest truck ever made, and if that truck breaks down, nothing gets delivered. Scaling *out* is running a fleet of ten vans. You need a dispatcher to assign parcels (a load balancer) and a shared warehouse every van can load from (shared storage), but one broken van barely matters and you can always buy more vans.

## How it works

### Scaling up: one machine grows

```mermaid
flowchart LR
    Small["Small server<br/>2 vCPU · 4 GiB"] ==>|"upgrade"| Medium["Medium server<br/>8 vCPU · 32 GiB"]
    Medium ==>|"upgrade"| Large["Large server<br/>64 vCPU · 256 GiB"]
    Large ==>|"upgrade?"| Ceiling["Hardware ceiling<br/>no bigger box exists<br/>cost rises steeply"]
    Users["All users"] --> Large
    class Small,Medium,Large compute
    class Ceiling bad
    class Users client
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

### Scaling out: more machines share the load

```mermaid
flowchart LR
    Users["Users"] --> Lb["Load balancer<br/>shares requests"]
    Lb --> S1["Server 1"]
    Lb --> S2["Server 2"]
    Lb --> S3["Server 3"]
    Lb --> S4["Server 4"]
    Lb --> S5["Server 5"]
    Lb -.->|"add more any time"| S6["Server 6 ..."]
    S1 --> Shared["Shared database<br/>and shared session store"]
    S2 --> Shared
    S3 --> Shared
    S4 --> Shared
    S5 --> Shared
    class Users client
    class Lb network
    class S1,S2,S3,S4,S5 compute
    class S6 good
    class Shared data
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

### What scaling out quietly demands

Adding servers is only half the job. Four things must be true for horizontal scaling to work:

```mermaid
flowchart TB
    Goal["Horizontal scaling works when..."]
    Goal --> Q1["1. Traffic is shared<br/>a load balancer spreads requests"]
    Goal --> Q2["2. Servers are stateless<br/>no user data kept only in one server's memory"]
    Goal --> Q3["3. Files are shared<br/>uploads go to S3, not local disk"]
    Goal --> Q4["4. The database can keep up<br/>caching, read copies, partitioning"]
    Q1 --> Lb["Chapter 6<br/>Load balancers"]
    Q2 --> Sess["Chapter 22<br/>Stateless design"]
    Q3 --> S3["Chapter 9<br/>Storage"]
    Q4 --> Db["Chapters 10, 11, 23<br/>Databases and caching"]
    class Goal client
    class Q1 network
    class Q2 compute
    class Q3 storage
    class Q4 data
    class Lb,Sess,S3,Db good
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

Why does **statelessness** matter so much? Imagine a user logs in and server 2 remembers "this person is logged in" only in its own memory. Their next click lands on server 4, which has never heard of them — so they are logged out. The fix is to keep that information somewhere every server can reach (a shared cache such as Redis) or inside a signed token the user carries with each request (such as a JWT, a JSON Web Token).

## On AWS

| | Vertical scaling (up) | Horizontal scaling (out) |
|---|---|---|
| How on AWS | Change the EC2 instance type (for example `t3.medium` → `m7g.2xlarge`) or the RDS instance class | Add instances with an **Auto Scaling group**, more ECS tasks, more Lambda concurrency |
| Downtime | Usually a stop/start for EC2 (seconds to minutes) | None — new capacity joins behind the load balancer |
| Upper limit | The largest instance size available | Practically limited by budget and by the database |
| Failure impact | One machine = single point of failure | Losing one of many barely matters |
| Code changes | None | App must be stateless; shared storage and sessions |
| Cost curve | Bigger sizes cost more per unit of power at the top end | Many small units; pay only for what runs |
| Typical use | Databases early on, legacy apps, quick fixes | Web servers, APIs, workers, containers |

On AWS, the largest EC2 instances offer hundreds of virtual CPUs and terabytes of memory — impressive, but still a fixed limit and a very large bill. Databases are the classic exception: relational databases are often scaled up first because spreading one database across many machines is hard (see sharding in [Chapter 23](23-indexing-sharding-cap.md)).

## Worked example

**PicShare's API** grows over its first year:

1. **Month 1 — one `t3.medium` (2 vCPU, 4 GiB).** Fine for the beta with a few thousand users.
2. **Month 3 — scale up to `m7g.xlarge` (4 vCPU, 16 GiB).** Quick win, two minutes of downtime during a quiet hour.
3. **Month 6 — the bigger box is at 80 % CPU every evening.** Scaling up again is pricey and still a single point of failure. The team moves to **horizontal scaling**: the API runs as containers on ECS Fargate behind an Application Load Balancer, with a minimum of **3 tasks (one per AZ)** and room to grow to 30.
4. To make this work they fix two "stateful" habits: login sessions move into **JWT tokens issued by Amazon Cognito**, and uploaded photos go to **S3** instead of the server's local disk.
5. Now the evening peak simply adds tasks; at 3 am it shrinks back to 3. A crashed task is replaced automatically and users never notice.

## Common mistakes

> [!WARNING]
> - **Scaling out a stateful app.** Users get randomly logged out or lose their cart because data lived in one server's memory.
> - **Saving uploads to local disk.** The file exists on one server only; the next request lands elsewhere and the image is "missing".
> - **Forgetting the database.** Ten app servers can easily overwhelm one database. Scaling the app tier often moves the bottleneck downstream.
> - **Running a single big instance in production** and calling it "highly available". One machine is one failure away from an outage.
> - **Using sticky sessions as a permanent crutch.** Pinning a user to one server hides statefulness instead of fixing it.

## 🎯 Interview tip

Never answer "how would you scale this?" with only "add more servers". Say: "I'd scale the **stateless** app tier horizontally behind a load balancer with auto scaling, move sessions into tokens or Redis, put files in S3, and then protect the **database** — first with caching and read replicas, and only later with partitioning." That shows you know scaling has a ripple effect.

## Key takeaways

> [!IMPORTANT]
> - **Scale up** = bigger machine; simple but limited, costly at the top and a single point of failure.
> - **Scale out** = more machines; nearly unlimited and resilient, but needs load balancing and shared state.
> - Stateless servers are the secret ingredient of horizontal scaling.
> - Databases are usually the hardest part to scale out — protect them with caching and replicas first.
> - Most real systems use **both**: scale the app tier out, scale the database up (and then out, carefully).

## Quick check

**1. Name two drawbacks of vertical scaling.**

<details><summary>Answer</summary>

Any two of: there is a hard upper limit on machine size; large instances become expensive; resizing usually requires a restart (brief downtime); the single machine remains a single point of failure.

</details>

**2. After moving to five servers, users complain they are randomly logged out. What is the likely cause and fix?**

<details><summary>Answer</summary>

The login session is stored in one server's memory, so requests that land on other servers do not recognise the user. Fix it by making the app stateless: store sessions in a shared store such as ElastiCache for Redis, or use signed tokens (JWTs) that every server can verify.

</details>

**3. Why is the database often scaled vertically even in horizontally scaled systems?**

<details><summary>Answer</summary>

Because splitting one relational database across many machines (sharding) adds a lot of complexity. Scaling the database up, adding caching and adding read replicas are simpler first steps; sharding comes later if really needed.

</details>

---
[← Previous: The Four Pillars](02-four-pillars.md) · [Contents](README.md) · [Next: Compute with Amazon EC2 →](04-compute-ec2.md)
