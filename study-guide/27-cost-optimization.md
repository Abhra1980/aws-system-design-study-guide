# Chapter 27 · Cost Optimisation

**Part 4 — Advanced Concepts** · ⏱️ ~9 min read

> [!NOTE]
> **In one line:** A great design is also affordable — pay only for what you use, buy steady capacity at a discount, use spare capacity for interruptible work, move old data to cheaper storage, and delete what nobody uses.

## The big idea

The cloud's superpower — anyone can create resources in seconds — is also its trap: resources are just as easy to **forget**. Cost is a design requirement, like latency or availability. A system that is fast and reliable but costs more than it earns is not a good system.

Cost optimisation on AWS boils down to five habits:

1. **Right-size** — don't rent a truck to deliver a letter.
2. **Match the pricing model to the workload** — On-Demand, Savings Plans/Reserved, Spot.
3. **Scale with demand** — auto scaling and serverless; switch dev environments off at night.
4. **Tier your storage** — hot data on fast storage, old data on cheap storage.
5. **Watch and clean up** — tags, budgets, alerts, and regular removal of idle resources.

## Real-life analogy

> [!TIP]
> Think of **transport for a family**:
> - Buying a bus because once a year you host a wedding is **over-provisioning** — rent extra cars that day instead (**auto scaling**).
> - Your daily commute is predictable, so a **monthly pass** is cheaper than single tickets (**Savings Plans / Reserved Instances**).
> - A friend offers spare seats in their car at a big discount, but may cancel at short notice — perfect for trips that can be rescheduled (**Spot Instances**).
> - Old photo albums go to the loft instead of the living room shelf (**S3 lifecycle to Glacier**).
> - Cancelling the gym membership you never use is the easiest saving of all (**deleting idle resources**).

## How it works

### Where the money usually goes

```mermaid
pie showData
    title Illustrative monthly bill for a ShopStack-sized system (percent)
    "Compute (ECS, Lambda, EC2)" : 38
    "Databases (RDS, DynamoDB, OpenSearch)" : 24
    "Data transfer and CloudFront" : 14
    "Storage (S3, EBS, snapshots)" : 9
    "Caching (ElastiCache)" : 8
    "Other (NAT, logs, monitoring)" : 7
```

Your real split will differ, but compute and databases are usually the biggest slices — so that is where to look first. Small-looking items (NAT gateway data processing, verbose logs, cross-AZ traffic) can quietly grow large.

### Choosing how to pay for compute

```mermaid
flowchart TB
    Start["A piece of compute work"]
    Steady{"Runs steadily, 24×7,<br/>for a year or more?"}
    Interrupt{"Can it be interrupted<br/>and resumed safely?"}
    Sp["Savings Plans or<br/>Reserved Instances<br/>big discount for commitment"]
    Spot["Spot capacity<br/>deepest discount,<br/>2-minute interruption notice"]
    Od["On-Demand<br/>pay by the second, no commitment"]
    Spiky{"Short, spiky,<br/>event-driven?"}
    Lam["Lambda / Fargate<br/>pay per request or per second"]
    Start --> Steady
    Steady -->|"yes (the baseline)"| Sp
    Steady -->|"no"| Interrupt
    Interrupt -->|"yes (batch, CI, image jobs)"| Spot
    Interrupt -->|"no"| Spiky
    Spiky -->|"yes"| Lam
    Spiky -->|"no"| Od
    class Start client
    class Steady,Interrupt,Spiky network
    class Sp,Spot,Lam good
    class Od compute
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

| Pricing model | Best for | Watch out |
|---|---|---|
| **On-Demand** | Unpredictable or short-lived work | Most expensive per hour |
| **Savings Plans / Reserved Instances** | The steady baseline you always run | 1- or 3-year commitment — only commit to what you are sure of |
| **Spot** | Fault-tolerant work: batch jobs, CI builds, image processing, queue workers | Can be reclaimed with a 2-minute warning — design for interruption |
| **Serverless** (Lambda, Fargate) | Spiky or idle-heavy workloads | Not automatically cheapest for constant high load — compare |

A healthy mix: cover the **baseline** with Savings Plans, handle **peaks** with On-Demand auto scaling, and push **interruptible** work to Spot. Graviton (ARM-based) instances often give better price-performance for the same workload.

### Tiering storage with S3 lifecycle rules

```mermaid
flowchart LR
    New["📸 New upload<br/>S3 Standard<br/>(hot, frequent access)"]
    Ia["After 30 days<br/>S3 Standard-IA<br/>(infrequent access)"]
    Gir["After 90 days<br/>S3 Glacier Instant Retrieval<br/>(rare access, ms retrieval)"]
    Deep["After 365 days<br/>S3 Glacier Deep Archive<br/>(archive, hours to retrieve)"]
    Gone["Expire / delete<br/>(if policy allows)"]
    New --> Ia --> Gir --> Deep -.-> Gone
    class New storage
    class Ia,Gir data
    class Deep good
    class Gone bad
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

If access patterns are unknown, **S3 Intelligent-Tiering** moves objects between tiers automatically for a small monitoring fee.

## On AWS

| Lever | Tool |
|---|---|
| See where money goes | **AWS Cost Explorer**, Cost and Usage Report, **cost allocation tags** (`product`, `env`, `team`) |
| Get warned early | **AWS Budgets** alerts, **Cost Anomaly Detection** |
| Right-size | **AWS Compute Optimizer**, CloudWatch utilisation metrics, Trusted Advisor checks |
| Discounts | **Savings Plans**, **Reserved Instances** (also for RDS, ElastiCache, OpenSearch) |
| Cheap interruptible capacity | **Spot** for EC2, ECS (Fargate Spot) and EKS node groups |
| Scale with demand | **Auto Scaling**, Lambda, scheduled scaling to turn dev/test off at night |
| Storage tiers | **S3 lifecycle policies**, Intelligent-Tiering, gp3 EBS volumes, DynamoDB TTL |
| Network savings | **CloudFront** for egress, **VPC gateway endpoints** for S3/DynamoDB (avoid NAT processing charges), keep chatty services in the same AZ where sensible |
| Clean up | Unattached EBS volumes, old snapshots and AMIs, idle load balancers, unused Elastic IPs, forgotten test stacks, log groups with no retention |

## Worked example

PicShare stores about **4 TB of new originals per day** — roughly **1.46 PB after a year**. Using *illustrative* prices (always check the current AWS price list): S3 Standard ≈ USD 0.025 per GB-month, Glacier Instant Retrieval ≈ USD 0.005 per GB-month.

| Policy | Calculation (after one year) | Monthly storage cost |
|---|---|---|
| Everything in S3 Standard | 1,460,000 GB × USD 0.025 | ≈ **USD 36,500** |
| Last 90 days Standard, older in Glacier IR | 360,000 GB × USD 0.025 + 1,100,000 GB × USD 0.005 | ≈ USD 9,000 + USD 5,500 = **USD 14,500** |

One lifecycle rule saves about **60 %** — and the app still shows any old photo in milliseconds, because feeds use the *derived* sizes (kept in Standard) and Glacier Instant Retrieval returns originals quickly when needed. (Lifecycle transitions and retrievals have small per-request fees; include them in a real estimate.)

On compute, ShopStack runs a baseline of 20 ECS tasks around the clock → covered by a **Compute Savings Plan**; festival peaks scale to 120 tasks **On-Demand**; nightly report jobs and image re-processing run on **Fargate Spot**.

## Common mistakes

> [!WARNING]
> - **Sizing for the peak, all year** instead of auto scaling.
> - **Committing to Savings Plans for capacity you are not sure you'll need.**
> - **Running stateful, non-interruptible work on Spot.**
> - **Infinite log retention** and debug-level logs in production.
> - **Paying NAT gateway charges for S3/DynamoDB traffic** that a free gateway endpoint could carry.
> - **No tags** — you cannot fix costs you cannot attribute to a product or team.
> - **Optimising cost by cutting reliability** — removing Multi-AZ from a payment database to save money is a false economy.

## 🎯 Interview tip

Close every design with a 30-second cost paragraph: *"The baseline runs on Savings Plans, peaks auto-scale On-Demand, batch work uses Spot; images move to Glacier tiers after 90 days; static content and images go through CloudFront to cut egress; we tag by product and set Budgets alerts."* It shows you think like an owner, not just an engineer.

## Key takeaways

> [!IMPORTANT]
> - Cost is a **design requirement** — balance it with performance, availability and security.
> - **Right-size**, **auto scale**, and match pricing: **Savings Plans/RIs** for baseline, **Spot** for interruptible work, **On-Demand** for the rest.
> - Use **S3 lifecycle rules** (Standard → IA → Glacier) and TTLs to tier and expire data.
> - Hunt **idle resources**: unattached EBS, old snapshots, idle load balancers, endless logs.
> - Track with **tags, Cost Explorer, Budgets and anomaly alerts**.

## Quick check

1. Which pricing option suits a nightly batch job that can restart if interrupted?
2. Why might Lambda *not* be the cheapest choice for a service with constant heavy traffic?
3. Name two "idle resources" that often hide on AWS bills.

<details><summary>Answer</summary>

1. **Spot** capacity — deep discounts, and the job tolerates interruptions.
2. Lambda bills per request and per millisecond; at constant high utilisation, always-on containers or instances (especially with Savings Plans) can be cheaper per unit of work.
3. Any two of: unattached EBS volumes, old snapshots/AMIs, idle load balancers, unused Elastic IPs, forgotten test environments, NAT gateways with little purpose, log groups without retention.

</details>

---
[← Previous: Disaster Recovery](26-disaster-recovery.md) · [Contents](README.md) · [Next: Deployment Strategies →](28-deployment-strategies.md)
