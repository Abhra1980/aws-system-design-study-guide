# AWS System Design — Documentation Package Index

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Single source of truth: [_canonical-reference.md](_canonical-reference.md)

---

## Contents

1. [What this package is](#1-what-this-package-is)
2. [System overview](#2-system-overview)
3. [Reading order](#3-reading-order)
4. [Document catalogue](#4-document-catalogue)
5. [Companion material](#5-companion-material)
6. [Conventions used everywhere](#6-conventions-used-everywhere)
7. [Version history](#7-version-history)

---

## 1. What this package is

This package teaches **AWS system design by doing it**. It doesn't list services one after another. It designs four realistic products end to end, from the first product requirement to the last disaster-recovery drill, and explains every decision in plain English.

| Product | In one sentence | What it teaches most |
|---|---|---|
| **LinkLite** | Turns long web addresses into short links and counts the clicks. | Read-heavy traffic, caching, ID generation, serverless |
| **PicShare** | Lets people upload photos, follow each other and scroll a home feed. | Media storage, CDN, background processing, feed fan-out |
| **ChatPulse** | Delivers chat messages instantly, even to people who were offline. | WebSockets, presence, offline delivery, message ordering |
| **ShopStack** | An online store with search, cart, payments, inventory and orders. | Microservices, payments, no-overselling, order workflows, search |

All four products share **one AWS platform**: the same region layout, network, security model, CI/CD pipeline and observability stack. Learning the platform once lets you see how each product bends it to its own needs.

> [!NOTE]
> **Plain English:** think of the platform as a shopping mall (roads, parking, security guards, electricity) and the four products as four different shops inside it. Each shop has its own layout, but they all use the same building services.

---

## 2. System overview

```mermaid
flowchart TB
    subgraph People["People and devices"]
        Browser["Web browsers"]
        Mobile["Mobile apps"]
    end

    subgraph Edge["Global edge"]
        R53["Route 53<br/>DNS + health checks"]
        CF["CloudFront CDN<br/>+ AWS WAF + Shield"]
        APIGW["API Gateway<br/>REST + WebSocket"]
    end

    subgraph AWS["AWS ap-south-1 Mumbai - shared platform"]
        subgraph Products["Four reference products"]
            LL["LinkLite<br/>URL shortener<br/>Lambda"]
            PS["PicShare<br/>Photo sharing<br/>ECS Fargate"]
            CP["ChatPulse<br/>Real-time chat<br/>Lambda + WebSockets"]
            SS["ShopStack<br/>E-commerce<br/>ECS Fargate"]
        end
        ALB["Application Load Balancer"]
        subgraph DataLayer["Data layer"]
            DDB["DynamoDB"]
            RDS["RDS PostgreSQL<br/>Multi-AZ"]
            Redis["ElastiCache<br/>for Redis"]
            Search["OpenSearch"]
            S3["S3 buckets"]
        end
        subgraph Msg["Messaging"]
            SQS["SQS queues + DLQs"]
            SNS["SNS topics"]
            EB["EventBridge"]
        end
        subgraph Shared["Shared services"]
            Cognito["Cognito JWT auth"]
            KMS["KMS + Secrets Manager"]
            CW["CloudWatch + X-Ray<br/>+ OpenTelemetry"]
        end
    end

    DR["DR region<br/>ap-southeast-1 Singapore"]

    Browser --> R53
    Mobile --> R53
    R53 --> CF
    CF --> APIGW
    CF --> ALB
    APIGW --> LL
    APIGW --> CP
    ALB --> PS
    ALB --> SS
    LL --> DDB
    LL --> Redis
    LL --> SQS
    PS --> RDS
    PS --> DDB
    PS --> S3
    PS --> SNS
    CP --> DDB
    CP --> Redis
    CP --> SQS
    SS --> RDS
    SS --> Search
    SS --> DDB
    SS --> SNS
    SS --> EB
    SNS --> SQS
    Products -.->|"auth, secrets"| Shared
    AWS -.->|"replication"| DR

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

    class Browser,Mobile client
    class R53,CF,APIGW edge
    class ALB network
    class LL,PS,CP,SS compute
    class DDB,RDS,Search data
    class Redis cache
    class S3 storage
    class SQS,SNS,EB messaging
    class Cognito,KMS security
    class CW observe
    class DR external

    style AWS fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style People fill:#FFFBEB,stroke:#B45309,stroke-width:2px,stroke-dasharray:6 4
    style Edge fill:#F5F3FF,stroke:#6D28D9,stroke-width:2px,stroke-dasharray:6 4
    style Products fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
    style DataLayer fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style Msg fill:#FDF2F8,stroke:#BE185D,stroke-width:2px,stroke-dasharray:6 4
    style Shared fill:#F8FAFC,stroke:#334155,stroke-width:2px,stroke-dasharray:6 4
```

---

## 3. Reading order

Different readers need different routes through the package. Pick the route that fits your goal.

```mermaid
flowchart LR
    Start(["Start here"])

    subgraph Beginner["Route A - New to system design"]
        B1["Study guide<br/>Parts 1 and 2"]
        B2["01 Vision and scope<br/>+ Glossary"]
        B3["02 HLD"]
        B4["Study guide<br/>Part 3 designs"]
    end

    subgraph Interview["Route B - Interview preparation"]
        I1["Study guide<br/>Parts 3 to 5"]
        I2["02 HLD"]
        I3["16 ADRs<br/>trade-offs"]
        I4["17 Resilience and<br/>scaling patterns"]
    end

    subgraph Builder["Route C - Engineer building it"]
        E1["Canonical reference"]
        E2["PRD"]
        E3["03 LLD + 04 to 06<br/>data and APIs"]
        E4["08 Sequences<br/>13 Deployment"]
        E5["LinkLite MVP code"]
    end

    Start --> B1 --> B2 --> B3 --> B4
    Start --> I1 --> I2 --> I3 --> I4
    Start --> E1 --> E2 --> E3 --> E4 --> E5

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

    class Start client
    class B1,B2,B3,B4 good
    class I1,I2,I3,I4 edge
    class E1,E2,E3,E4,E5 compute

    style Beginner fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px,stroke-dasharray:6 4
    style Interview fill:#F5F3FF,stroke:#6D28D9,stroke-width:2px,stroke-dasharray:6 4
    style Builder fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
```

| Route | Who it is for | Suggested path | Time |
|---|---|---|---|
| **A — Beginner** | Students and career-switchers who have never designed a system | Study guide Parts 1–2 → `01` (glossary) → `02` HLD → study guide Part 3 | ~2 weeks |
| **B — Interview prep** | Candidates for cloud, DevOps, SRE, backend or solutions-architect roles | Study guide Parts 3–5 → `02` → `16` ADRs → `17` patterns → practise with `08` sequences | ~1 week |
| **C — Builder** | Engineers who want to implement one of the products | Canonical reference → PRD → `03` LLD → `04`–`06` → `08` → `11` → `13` → MVP | ongoing |

---

## 4. Document catalogue

| # | Document | What it covers | Diagrams |
|---|---|---|---|
| — | [_canonical-reference.md](_canonical-reference.md) | **Main reference:** product names, traffic numbers, tables, endpoints, events, SLOs, DR targets, ADR index, colour legend | 0 |
| — | [PRD.md](PRD.md) | **Product requirements:** personas, user stories, functional requirements (MoSCoW), KPIs, MVP scope, release plan, risks | 3 |
| 01 | [01-vision-and-scope.md](01-vision-and-scope.md) | Vision, scope in/out, why these four products, personas, use cases, assumptions, **glossary** | 4 |
| 02 | [02-hld-high-level-design.md](02-hld-high-level-design.md) | **HLD:** system context, shared platform, one architecture per product, technology choices, capacity estimates | 9 |
| 03 | [03-lld-low-level-design.md](03-lld-low-level-design.md) | **LLD:** modules, classes, method signatures, critical algorithms in pseudo-code, state machines, error codes, tunables | 9 |
| 04 | [04-data-architecture-and-erd.md](04-data-architecture-and-erd.md) | Data architecture, store-per-access-pattern choices, ERDs for all four products | 8 |
| 05 | [05-database-schema-dictionary.md](05-database-schema-dictionary.md) | Column-by-column dictionary for every table, index and TTL | 2 |
| 06 | [06-api-specification.md](06-api-specification.md) | REST `/v1` and WebSocket contracts, auth, pagination, idempotency, errors | 3 |
| 07 | [07-data-flow-diagrams.md](07-data-flow-diagrams.md) | Data flow diagrams at levels 0, 1 and 2 | 9 |
| 08 | [08-sequence-diagrams.md](08-sequence-diagrams.md) | Sequence diagrams for the nine critical flows | 9 |
| 09 | [09-networking-and-traffic-routing.md](09-networking-and-traffic-routing.md) | VPC, subnets, security groups, NAT, endpoints, Route 53 policies, CloudFront, API Gateway | 4 |
| 10 | [10-event-driven-and-messaging.md](10-event-driven-and-messaging.md) | SQS, SNS, EventBridge, event catalogue, idempotency, DLQs, ordering | 6 |
| 11 | [11-security-architecture.md](11-security-architecture.md) | IAM and least privilege, OIDC, secrets, KMS, WAF/Shield, threat model | 6 |
| 12 | [12-frontend-and-edge-delivery.md](12-frontend-and-edge-delivery.md) | Static hosting on S3 + CloudFront, pre-signed uploads, WebSocket client, visual tokens | 3 |
| 13 | [13-deployment-and-infrastructure.md](13-deployment-and-infrastructure.md) | Accounts and environments, Terraform, CI/CD, blue/green, canary, rolling, DR runbooks | 5 |
| 14 | [14-non-functional-requirements.md](14-non-functional-requirements.md) | Performance, availability, scalability, observability, SLI/SLO/SLA, cost | 7 |
| 15 | [15-implementation-roadmap.md](15-implementation-roadmap.md) | Phased delivery plan, Gantt chart, dependencies, 4-week learning plan | 2 |
| 16 | [16-architecture-decision-records.md](16-architecture-decision-records.md) | All 21 ADRs: context, decision, consequences, alternatives | 10 |
| 17 | [17-resilience-and-scaling-patterns.md](17-resilience-and-scaling-patterns.md) | Circuit breakers, retries, bulkheads, rate limiting, caching strategies, sharding, CAP | 6 |
| — | [diagrams/ARCHITECTURE.md](diagrams/ARCHITECTURE.md) | **Architecture diagram file:** plain-text (ASCII) versions of the key diagrams | 7 ASCII |

> [!NOTE]
> **Adapted topics.** A typical documentation template also has chapters on multitenancy, AI/ML architecture, a UI design system and a tenant model. None of those apply to these four products, so documents **09**, **10**, **12** and **17** cover topics this package needs instead: networking and traffic routing, event-driven messaging, front-end and edge delivery, and resilience and scaling patterns. The numbering stays the same, so readers who know the template can still find their way.

---

## 5. Companion material

| Material | Where | What you get |
|---|---|---|
| 📘 **Study guide** | [../study-guide/README.md](../study-guide/README.md) | 30 short chapters in plain language, with diagrams, analogies, common mistakes and interview tips |
| 📕 **PDF edition** | [../pdf/AWS-System-Design-Study-Guide.pdf](../pdf/AWS-System-Design-Study-Guide.pdf) | The full study guide as a colourful, printable PDF |
| 📊 **Slide deck** | [../presentation/AWS-System-Design-Deck.pptx](../presentation/AWS-System-Design-Deck.pptx) | A presentation version for talks, study groups and revision |
| 🚀 **LinkLite MVP** | [../mvp/linklite/README.md](../mvp/linklite/README.md) | A working URL-shortener MVP that implements the LinkLite design |

---

## 6. Conventions used everywhere

- **Names and numbers** come from the [canonical reference](_canonical-reference.md). If a document disagrees with it, the canonical reference is correct.
- **Diagrams** are written in Mermaid, so GitHub draws them for you. Colours always mean the same thing:

| Colour | Means |
|---|---|
| 🟨 Amber | Users, browsers, mobile apps |
| 🟪 Violet | Edge: Route 53, CloudFront, WAF, API Gateway |
| 🟦 Blue | Load balancers, NAT, VPC endpoints |
| 🟧 Orange | Compute: EC2, ECS/Fargate, Lambda |
| 🟩 Green | Databases: RDS, DynamoDB, OpenSearch |
| 🟥 Red | Caches: ElastiCache |
| 🩵 Teal | Storage: S3, EBS, EFS |
| 🩷 Pink | Messaging: SQS, SNS, EventBridge |
| ⬜ Slate | Security: IAM, KMS, Secrets Manager, Cognito |
| 🔵 Cyan | Observability: CloudWatch, X-Ray |
| ⬛ Grey dashed | Third parties outside AWS |

- **Requirement IDs** follow `FR-<product>-NN` (functional) and `NFR-<area>-NN` (non-functional); product codes are `LL`, `PS`, `CP`, `SS`.
- **Decisions** are referenced as `ADR-NNN` and explained in [16-architecture-decision-records.md](16-architecture-decision-records.md).
- **Domains** use the reserved `.example` top-level domain, and all product names are fictional.

---

## 7. Version history

| Version | Date | Author | Change |
|---|---|---|---|
| 1.0 | December 2026 | Author | First complete baseline of the package |

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md): names, numbers and decisions
- [PRD.md](PRD.md): what we are building and why
- [01-vision-and-scope.md](01-vision-and-scope.md): vision, personas, glossary
- [02-hld-high-level-design.md](02-hld-high-level-design.md): the big picture of every product
