# 15 — Implementation Roadmap

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

This roadmap explains **in what order** the four reference systems get built, and why that order makes sense. Each phase reuses what the previous one proved. The shared platform comes first, then the simplest product, then progressively harder ones. A separate [learner track](#9-learner-track--four-week-personal-study-plan) at the end turns the same material into a four-week personal study plan.

## Table of contents

1. [Guiding principles](#1-guiding-principles)
2. [Phase overview](#2-phase-overview)
3. [Delivery timeline (Gantt)](#3-delivery-timeline-gantt)
4. [Dependencies between phases](#4-dependencies-between-phases)
5. [Phase details and exit criteria](#5-phase-details-and-exit-criteria)
6. [Milestones](#6-milestones)
7. [Team and skills plan](#7-team-and-skills-plan)
8. [Risks and mitigations](#8-risks-and-mitigations)
9. [Learner track — four-week personal study plan](#9-learner-track--four-week-personal-study-plan)
10. [Related documents](#related-documents)

---

## 1. Guiding principles

1. **Platform before products.** Accounts, networking, CI/CD and observability are built once and reused four times.
2. **Simplest product first.** LinkLite exercises the whole delivery pipeline (edge, serverless, DynamoDB, cache, queue, alarms) with very little business logic, so the platform gets tested cheaply.
3. **Each phase adds one new hard problem.** PicShare adds media and fan-out. ChatPulse adds long-lived connections. ShopStack adds money, inventory and multi-service workflows.
4. **Nothing is "done" until its NFRs are verified.** Every phase ends with a load test, an alarm review and a rollback rehearsal ([doc 14](14-non-functional-requirements.md)).
5. **Thin vertical slices.** Each phase ships a working end-to-end path early, then hardens it. It does not finish one layer at a time.

---

## 2. Phase overview

| Phase | Scope | Duration | New capability proven |
|---|---|---|---|
| **0 — Foundations** | AWS Organizations, account baseline, VPC module, GitHub OIDC CI/CD, observability baseline | 3 weeks | Repeatable, secure environments |
| **1 — LinkLite MVP** | Create + redirect + cache + click analytics. Working MVP code lives in [`../mvp/linklite`](../mvp/linklite/README.md) | 4 weeks | Serverless request path, cache-aside, SQS consumer, canary deploy |
| **2 — PicShare** | Pre-signed uploads, image resizer, posts, social graph, hybrid feed | 8 weeks | Media pipeline, CDN, ECS services, event fan-out |
| **3 — ChatPulse** | WebSocket gateway, message store, sync, offline push, presence | 10 weeks (overlaps Phase 2) | Long-lived connections, at-least-once delivery |
| **4 — ShopStack** | Catalog, search, cart, orders, outbox, inventory, payments, recommendations | 13 weeks | Microservices, transactions, idempotent payments |
| **5 — Hardening & DR drills** | Security review, pen test, regional DR drills, cost review | 3 weeks | Every product meets its RTO/RPO in a real drill |

---

## 3. Delivery timeline (Gantt)

```mermaid
gantt
    title Reference systems delivery plan 2027
    dateFormat YYYY-MM-DD
    axisFormat %d %b
    section Phase 0 Foundations
    Accounts, Organizations and guardrails   :p0a, 2027-01-04, 7d
    VPC and network module                   :p0b, after p0a, 7d
    CI-CD with GitHub OIDC                   :p0c, after p0a, 14d
    Observability baseline                   :p0d, after p0b, 7d
    Foundations ready                        :milestone, m0, after p0c p0d, 0d
    section Phase 1 LinkLite MVP
    Create and redirect API                  :p1a, after p0c p0d, 14d
    Redis cache and click analytics          :p1b, after p1a, 7d
    Load test and canary release             :p1c, after p1b, 7d
    LinkLite live                            :milestone, m1, after p1c, 0d
    section Phase 2 PicShare
    Upload pipeline and image resizer        :p2a, after p1c, 21d
    Social graph and posts                   :p2b, after p1c, 21d
    Hybrid feed fan-out                      :p2c, after p2a p2b, 21d
    Beta and performance tuning              :p2d, after p2c, 14d
    PicShare live                            :milestone, m2, after p2d, 0d
    section Phase 3 ChatPulse
    WebSocket gateway and connections        :p3a, 2027-03-15, 21d
    Message store and sync                   :p3b, after p3a, 21d
    Offline push and presence                :p3c, after p3b, 14d
    Soak test with 3M connections            :p3d, after p3c, 14d
    ChatPulse live                           :milestone, m3, after p3d, 0d
    section Phase 4 ShopStack
    Catalog and search                       :p4a, after p2d, 28d
    Cart and pricing                         :p4b, after p2d, 21d
    Orders, outbox and inventory             :p4c, after p4b, 35d
    Payments and webhooks                    :p4d, after p4c, 21d
    Recommendations                          :p4e, after p4a, 28d
    Sale-peak load test                      :p4f, after p4d p4e, 14d
    ShopStack live                           :milestone, m4, after p4f, 0d
    section Phase 5 Hardening and DR
    Security review and pen test             :p5a, after p4f, 14d
    Regional DR drills per product           :p5b, after p4f, 21d
    Cost optimisation review                 :p5c, after p5a, 7d
    Programme complete                       :milestone, m5, after p5b p5c, 0d
```

---

## 4. Dependencies between phases

```mermaid
flowchart LR
    subgraph Platform["Phase 0 - shared platform"]
        Acc["Accounts and guardrails"]
        Net["VPC module<br/>3 tiers x 3 AZs"]
        Cicd["CI-CD with OIDC"]
        Obs["Observability baseline"]
    end
    Acc --> Net
    Acc --> Cicd
    Net --> Obs
    Cicd --> LL["Phase 1<br/>LinkLite"]
    Obs --> LL
    LL -->|"proves serverless,<br/>cache, SQS, canary"| PS["Phase 2<br/>PicShare"]
    LL -->|"proves API Gateway<br/>and Lambda patterns"| CP["Phase 3<br/>ChatPulse"]
    PS -->|"proves ECS services,<br/>SNS fan-out, CDN"| SS["Phase 4<br/>ShopStack"]
    CP --> Hard["Phase 5<br/>Hardening and DR"]
    SS --> Hard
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
    class Acc,Cicd security
    class Net network
    class Obs observe
    class LL edge
    class PS storage
    class CP messaging
    class SS data
    class Hard good
    style Platform fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
```

Phase 3 can start before Phase 2 ends. It depends on LinkLite's API Gateway and Lambda patterns, not on PicShare. Phase 4 waits for PicShare because it reuses the ECS service template, the SNS → SQS fan-out module and the CloudFront image pipeline.

---

## 5. Phase details and exit criteria

### Phase 0 — Foundations (4 Jan → 24 Jan 2027)

| Work item | Output |
|---|---|
| AWS Organizations with `dev`, `staging`, `prod`, `shared-services`, `security-audit` accounts | Service control policies (deny leaving the org, deny disabling CloudTrail, region allow-list `ap-south-1` and `ap-southeast-1`) |
| Terraform `network` module | VPC `10.0.0.0/16`, public / private-app / isolated subnets in 3 AZs, NAT gateways, S3 and DynamoDB gateway endpoints |
| CI/CD | GitHub Actions with OIDC role `gha-deploy-role`, ECR in `shared-services`, plan-on-PR / apply-on-merge |
| Observability baseline | `observability` module: log retention, dashboard template, SNS `ops-alerts` topic, X-Ray and ADOT defaults |

**Exit criteria:** an empty "hello" service deploys to all three environments from a pull request with no manual steps. Security Hub foundational checks pass. Nightly drift detection is green.

### Phase 1 — LinkLite MVP (25 Jan → 21 Feb 2027)

| Work item | Output |
|---|---|
| Create + redirect API | `POST /v1/links`, `GET /{short_code}` on API Gateway + Lambda + DynamoDB `links`, `id_ranges` |
| Cache + analytics | Redis cache-aside, SQS `linklite-click-events`, `click-aggregator` → `link_daily_stats` |
| Release | Canary 5 % for 10 min via Lambda alias, automatic rollback on alarms |
| Reference code | Runnable MVP in [`../mvp/linklite`](../mvp/linklite/README.md): Base62 + permutation codes, cache-aside, rate limiting, click events, tests |

**Exit criteria:** NFR-PERF-01/02 and NFR-SCAL-01 met in a load test at 12,000 req/s. Redis hit ratio ≥ 90 %. A rollback rehearsal finishes in under 5 minutes.

### Phase 2 — PicShare (22 Feb → 18 Apr 2027)

| Work item | Output |
|---|---|
| Upload pipeline | `POST /v1/uploads` pre-signed URLs, S3 originals bucket, `image-resizer` Lambda (thumb 150 px / medium 640 px / large 1080 px), CloudFront `img.picshare.example` |
| Social graph and posts | `user-service`, `social-graph-service`, `post-service` on ECS Fargate; RDS `users`, `follows`; DynamoDB `posts`, `likes`, `comments` |
| Hybrid feed | SNS `picshare-post-events` → SQS `picshare-feed-fanout` → fan-out workers; celebrity pull path above 100,000 followers; Redis feed page cache |
| Beta | Closed beta, load test at 10,000 feed req/s, feed-latency tuning |

**Exit criteria:** feed p95 ≤ 300 ms at peak load. Upload → visible p95 ≤ 10 s. A celebrity post (simulated 5 M followers) causes no fan-out backlog alarm.

### Phase 3 — ChatPulse (15 Mar → 23 May 2027)

| Work item | Output |
|---|---|
| WebSocket gateway | API Gateway WebSocket API, `$connect` JWT validation, `connections` table, `$disconnect` |
| Message store and sync | `messages`, `conversations`, `conversation_members`; idempotent `sendMessage` on `client_msg_id`; `GET /v1/sync` |
| Offline push and presence | `pending_deliveries`, SQS `chatpulse-offline-push`, SNS mobile push, Redis presence |
| Soak test | 3 M simulated connections for 24 h, 1 M-client reconnect storm |

**Exit criteria:** delivery p95 ≤ 500 ms. Zero acknowledged messages lost in the reconciliation job. Connection-rate quota raised and verified.

### Phase 4 — ShopStack (19 Apr → 18 Jul 2027)

| Work item | Output |
|---|---|
| Catalog and search | `catalog-service`, `search-service`, OpenSearch `products` index fed from EventBridge `catalog.product_updated` |
| Cart | `cart-service` on DynamoDB `carts` with guest-cart TTL |
| Orders and inventory | `order-service` with transactional outbox, SNS `shopstack-order-events` → SQS queues + DLQs, `inventory-service` conditional reservations with 15-minute expiry |
| Payments | `payment-service` with idempotency keys, external payment provider, signed webhook verification |
| Recommendations | SageMaker endpoint with a 120 ms timeout and a "popular in category" fallback |
| Sale-peak rehearsal | 100 orders/s for 2 h, flash-sale SKU contention test |

**Exit criteria:** 0 oversold units and 0 duplicate charges across the rehearsal. Order API availability ≥ 99.95 % during the test. Every DLQ is empty, or it has a documented replay.

### Phase 5 — Hardening & DR drills (19 Jul → 8 Aug 2027)

| Work item | Output |
|---|---|
| Security review and pen test | Threat-model refresh, third-party penetration test, findings fixed |
| DR drills | Regional failover to `ap-southeast-1` per product, measured against RTO/RPO |
| Cost review | Savings Plans purchase from baseline data, lifecycle and idle-resource clean-up |

**Exit criteria:** every product meets its RTO/RPO in a real drill. No critical or high pen-test findings remain open. Unit-cost dashboard published.

---

## 6. Milestones

| ID | Milestone | Target date | Evidence |
|---|---|---|---|
| M0 | Foundations ready | 25 Jan 2027 | Pipeline demo + Security Hub report |
| M1 | LinkLite live | 22 Feb 2027 | Load-test report, canary rollback rehearsal |
| M2 | PicShare live | 19 Apr 2027 | Feed latency dashboard, celebrity fan-out test |
| M3 | ChatPulse live | 24 May 2027 | Soak-test report, message reconciliation report |
| M4 | ShopStack live | 19 Jul 2027 | Sale-peak rehearsal report (0 oversold, 0 duplicate charges) |
| M5 | Programme complete | 9 Aug 2027 | DR drill reports, pen-test closure, cost review |

---

## 7. Team and skills plan

| Role | Count | Phases | Key skills |
|---|---|---|---|
| Platform / DevOps engineer | 2 | 0 → 5 | Terraform, AWS Organizations, networking, GitHub Actions, observability |
| Backend engineer (serverless) | 2 | 1, 3 | Lambda, API Gateway (REST + WebSocket), DynamoDB modelling |
| Backend engineer (services) | 3 | 2, 4 | ECS Fargate, PostgreSQL, SNS/SQS, idempotency, outbox pattern |
| Frontend / mobile engineer | 2 | 1 → 4 | Static hosting on S3 + CloudFront, pre-signed uploads, WebSocket clients |
| Data / ML engineer | 1 | 4 | OpenSearch, SageMaker, feature pipelines |
| Site reliability engineer | 1 | 1 → 5 | SLOs, load and chaos testing, incident response, DR drills |
| Security engineer (shared) | 0.5 | 0, 5 | IAM, KMS, WAF, threat modelling, payment-data scope |

---

## 8. Risks and mitigations

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Service quotas (API Gateway connections, Lambda concurrency) block a launch | Medium | High | Quota review is part of every phase's exit checklist. Request increases two weeks early |
| R2 | Hot DynamoDB partitions from a poor key choice | Medium | High | Access-pattern review before table creation. Load test with realistic key distribution |
| R3 | Celebrity posts overwhelm fan-out | Medium | Medium | Hybrid fan-out threshold (100,000 followers), queue-age alarm, autoscaled workers |
| R4 | Payment provider outage during a sale | Low | High | Orders stay `PAYMENT_PROCESSING` and retry with the same idempotency key; reservations expire after 15 min; status page messaging |
| R5 | Schedule slip in ShopStack (largest phase) | Medium | Medium | Recommendations is optional for launch (fallback exists). Scope can move to post-launch |
| R6 | DR drill reveals untested dependencies | Medium | High | Drills run in staging first. Runbooks updated after every drill |
| R7 | Cost overrun from media egress | Medium | Medium | CloudFront caching, image size discipline, Budgets alerts at 80 % |
| R8 | Skills gap in WebSocket and event-driven design | Medium | Medium | Pairing, internal design reviews, LinkLite as a training ground |

---

## 9. Learner track — four-week personal study plan

The same material, rearranged for one person learning system design. Plan for 1–2 hours a day. Each week builds on the last.

```mermaid
timeline
    title Four-week system design learner track
    Week 1 - AWS fundamentals : EC2, Auto Scaling and load balancers : S3, EBS and EFS : RDS and DynamoDB : IAM and VPC basics
    Week 2 - Distributed systems : Caching and TTLs : Queues, pub-sub and events : Microservices vs monolith : Database scaling and networking
    Week 3 - Practise designs : URL shortener : Photo-sharing app : Chat app : E-commerce store : Video streaming app
    Week 4 - Design every day : One system per day with a timer : Explain aloud and draw it : Walk through failure scenarios : Record yourself and review
```

| Week | Focus | Daily routine | Done when you can… |
|---|---|---|---|
| **1 — Fundamentals** | EC2, Auto Scaling, load balancers (ALB / NLB / GWLB), S3 / EBS / EFS, RDS, DynamoDB, IAM, VPC | Read one study-guide chapter, then sketch the service and its main settings from memory | Explain each service in two sentences and say when you would **not** use it |
| **2 — Distributed systems** | Caching, queues and messaging (SQS / SNS / EventBridge), microservices, database scaling (replicas, sharding), networking (subnets, security groups, DNS, CDN) | Read, then answer: "what breaks if this component fails?" | Draw cache-aside, a queue with a DLQ and a three-tier VPC without notes |
| **3 — Practise designs** | URL shortener, photo-sharing app, chat app, e-commerce store, video streaming app | One design per day. Start from requirements and traffic numbers, then architecture, then trade-offs | Justify **why** every box is on the diagram, not just name it |
| **4 — Design every day** | Mixed systems, mock-interview conditions | Set a 45-minute timer, draw the design, explain it out loud, discuss failure scenarios and trade-offs, record yourself and note where the explanation was weak | Finish a clear design in 45 minutes and handle "what if X fails?" calmly |

**Questions to ask about every design:** Why is this component here? What problem does it solve? What happens when it fails? How does it scale? Is it secure? Is it cost-efficient?

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md): names, traffic numbers and decisions used by every phase
- [14-non-functional-requirements.md](14-non-functional-requirements.md): the NFRs each phase must verify
- [13-deployment-and-infrastructure.md](13-deployment-and-infrastructure.md): environments, pipelines and DR mechanics
- [16-architecture-decision-records.md](16-architecture-decision-records.md): decisions taken before each phase
- [`../mvp/linklite`](../mvp/linklite/README.md): the runnable Phase 1 MVP
- [Study guide](../study-guide/README.md): chapters referenced by the learner track
