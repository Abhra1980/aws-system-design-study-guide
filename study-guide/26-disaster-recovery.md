# Chapter 26 · Disaster Recovery — RTO, RPO and the Four Strategies

**Part 4 — Advanced Concepts** · ⏱️ ~10 min read

> [!NOTE]
> **In one line:** Disaster recovery (DR) is your plan for when a whole data centre or region is lost; you size it with two numbers — how long you can be down (RTO) and how much data you can lose (RPO) — and pick one of four strategies that trade cost against recovery speed.

## The big idea

Multi-AZ designs (Chapters 5, 6 and 10) protect you when **one data centre** in a region has trouble. But what if the **whole region** is unavailable — a major power or network event, a bad configuration pushed everywhere, or even accidental mass deletion? Your business stops, unless you planned for it.

Before choosing any technology, agree on two business numbers:

- **RTO — Recovery Time Objective:** the maximum time the service may be down. *"We must be back within 30 minutes."*
- **RPO — Recovery Point Objective:** the maximum amount of data, measured in time, you can afford to lose. *"We may lose at most the last 5 minutes of orders."*

```mermaid
flowchart LR
    Backup["💾 Last safe copy<br/>of the data<br/>11:55"]
    Disaster["🔥 Disaster<br/>12:00"]
    Back["✅ Service restored<br/>12:30"]
    Backup -->|"RPO = 5 min<br/>data that may be lost"| Disaster
    Disaster -->|"RTO = 30 min<br/>time the service is down"| Back
    class Backup data
    class Disaster bad
    class Back good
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

**RPO looks backwards** (how old is my newest safe copy?). **RTO looks forwards** (how fast can I be running again?).

## Real-life analogy

> [!TIP]
> Think about protecting a **family business from a fire**:
> - **Backup and restore:** photocopies of the account books are kept at a relative's house. After a fire you rent a new shop, buy furniture and re-enter everything — cheap, but it takes weeks.
> - **Pilot light:** a small rented back room already has the books copied in every evening and the electricity on; you just bring in furniture and staff.
> - **Warm standby:** a smaller second shop is already open with a few staff; after the fire you send everyone there and extend its hours.
> - **Multi-site active-active:** two full shops serve customers every day; if one burns, the other simply gets busier.

## How it works

### The four strategies

```mermaid
flowchart LR
    Br["🗄️ Backup and restore<br/>RTO: hours to a day<br/>RPO: hours<br/>Cost: lowest"]
    Pl["🕯️ Pilot light<br/>RTO: tens of minutes to hours<br/>RPO: minutes<br/>Cost: medium"]
    Ws["🔥 Warm standby<br/>RTO: minutes<br/>RPO: seconds to minutes<br/>Cost: high"]
    Aa["🌍 Multi-site active-active<br/>RTO: near zero<br/>RPO: near zero<br/>Cost: highest"]
    Br --> Pl --> Ws --> Aa
    class Br good
    class Pl client
    class Ws compute
    class Aa bad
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

| Strategy | What runs in the second region before a disaster | What you do during a disaster |
|---|---|---|
| **Backup and restore** | Only backups (snapshots, S3 copies) | Build the whole environment from IaC, restore data, switch DNS |
| **Pilot light** | Data is continuously replicated; core pieces (databases) are on; app servers are **off** | Start compute (Terraform/CloudFormation), scale up, switch DNS |
| **Warm standby** | A **smaller but fully working** copy of the whole stack, with live data replication | Scale it up to full size, promote databases, switch DNS |
| **Multi-site active-active** | Full stacks in both regions, **both serving users** | Stop routing users to the failed region (often automatic) |

Moving right in the diagram: faster recovery, less data loss, more money and more complexity — especially for data that is written in both regions at once.

### How the reference products are protected

The DR choice follows each product's RTO and RPO (canonical reference, ADR-020):

| Product | Strategy | RTO | RPO | Key mechanisms |
|---|---|---|---|---|
| **LinkLite** | Multi-site active-active | ≤ 5 min | ≤ 1 min | DynamoDB global tables, Route 53 latency routing + health checks |
| **ChatPulse** | Warm standby | ≤ 15 min | ≤ 1 min | DynamoDB global tables, scaled-down stack in Singapore, Route 53 failover |
| **ShopStack** | Warm standby | ≤ 30 min | ≤ 5 min | RDS cross-region read replica (promote), S3 CRR, OpenSearch snapshots, Route 53 failover |
| **PicShare** | Pilot light | ≤ 2 h | ≤ 15 min | S3 CRR, RDS cross-region replica, DynamoDB PITR + global table for `posts`, Terraform starts compute |

### Warm standby, drawn out (ShopStack)

```mermaid
flowchart TB
    Users["🛒 Shoppers"]
    R53["Route 53<br/>failover routing<br/>+ health checks"]
    subgraph Primary["ap-south-1 Mumbai — PRIMARY (full size)"]
        AppP["ECS services<br/>e.g. 40 tasks"]
        RdsP[("RDS primary<br/>Multi-AZ")]
        S3P["S3 product images"]
    end
    subgraph Standby["ap-southeast-1 Singapore — WARM STANDBY (small)"]
        AppS["ECS services<br/>e.g. 4 tasks, scale up on failover"]
        RdsS[("RDS cross-region<br/>read replica → promote")]
        S3S["S3 replica bucket"]
    end
    Users --> R53
    R53 -->|"healthy: all traffic"| AppP
    R53 -.->|"on failure"| AppS
    AppP --> RdsP
    AppS --> RdsS
    RdsP -->|"async replication<br/>lag of seconds"| RdsS
    S3P -->|"S3 cross-region<br/>replication"| S3S
    class Users client
    class R53 edge
    class AppP,AppS compute
    class RdsP,RdsS data
    class S3P,S3S storage
    style Primary fill:#EFF6FF,stroke:#2563EB,stroke-width:2px
    style Standby fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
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

Failover runbook in short: (1) declare the disaster, (2) promote the Singapore RDS replica to primary, (3) scale the ECS services up, (4) confirm health checks, (5) Route 53 sends traffic to Singapore, (6) watch dashboards and communicate with customers. Later, **fail back** in a planned, quiet window.

### DR is much more than copying data

Copying data to another region is necessary but **not sufficient**. A real plan also covers:
- **Infrastructure as code** (Terraform or CloudFormation) so the stack can be recreated identically.
- **Container images and AMIs** replicated (ECR replication).
- **Secrets and config** (Secrets Manager replicas, Parameter Store values) available in the DR region.
- **IAM roles, KMS keys, certificates (ACM), VPCs, security groups** pre-created.
- **DNS** failover rules and **health checks** tested.
- **Database failover** steps written and rehearsed (including how the app reconnects).
- **Third parties** — does the payment provider allow calls from the new region's IPs?
- **Regular drills** ("game days") — an untested DR plan is only a hope.

## On AWS

| Need | Service / feature |
|---|---|
| Object replication | **S3 Cross-Region Replication (CRR)** |
| Relational replicas | **RDS cross-region read replicas** (promote on failover); **Aurora Global Database** for faster, low-lag replication |
| Key-value multi-region | **DynamoDB global tables** (multi-active, usually sub-second replication) |
| Point-in-time restore | RDS automated backups, DynamoDB **PITR** |
| Central backups | **AWS Backup** with cross-region (and cross-account) copies |
| Traffic switch | **Route 53** failover / latency routing with health checks |
| Server replication | **AWS Elastic Disaster Recovery** for EC2-based workloads |
| Rebuild everything | **Terraform** / **CloudFormation** |

## Worked example

Illustrative numbers for ShopStack: 200,000 orders/day × an average of ₹1,500 = **₹30 crore/day** (≈ 300 million rupees, roughly USD 3.5 million).

- Per minute: ₹30 crore ÷ 1,440 ≈ **₹2.1 lakh per minute** (≈ USD 2,500).
- With **backup and restore** (say a 6-hour recovery): 360 min × ₹2.1 lakh ≈ **₹7.5 crore** of lost sales, plus lost trust.
- With **warm standby** (RTO 30 min): ≈ **₹62 lakh**.
- If warm standby costs, say, ₹4 lakh per month extra to run, it pays for itself the first time it is used — which is why ShopStack chose it, while PicShare (no direct revenue per minute) accepts the cheaper pilot light.

## Common mistakes

> [!WARNING]
> - **Never testing the plan.** Failovers that are not rehearsed usually fail, often on a forgotten secret, IAM permission or DNS TTL.
> - **Backups in the same region (or account)** as production — one event or one compromised account destroys both.
> - **Replicating mistakes:** replication faithfully copies accidental deletes and corrupt data too. Keep point-in-time backups as well.
> - **Choosing a strategy before agreeing RTO/RPO** with the business.
> - **Ignoring the way back** — plan *fail-back* to the primary region, not only failover.
> - **Long DNS TTLs** that keep clients pointing at the dead region for hours.

## 🎯 Interview tip

When asked about DR, start with questions, not services: *"What RTO and RPO does the business need?"* Then map the answer to a strategy and name concrete AWS mechanisms for each layer: **data** (global tables / cross-region replica / CRR), **compute** (IaC, scaled-down stack), **traffic** (Route 53 failover with health checks) and **process** (runbook and game days).

## Key takeaways

> [!IMPORTANT]
> - **RTO** = how long you can be down; **RPO** = how much data (in time) you can lose.
> - Four strategies, cheapest to most expensive: **backup and restore → pilot light → warm standby → active-active**.
> - Pick per product from its RTO/RPO: LinkLite active-active, ChatPulse and ShopStack warm standby, PicShare pilot light.
> - Key AWS tools: S3 CRR, RDS cross-region replicas, DynamoDB global tables, AWS Backup, Route 53 failover, Terraform/CloudFormation.
> - DR = data **plus** infrastructure, secrets, IAM, networking, DNS and **tested runbooks**.

## Quick check

1. A business says "we can lose at most 10 minutes of data and must be back within 1 hour". Which number is the RPO and which is the RTO?
2. What is the main difference between pilot light and warm standby?
3. Why is "we replicate the database to another region" not a complete DR plan?

<details><summary>Answer</summary>

1. **RPO = 10 minutes** (data loss), **RTO = 1 hour** (downtime).
2. In **pilot light**, only data and core components run in the DR region — application servers are off and must be started. In **warm standby**, a smaller but fully working copy of the whole stack is already running and only needs to scale up.
3. You also need the compute, networking, IAM, secrets, certificates and DNS failover in that region, plus tested procedures — and protection against replicated mistakes (point-in-time backups).

</details>

---
[← Previous: Resilience Patterns and Rate Limiting](25-resilience-and-rate-limiting.md) · [Contents](README.md) · [Next: Cost Optimisation →](27-cost-optimization.md)
