# Chapter 2 · The Four Pillars: Scalability, Availability, Reliability, Performance

**Part 1 — Foundations** · ⏱️ ~8 min read

> [!NOTE]
> **In one line:** A good system can grow (**scalability**), stays reachable (**availability**), gives correct results without losing data (**reliability**) and responds quickly (**performance**) — all on a foundation of security and sensible cost.

## The big idea

When engineers judge a design, they keep coming back to four qualities. Learn them by heart, because almost every design decision you will ever make improves one of them — and often weakens another.

| Pillar | The question it answers | Everyday wording |
|---|---|---|
| **Scalability** | Can it handle more work by adding more resources? | "Will it cope if ten times more people show up?" |
| **Availability** | Is it reachable when users need it? | "Is it open right now?" |
| **Reliability** | Does it do the right thing, every time, without losing or corrupting data? | "Did I get exactly what I asked for?" |
| **Performance** | How fast and efficiently does it respond? | "Why is this spinner still spinning?" |

Two more qualities sit underneath all four like a foundation: **security** (only the right people can see and change things) and **cost** (the system is affordable to run). A design that is fast and always online but leaks customer data, or costs more than the business earns, is still a bad design.

## Real-life analogy

> [!TIP]
> **Think of a popular restaurant.**
> - **Scalability:** it can serve a 500-guest wedding by bringing in more cooks and tables, not just its usual 50 diners.
> - **Availability:** when you arrive at 8 pm, the doors are open — even if one chef called in sick.
> - **Reliability:** you get the dish you ordered, the bill is correct, and your table booking was not "forgotten".
> - **Performance:** your food arrives in 10 minutes, not 60.
> - **Foundation:** the kitchen is hygienic and locked to outsiders (security) and the owner is not losing money on every plate (cost).

## How it works

The pillars hold up the roof — a great experience for users. Remove one and the roof sags.

```mermaid
flowchart TB
    Roof["Happy users<br/>fast, correct, always there"]
    Roof --- Scal["SCALABILITY<br/>grows with demand"]
    Roof --- Avail["AVAILABILITY<br/>reachable when needed"]
    Roof --- Rel["RELIABILITY<br/>correct and no data loss"]
    Roof --- Perf["PERFORMANCE<br/>quick responses"]
    Scal --- Base["Foundation: SECURITY and COST awareness"]
    Avail --- Base
    Rel --- Base
    Perf --- Base
    class Roof client
    class Scal compute
    class Avail network
    class Rel data
    class Perf cache
    class Base security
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

### Scalability — growing without rebuilding

If 1,000 people use your app today and 1 lakh (100,000) people use it tomorrow, a scalable architecture handles the jump by **adding resources** — more servers, more database capacity — rather than by rewriting the code. [Chapter 3](03-scaling-up-vs-out.md) explains the two ways to add resources.

### Availability — being there when called

Availability is usually written as a percentage of time the system is usable. Each extra "nine" is dramatically harder to achieve:

| Availability | Downtime allowed per year | Per month (approx.) |
|---|---|---|
| 99 % ("two nines") | 3.65 days | 7.3 hours |
| 99.9 % ("three nines") | 8.8 hours | 44 minutes |
| 99.95 % | 4.4 hours | 22 minutes |
| 99.99 % ("four nines") | 53 minutes | 4.4 minutes |
| 99.999 % ("five nines") | 5.3 minutes | 26 seconds |

The main trick is **redundancy**: never have just one of anything important. If one app server dies, a healthy one should take over its requests.

### Reliability — correct, every time

Reliability means the system behaves correctly and consistently and **does not lose or corrupt important data**, even when a component fails. When a ShopStack customer places an order, that order must be saved correctly even if the email service is down at that moment.

Availability and reliability are cousins, but not twins:

```mermaid
flowchart LR
    subgraph Bad["Available but NOT reliable"]
        direction TB
        B1["Site loads instantly"] --> B2["Shows wrong account balance"]
        B2 --> B3["Order silently lost"]
    end
    subgraph Good["Available AND reliable"]
        direction TB
        G1["Site loads instantly"] --> G2["Shows correct balance"]
        G2 --> G3["Order saved and confirmed"]
    end
    class B1,B2,B3 bad
    class G1,G2,G3 good
    style Bad fill:#FFF1F2,stroke:#BE123C,stroke-width:2px,stroke-dasharray:6 4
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

### Performance — speed and efficiency

Performance is about how quickly and efficiently the system answers. Nobody should wait 10 seconds for a product page. Two words to know:

- **Latency** — how long *one* request takes (for example, 120 milliseconds).
- **Throughput** — how *many* requests the system handles per second.

Engineers rarely quote the average latency, because averages hide pain. They use **percentiles**: **p50** is the typical user's experience, **p95** means 95 % of requests were faster than this number, and **p99** captures the unlucky 1 in 100. A p99 of 2 seconds means one in every hundred users waits at least that long — at 1 million requests a day, that is 10,000 frustrated people.

## On AWS

AWS has its own checklist called the **AWS Well-Architected Framework**, which has six pillars: operational excellence, security, reliability, performance efficiency, cost optimisation and sustainability. Our four pillars map neatly onto it. Here is how common AWS features support each one:

| Pillar | AWS features that help | Chapter |
|---|---|---|
| Scalability | Auto Scaling groups, ECS service auto scaling, Lambda, DynamoDB on-demand capacity | 5, 7, 8, 10 |
| Availability | Multiple Availability Zones, load balancer health checks, RDS Multi-AZ, Route 53 failover | 6, 10, 15 |
| Reliability | SQS retries and dead-letter queues, S3's very high durability, automated backups, idempotent processing | 9, 12 |
| Performance | CloudFront CDN, ElastiCache, read replicas, choosing the right instance type | 4, 10, 11, 13 |
| Security (foundation) | IAM least privilege, KMS encryption, security groups, WAF | 14, 16 |
| Cost (foundation) | Right-sizing, Savings Plans, Spot instances, S3 lifecycle rules | 27 |

## Worked example

How does **ShopStack**, our e-commerce reference system, turn the pillars into measurable targets (called **SLOs**, service level objectives — more in [Chapter 17](17-monitoring-observability.md))?

| Pillar | ShopStack target | Design choice that supports it |
|---|---|---|
| Scalability | Handle sale peaks of **100 orders per second** (about 40× the normal 2.3/s) | Stateless services on ECS that scale out; queues absorb bursts |
| Availability | Order-placement API up **99.95 %** of the time | Services spread across 3 AZs; database with a standby copy |
| Reliability | **Zero** oversold items; no lost orders | Atomic stock updates; idempotency keys on payments; dead-letter queues |
| Performance | Product page **p95 ≤ 400 ms** | Cache hot products in ElastiCache; images through CloudFront |

Notice how each target is a number. "Fast" and "reliable" are opinions; "p95 ≤ 400 ms" can be measured and alarmed on.

## Common mistakes

> [!WARNING]
> - **Treating availability and reliability as the same thing.** A system can be "up" while returning wrong data.
> - **Quoting averages for latency.** Always look at p95 and p99.
> - **Chasing five nines for everything.** Each extra nine can multiply cost. An internal report tool does not need 99.999 %.
> - **Forgetting the foundation.** Security and cost are not "later" problems; they are much harder to bolt on afterwards.
> - **Optimising one pillar blindly.** Caching boosts performance but can serve stale data, which touches reliability. Every gain has a price.

## 🎯 Interview tip

When you present a design, walk the interviewer through the pillars explicitly: "For **scalability** I've made the app tier stateless so it can scale out. For **availability** everything runs in three AZs. For **reliability** orders go through a queue with retries and a dead-letter queue. For **performance** hot reads come from a cache." This simple structure makes your answer sound complete and organised.

## Key takeaways

> [!IMPORTANT]
> - The four pillars are **scalability, availability, reliability and performance**; security and cost are the foundation.
> - Availability is measured in "nines"; each extra nine allows roughly ten times less downtime.
> - Reliability is about **correctness and no data loss**, not just being online.
> - Measure performance with **percentiles (p95, p99)**, not averages.
> - Turn every pillar into a **number** you can monitor.

## Quick check

**1. A website is online 100 % of the time but sometimes charges customers twice. Which pillar is failing?**

<details><summary>Answer</summary>

Reliability. The system is available, but it is not behaving correctly — a double charge is a correctness failure. The fix is usually idempotent payment processing (covered in Chapters 12 and 21).

</details>

**2. Roughly how much downtime per month does 99.9 % availability allow?**

<details><summary>Answer</summary>

About 44 minutes per month (around 8.8 hours per year).

</details>

**3. Why do engineers prefer p99 latency over the average?**

<details><summary>Answer</summary>

Averages hide slow outliers. A few very slow requests barely move the average, but p99 shows exactly how bad the experience is for the slowest 1 % of users — who, at high traffic, are thousands of real people.

</details>

---
[← Previous: What Is System Design?](01-what-is-system-design.md) · [Contents](README.md) · [Next: Scaling Up vs Scaling Out →](03-scaling-up-vs-out.md)
