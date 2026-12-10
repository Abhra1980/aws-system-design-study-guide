# Chapter 14 · Networking: VPC, Subnets and 3-Tier Architecture

**Part 2 — The AWS Toolbox** · ⏱️ ~10 min read

> [!NOTE]
> **In one line:** A VPC is your own private, isolated network inside AWS; you divide it into public and private subnets across Availability Zones and use route tables and security groups so that only the load balancer faces the internet while servers and databases stay hidden.

## The big idea

Every server, database and cache you launch needs a network address and rules about who may talk to it. In AWS that network is a **VPC (Virtual Private Cloud)** — a logically isolated section of the AWS cloud that belongs only to you.

When you create a VPC, you pick a range of private IP addresses using **CIDR notation** (Classless Inter-Domain Routing), for example `10.0.0.0/16`. The number after the slash says how many leading bits are fixed; the rest are yours to hand out:

| CIDR | Addresses | Typical use |
|---|---|---|
| `/16` | 65,536 | A whole VPC |
| `/20` | 4,096 | A roomy subnet |
| `/24` | 256 | A small subnet |

(AWS reserves 5 addresses in every subnet, so a `/24` gives 251 usable ones.)

Inside the VPC you create **subnets** — smaller slices of the address range. **Each subnet lives in exactly one Availability Zone.** Subnets are called **public** or **private** not because of a checkbox, but because of their **route table**:

- A **public subnet** has a route to an **Internet Gateway** — traffic can flow to and from the internet.
- A **private subnet** has no such route. Resources there cannot be reached from the internet. If they need to *call out* (to download updates or reach a payment provider), they use a **NAT gateway** that sits in a public subnet and allows outbound-only connections.

## Real-life analogy

> [!TIP]
> **A gated housing society.** The **VPC** is the whole society behind its wall. **Subnets** are the towers. The **public subnet** is the clubhouse by the main gate where visitors are allowed. **Private subnets** are the residential towers — no visitor walks in directly. The **isolated data subnet** is the strong room in the basement. **Security groups** are the guards at each building's door, checking a list of who is allowed in. The **NAT gateway** is the society's courier desk: residents can send parcels out, but strangers cannot use it to get in.

## How it works

### The classic 3-tier architecture

Most web systems split into three layers (tiers), each in its own set of subnets, repeated across Availability Zones for high availability:

1. **Presentation / entry tier** — the internet-facing **load balancer** in **public subnets**.
2. **Application tier** — EC2 instances, ECS containers or Lambdas in **private app subnets**.
3. **Data tier** — databases and caches in **isolated private data subnets** with no internet route at all.

```mermaid
flowchart TB
    Internet["Internet users"] --> Igw["Internet Gateway"]
    subgraph AWS["VPC 10.0.0.0/16 · ap-south-1"]
        subgraph Public["Public subnets · 10.0.0.0/20 and 10.0.16.0/20"]
            direction LR
            Alb["Application Load Balancer<br/>spans both AZs"]
            NatA["NAT gateway AZ-a"]
            NatB["NAT gateway AZ-b"]
        end
        subgraph PrivateApp["Private app subnets · 10.0.64.0/20 and 10.0.80.0/20"]
            direction LR
            AppA["App tasks in AZ-a"]
            AppB["App tasks in AZ-b"]
        end
        subgraph Isolated["Isolated data subnets · 10.0.128.0/20 and 10.0.144.0/20"]
            direction LR
            DbP["RDS primary AZ-a"]
            DbS["RDS standby AZ-b"]
            Redis["ElastiCache"]
        end
    end
    Igw --> Alb
    Alb --> AppA
    Alb --> AppB
    AppA --> DbP
    AppB --> DbP
    AppA --> Redis
    AppB --> Redis
    DbP -.->|"sync replication"| DbS
    AppA -.->|"outbound only"| NatA
    AppB -.->|"outbound only"| NatB
    NatA --> Igw
    NatB --> Igw
    class Internet client
    class Igw,Alb,NatA,NatB network
    class AppA,AppB compute
    class DbP,DbS data
    class Redis cache
    style AWS fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style Public fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Isolated fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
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

Users only ever reach the load balancer. The application talks to the database over the **private network**. The database has no path to or from the internet at all. (Our reference designs use three AZs; two are drawn here to keep the picture readable.)

### Security groups: a chain of trust

A **security group (SG)** is a virtual firewall attached to a resource (an instance, a container task, a database). It lists **allowed** inbound traffic. The powerful trick is that a rule can allow traffic **from another security group** rather than from IP addresses. That creates a chain:

```mermaid
flowchart LR
    Net["Internet<br/>0.0.0.0/0"] -->|"HTTPS 443"| SgAlb["sg-alb<br/>Load balancer"]
    SgAlb -->|"8080 only from sg-alb"| SgApp["sg-app<br/>Application"]
    SgApp -->|"5432 and 6379<br/>only from sg-app"| SgDb["sg-db<br/>RDS and ElastiCache"]
    Net -.->|"blocked"| SgApp
    Net -.->|"blocked"| SgDb
    SgAlb -.->|"blocked"| SgDb
    class Net client
    class SgAlb network
    class SgApp compute
    class SgDb data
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

- `sg-alb` allows HTTPS (443) from anywhere on the internet.
- `sg-app` allows the app port **only from `sg-alb`**.
- `sg-db` allows database (5432 for PostgreSQL) and cache (6379) ports **only from `sg-app`**.

This is **network segmentation** and **least-privilege network access**: each layer can only be reached by the layer directly in front of it. Even if an attacker learns the database's address, there is no allowed path to it.

### How a private server reaches the outside world

```mermaid
flowchart LR
    App["App task in private subnet<br/>needs to call payment API"] -->|"route 0.0.0.0/0 → NAT"| Nat["NAT gateway<br/>in public subnet"]
    Nat -->|"route 0.0.0.0/0 → IGW"| Igw["Internet Gateway"]
    Igw --> Pay["Payment provider<br/>on the internet"]
    App -->|"gateway endpoint<br/>stays on AWS network"| S3["Amazon S3 and DynamoDB"]
    App -->|"interface endpoints"| Svc["SQS, SNS, Secrets Manager, ECR"]
    Stranger["Stranger on internet"] -.->|"cannot start a connection in"| App
    class App compute
    class Nat,Igw network
    class Pay external
    class S3 storage
    class Svc messaging
    class Stranger bad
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

**VPC endpoints** let private resources reach AWS services (S3, DynamoDB, SQS and more) without going through the NAT gateway or the internet — more secure, and it saves NAT data-processing charges.

## On AWS

| Component | Job |
|---|---|
| **VPC** | Your isolated network with a CIDR range |
| **Subnet** | A slice of the VPC in **one** AZ; public or private by its route table |
| **Route table** | Rules for where traffic goes (e.g. `0.0.0.0/0 → Internet Gateway`) |
| **Internet Gateway (IGW)** | Connects the VPC to the internet |
| **NAT gateway** | Outbound-only internet for private subnets; put **one per AZ** for availability |
| **Security group** | Stateful firewall on each resource; allow rules only |
| **Network ACL** | Stateless firewall on each subnet; allow and deny rules |
| **VPC endpoints** | Private access to AWS services without the internet |

**Security groups vs network ACLs**

| | Security group | Network ACL |
|---|---|---|
| Attached to | A resource (ENI) | A subnet |
| State | **Stateful** — replies are automatically allowed | **Stateless** — return traffic needs its own rule |
| Rules | Allow only | Allow **and** deny, processed in number order |
| Typical use | Main tool for access control | Extra coarse guardrail (e.g. block an IP range) |

## Worked example

**ShopStack in `ap-south-1`** follows the reference network exactly:

- VPC `10.0.0.0/16` across `ap-south-1a`, `1b` and `1c`.
- **Public** `/20` subnets (`10.0.0.0/20`, `10.0.16.0/20`, `10.0.32.0/20`): the ALB and one NAT gateway per AZ.
- **Private app** subnets (`10.0.64.0/20`, `10.0.80.0/20`, `10.0.96.0/20`): all eight ECS Fargate services.
- **Isolated data** subnets (`10.0.128.0/20`, `10.0.144.0/20`, `10.0.160.0/20`): RDS PostgreSQL Multi-AZ, ElastiCache and OpenSearch — their route tables have no internet route at all.
- SG chain `sg-alb → sg-app → sg-db`.
- Gateway endpoints for S3 and DynamoDB; interface endpoints for SQS, SNS, Secrets Manager, ECR and CloudWatch Logs.
- Only the payment service needs the internet (to reach the payment provider), and it does so via the NAT gateway in its own AZ.

If `ap-south-1a` fails, the ALB, app tasks and NAT gateways in `1b` and `1c` carry on and RDS fails over to its standby.

## Common mistakes

> [!WARNING]
> - **Putting databases in public subnets** or giving them public IPs. Databases should never be reachable from the internet.
> - **Opening security groups to `0.0.0.0/0`** on database or SSH ports "for testing" — and forgetting.
> - **A single NAT gateway** for all AZs. If its AZ fails, every private subnet loses outbound access.
> - **CIDR ranges that are too small or overlap** with other VPCs or your office network, blocking future peering or VPN connections.
> - **Sending S3 traffic through NAT** instead of a free gateway endpoint — slower and more expensive.

## 🎯 Interview tip

Draw the three tiers as three horizontal bands across at least two AZs and narrate the security-group chain: "Only the ALB is public. App tasks accept traffic only from the ALB's security group. The database accepts traffic only from the app's security group. Private subnets reach out through per-AZ NAT gateways, and S3/DynamoDB through gateway endpoints." Interviewers love this because it shows you think about security by default.

## Key takeaways

> [!IMPORTANT]
> - A **VPC** is your private network; its CIDR (e.g. `10.0.0.0/16`) defines the address space.
> - **Subnets** live in one AZ; public vs private is decided by the **route table**.
> - The **3-tier architecture**: public load balancer → private app tier → isolated data tier, across multiple AZs.
> - **Security-group chaining** gives least-privilege network access between tiers.
> - NAT gateways give private resources outbound-only internet; VPC endpoints keep AWS-service traffic private.

## Quick check

**1. What makes a subnet "public"?**

<details><summary>Answer</summary>

Its route table has a route (usually `0.0.0.0/0`) pointing to an Internet Gateway. Without that route, it is private.

</details>

**2. How should the database security group be configured in a 3-tier design?**

<details><summary>Answer</summary>

Allow the database port (for example 5432) only from the application tier's security group — not from IP ranges, the load balancer or the internet.

</details>

**3. Private app servers need to download OS updates. They have no public IPs. How?**

<details><summary>Answer</summary>

Route their outbound internet traffic through a NAT gateway placed in a public subnet (ideally one per AZ). The NAT gateway allows outbound connections and their replies, but no inbound connections from the internet.

</details>

---
[← Previous: Content Delivery with CloudFront](13-cdn-cloudfront.md) · [Contents](README.md) · [Next: Route 53 and API Gateway →](15-route53-api-gateway.md)
