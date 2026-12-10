# 14 — Non-Functional Requirements

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

Functional requirements say **what** a system does: shorten a link, post a photo, send a message, place an order. Non-functional requirements (NFRs) say **how well** it must do it: how fast, how often it may fail, how much load it absorbs, how safely it stores data and how much it may cost. This document turns those qualities into numbered, measurable targets. Each target comes with a way to prove it is being met.

## Table of contents

1. [How to read this document](#1-how-to-read-this-document)
2. [NFR catalogue](#2-nfr-catalogue)
3. [Performance budgets per request path](#3-performance-budgets-per-request-path)
4. [Availability maths and error budgets](#4-availability-maths-and-error-budgets)
5. [Capacity planning per product](#5-capacity-planning-per-product)
6. [Observability](#6-observability)
7. [Cost model](#7-cost-model)
8. [Verification and review cadence](#8-verification-and-review-cadence)
9. [Related documents](#related-documents)

---

## 1. How to read this document

| Term | Plain-English meaning |
|---|---|
| **p95 / p99 latency** | 95 % (or 99 %) of requests finish faster than this number. It describes the slow tail that real users notice, which an average hides. |
| **Availability** | The share of requests (or minutes) in which the service works correctly. 99.95 % allows about 21.6 minutes of failure in a 30-day month. |
| **Error budget** | The amount of failure the SLO permits: `100 % − SLO`. When the budget is spent, releases slow down and reliability work comes first. |
| **RTO / RPO** | How long recovery may take after a disaster (RTO), and how much recent data we may lose, measured in time (RPO). |
| **Verification** | The test, metric or review that proves the requirement is met: a load test, a CloudWatch alarm, a game-day drill, an audit. |

Product codes follow the canonical reference: **LL** LinkLite, **PS** PicShare, **CP** ChatPulse, **SS** ShopStack. "All" means every product.

---

## 2. NFR catalogue

### 2.1 Performance (NFR-PERF)

| ID | Requirement | Target | Applies to | Verification |
|---|---|---|---|---|
| NFR-PERF-01 | Redirect latency, server-side | p99 ≤ **100 ms** | LL | CloudWatch `IntegrationLatency` + CloudFront origin latency; k6 load test at 12,000 req/s |
| NFR-PERF-02 | Create-link latency | p99 ≤ **300 ms** | LL | API Gateway `Latency` metric; load test at 120 req/s |
| NFR-PERF-03 | Feed API latency | p95 ≤ **300 ms** | PS | ALB `TargetResponseTime` p95; X-Ray trace sampling |
| NFR-PERF-04 | Upload → visible in feed | p95 ≤ **10 s** | PS | Custom metric `PostReadyLatency` (S3 `ObjectCreated` → `post.ready`) |
| NFR-PERF-05 | Online message delivery latency | p95 ≤ **500 ms** | CP | Custom metric from server ack to recipient `DELIVERED` ack |
| NFR-PERF-06 | Product page latency | p95 ≤ **400 ms** | SS | Real-user monitoring + ALB `TargetResponseTime` |
| NFR-PERF-07 | Search latency | p95 ≤ **500 ms** | SS | OpenSearch `SearchLatency` + search-service span duration |
| NFR-PERF-08 | Static asset delivery from edge | CloudFront cache hit ratio ≥ **90 %** | PS, SS, LL web app | CloudFront `CacheHitRate` |
| NFR-PERF-09 | Hot-path cache effectiveness | Redis hit ratio ≥ **90 %** (LL), ≥ **80 %** (PS feed pages, SS product pages) | LL, PS, SS | ElastiCache `CacheHitRate` |
| NFR-PERF-10 | Cold-start impact on user paths | ≤ **1 %** of invocations cold on redirect and `sendMessage` | LL, CP | Lambda `Init Duration` log metric; provisioned concurrency sized from it |

### 2.2 Availability (NFR-AVAIL)

| ID | Requirement | Target | Applies to | Verification |
|---|---|---|---|---|
| NFR-AVAIL-01 | Redirect success rate | **99.95 %** (rolling 30 days) | LL | SLI = non-5xx redirects ÷ all redirects |
| NFR-AVAIL-02 | API availability | **99.9 %** | PS | SLI from ALB 5xx vs total |
| NFR-AVAIL-03 | WebSocket connect success | **99.95 %** | CP | `$connect` success ÷ attempts |
| NFR-AVAIL-04 | Order-placement API availability | **99.95 %** | SS | SLI on `POST /v1/orders` |
| NFR-AVAIL-05 | No single-AZ dependency | Every tier runs in ≥ **2 AZs** (3 for prod data stores) | All | Terraform policy check + quarterly AZ-evacuation game day |
| NFR-AVAIL-06 | Disaster recovery | RTO/RPO per product: LL ≤ 5 min / ≤ 1 min · CP ≤ 15 min / ≤ 1 min · SS ≤ 30 min / ≤ 5 min · PS ≤ 2 h / ≤ 15 min | All | Twice-yearly regional failover drill ([doc 13](13-deployment-and-infrastructure.md)) |
| NFR-AVAIL-07 | Zero-downtime deployments | No SLO breach caused by a release | All | Blue/green, canary and rolling with automatic rollback on alarms |
| NFR-AVAIL-08 | Soft dependencies degrade gracefully | A cache or recommendation outage must not fail the core request | LL, PS, SS | Chaos test: stop Redis / SageMaker endpoint in staging |

### 2.3 Reliability and data integrity (NFR-REL)

| ID | Requirement | Target | Applies to | Verification |
|---|---|---|---|---|
| NFR-REL-01 | Acknowledged chat messages lost | **0** | CP | Message is acked only after DynamoDB write succeeds; reconciliation job compares acks vs store |
| NFR-REL-02 | Oversold units | **0** | SS | Custom metric `OversoldUnits` must stay 0; conditional update ([ADR-014](16-architecture-decision-records.md#adr-014)) |
| NFR-REL-03 | Duplicate charges | **0** | SS | Unique `idempotency_key` on `payments`; provider idempotency; daily ledger reconciliation |
| NFR-REL-04 | Idempotent consumers | Re-delivering any SQS message causes **no** duplicate business effect | All | Contract test replays each event twice |
| NFR-REL-05 | Poison messages isolated | Every queue has a DLQ, `maxReceiveCount = 5`, alarm on depth > 0 | All | Terraform module enforces; alarm inventory audit |
| NFR-REL-06 | Event publishing never lost | Order events published via transactional outbox; outbox lag p99 ≤ **5 s** | SS | `OutboxUnpublishedAge` metric |
| NFR-REL-07 | Backups | Automated backups + point-in-time recovery on every RDS and DynamoDB table; restore tested quarterly | All | AWS Backup reports + restore drill |
| NFR-REL-08 | Media durability | Originals stored in S3 Standard with versioning and cross-region replication | PS, CP, SS | S3 replication metrics |

### 2.4 Scalability (NFR-SCAL)

| ID | Requirement | Target | Applies to | Verification |
|---|---|---|---|---|
| NFR-SCAL-01 | Peak redirect throughput | **12,000 req/s** sustained for 1 h | LL | Load test |
| NFR-SCAL-02 | Peak feed throughput | **10,000 req/s** | PS | Load test |
| NFR-SCAL-03 | Peak upload rate | **300 uploads/s** with resize backlog ≤ 60 s | PS | Load test + `ApproximateAgeOfOldestMessage` |
| NFR-SCAL-04 | Concurrent WebSocket connections | **3 M** at peak; reconnect storm of 1 M clients absorbed in ≤ 10 min | CP | Soak test + API Gateway quota review |
| NFR-SCAL-05 | Peak message rate | **25,000 msg/s** | CP | Load test |
| NFR-SCAL-06 | Sale-peak orders | **100 orders/s** for 2 h with no SLO breach | SS | Sale rehearsal load test |
| NFR-SCAL-07 | Elastic compute | Scale-out from baseline to peak in ≤ **5 min** without manual action | PS, SS | Target-tracking policies; step-load test |
| NFR-SCAL-08 | Data growth headroom | Every data store has ≥ **12 months** of growth headroom before re-architecture | All | Quarterly capacity review (§5) |

### 2.5 Security (NFR-SEC)

| ID | Requirement | Target | Applies to | Verification |
|---|---|---|---|---|
| NFR-SEC-01 | Encryption in transit | TLS 1.2+ on every external and internal hop | All | AWS Config rules, ALB/CloudFront security policies |
| NFR-SEC-02 | Encryption at rest | KMS customer-managed key per product on every data store | All | AWS Config `encrypted-volumes`, `rds-storage-encrypted`, S3 default encryption |
| NFR-SEC-03 | No long-lived credentials | 0 IAM users with access keys in workload accounts; CI uses OIDC | All | IAM Access Analyzer + Security Hub control |
| NFR-SEC-04 | Least privilege | Every role scoped to named resources; no `*:*` policies | All | IAM Access Analyzer unused-access findings reviewed monthly |
| NFR-SEC-05 | Databases private | No data store reachable from the internet | All | Security Hub, Config rule `rds-instance-public-access-check` |
| NFR-SEC-06 | Edge protection | WAF managed rule groups + rate-based rules on every public endpoint; Shield Standard everywhere, Shield Advanced on SS | All | WAF logs, Firewall Manager |
| NFR-SEC-07 | Secrets hygiene | 0 secrets in code or images; DB credentials rotated every 30 days | All | Secret scanning in CI + Secrets Manager rotation status |
| NFR-SEC-08 | Payment data scope | Card data never touches ShopStack systems (provider-hosted fields) | SS | Data-flow review each release |
| NFR-SEC-09 | Abuse prevention | Malicious or phishing destinations rejected at link creation | LL | URL reputation check + blocked-domain list hit metrics |

### 2.6 Observability (NFR-OBS)

| ID | Requirement | Target | Applies to | Verification |
|---|---|---|---|---|
| NFR-OBS-01 | Golden-signal dashboards | Latency, traffic, errors and saturation dashboard per service | All | Dashboard-as-code in Terraform |
| NFR-OBS-02 | Structured logs | JSON logs with `trace_id`, `request_id`, `user_id` (hashed) on 100 % of requests | All | Log schema check in CI |
| NFR-OBS-03 | Distributed tracing | X-Ray/OpenTelemetry traces across every hop; ≥ 5 % sampling, 100 % on errors | All | Trace completeness report |
| NFR-OBS-04 | SLO burn-rate alerts | Multi-window burn-rate alerts for every SLO in the canonical reference | All | Alarm inventory vs SLO list |
| NFR-OBS-05 | Runbooks | Every paging alarm links to a runbook | All | Alarm description lint |
| NFR-OBS-06 | Log retention | 30 days hot in CloudWatch Logs, 1 year in S3 (Glacier after 90 days) | All | Log group retention policy check |

### 2.7 Cost (NFR-COST)

| ID | Requirement | Target | Applies to | Verification |
|---|---|---|---|---|
| NFR-COST-01 | Budgets and alerts | AWS Budgets per product and environment; alert at 80 % actual and 100 % forecast | All | Budgets configuration |
| NFR-COST-02 | Tagging | 100 % of resources tagged `product`, `env`, `owner`, `cost-center` | All | Tag policy in AWS Organizations |
| NFR-COST-03 | Commitment coverage | ≥ **70 %** of steady compute covered by Savings Plans after 3 months of baseline data | All | Cost Explorer coverage report |
| NFR-COST-04 | Storage lifecycle | Originals older than 30 days → S3 Standard-IA; older than 180 days → Glacier Instant Retrieval | PS, CP | S3 Storage Lens |
| NFR-COST-05 | Idle resources | 0 unattached EBS volumes, idle load balancers or unused Elastic IPs older than 7 days | All | Weekly Trusted Advisor / Compute Optimizer review |
| NFR-COST-06 | Non-prod schedules | `dev` and `staging` compute scaled to zero outside working hours | All | EventBridge Scheduler rules |
| NFR-COST-07 | Unit cost tracking | Cost per 1 M redirects, per 1 K uploads, per 1 M messages, per order reported monthly | All | Cost and Usage Report + Athena |

### 2.8 Maintainability and operability (NFR-MAINT)

| ID | Requirement | Target | Applies to | Verification |
|---|---|---|---|---|
| NFR-MAINT-01 | Infrastructure as Code | 100 % of prod infrastructure in Terraform; no console changes (drift = 0) | All | Nightly `terraform plan` drift check |
| NFR-MAINT-02 | Automated tests | ≥ 80 % line coverage on domain logic; contract tests on every API and event | All | CI gate |
| NFR-MAINT-03 | Deployment frequency | Any service deployable on demand, multiple times per day | All | DORA metrics |
| NFR-MAINT-04 | Change failure rate | ≤ **15 %** | All | DORA metrics |
| NFR-MAINT-05 | Mean time to restore | ≤ **30 min** for SEV-2 incidents | All | Incident records |
| NFR-MAINT-06 | Dependency hygiene | Critical CVEs patched within 7 days | All | ECR image scanning + Dependabot |
| NFR-MAINT-07 | Documentation | ADR for every significant decision; this package updated each release | All | PR checklist |

---

## 3. Performance budgets per request path

A latency SLO is only reachable if every hop knows its share. A **latency budget** splits the end-to-end target across components and keeps some headroom for the unexpected.

### 3.1 LinkLite redirect — p99 ≤ 100 ms (server-side)

```mermaid
flowchart LR
    User["User clicks<br/>lnk.example/aZ3kQ9x"] --> Edge["CloudFront + WAF<br/>budget 10 ms"]
    Edge --> Api["API Gateway REST<br/>budget 15 ms incl. origin hop"]
    Api --> Fn["Lambda redirect<br/>budget 15 ms warm"]
    Fn --> Cache["ElastiCache Redis GET<br/>budget 2 ms, hit 90 %+"]
    Fn -.->|"cache miss only"| Db["DynamoDB GetItem<br/>budget 10 ms"]
    Fn -.->|"best effort, 50 ms timeout"| Queue["SQS click event<br/>budget 10 ms"]
    Fn --> Reply["302 Location header<br/>headroom 38 ms"]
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
    class User client
    class Edge,Api edge
    class Fn compute
    class Cache cache
    class Db data
    class Queue messaging
    class Reply good
```

| Hop | Budget | Notes |
|---|---|---|
| CloudFront + WAF evaluation | 10 ms | TLS sessions reused at the edge; WAF managed rules evaluated in-line |
| API Gateway (incl. edge → region hop) | 15 ms | Regional endpoint in `ap-south-1` |
| Lambda execution (warm) | 15 ms | Provisioned concurrency keeps cold starts under 1 % (NFR-PERF-10) |
| Redis `GET` | 2 ms | ≥ 90 % of lookups end here |
| DynamoDB `GetItem` (miss path only) | 10 ms | Eventually consistent read; result written back to Redis |
| SQS `SendMessage` (click event) | 10 ms | Strict 50 ms client timeout; on failure the click is dropped, never the redirect |
| **Headroom** | **38 ms** | Absorbs GC pauses, retries and network jitter |
| **Total** | **100 ms** | |

### 3.2 PicShare home feed — p95 ≤ 300 ms

```mermaid
flowchart TB
    App["Mobile app<br/>GET /v1/feed"] --> Alb["ALB<br/>5 ms"]
    Alb --> Feed["feed-service on ECS Fargate"]
    Feed --> Page["Redis feed page cache<br/>5 ms on hit"]
    Feed -->|"cache miss"| Push["Query feed_items<br/>pushed posts 20 ms"]
    Feed -->|"cache miss"| Celebs["Followed celebrities set<br/>Redis 5 ms"]
    Celebs --> Pull["Parallel Query posts GSI<br/>max 50 celebrities 40 ms"]
    Push --> Merge["Merge and rank<br/>10 ms"]
    Pull --> Merge
    Merge --> Hydrate["BatchGetItem posts<br/>25 ms"]
    Hydrate --> Resp["JSON page + CDN image URLs<br/>10 ms, headroom 170 ms"]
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
    class App client
    class Alb network
    class Feed,Merge compute
    class Page,Celebs cache
    class Push,Pull,Hydrate data
    class Resp good
```

The cache-miss path costs about 130 ms, which leaves around 170 ms of headroom inside the 300 ms target. The celebrity pull step is the variable part. It is capped at 50 followed celebrities per request, and any extra celebrities are served from a pre-merged "celebrity digest" kept in Redis.

### 3.3 Other critical paths

| Path | Target | Budget breakdown |
|---|---|---|
| **ChatPulse** online delivery | p95 ≤ 500 ms | Sender network to API Gateway 60 ms · `sendMessage` Lambda 20 ms · DynamoDB `PutItem` 10 ms · `connections` query 10 ms · `@connections` POST 30 ms · recipient network 100 ms · **headroom 270 ms** |
| **ShopStack** product page | p95 ≤ 400 ms | CloudFront 20 ms · ALB 5 ms · catalog-service (Redis hit 5 ms, miss RDS 30 ms) · inventory availability from Redis 5 ms · recommendations call with **120 ms timeout** (falls back to "popular in category") · render 40 ms · **headroom ≈ 175 ms** |
| **ShopStack** search | p95 ≤ 500 ms | ALB 5 ms · search-service 15 ms · OpenSearch query 150 ms · availability enrichment 30 ms · **headroom 300 ms** |
| **ShopStack** place order (`202 Accepted`) | p99 ≤ 800 ms | Validate cart 50 ms · one RDS transaction (order + items + outbox) 60 ms · response 10 ms. Payment runs **after** the response, asynchronously |
| **PicShare** upload → visible | p95 ≤ 10 s | Direct S3 upload (client-bound) · S3 event 1 s · resize 3 sizes 3 s · `post.ready` publish 0.5 s · fan-out for normal authors 3 s · headroom 2.5 s |

---

## 4. Availability maths and error budgets

### 4.1 Serial and parallel components

When components are in **series**, the request needs all of them, so availabilities multiply and the total is always **lower** than the weakest link. When components are in **parallel** (redundant), the request fails only if all copies fail together, so the total is **higher** than any single copy.

- Serial: `A_total = A1 × A2 × … × An`
- Parallel: `A_total = 1 − (1 − A1) × (1 − A2) × … × (1 − An)`

```mermaid
flowchart LR
    subgraph Serial["Serial chain - every hop must work"]
        S1["API Gateway<br/>99.95 %"] --> S2["Lambda<br/>99.95 %"] --> S3["DynamoDB<br/>99.99 %"]
    end
    subgraph Parallel["Parallel - any one region is enough"]
        P1["Region Mumbai path<br/>99.89 %"]
        P2["Region Singapore path<br/>99.89 %"]
    end
    Serial -->|"0.9995 x 0.9995 x 0.9999"| R1["About 99.89 % per region"]
    Parallel -->|"1 - 0.0011 x 0.0011"| R2["About 99.9999 % for two regions"]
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
    class S1 edge
    class S2 compute
    class S3 data
    class P1,P2 compute
    class R1 bad
    class R2 good
    style Serial fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
    style Parallel fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
```

**Worked example: LinkLite.** These component figures are illustrative design assumptions, not quoted AWS SLAs.

1. One region, serial path (API Gateway 99.95 % × Lambda 99.95 % × DynamoDB 99.99 %) ≈ **99.89 %**. That is below the 99.95 % SLO, so a single region cannot meet the target on paper.
2. Redis is deliberately **not** in the serial chain. If the cache fails, the Lambda falls back to DynamoDB, so a cache outage costs latency but not availability (NFR-AVAIL-08).
3. With two active regions behind Route 53 latency routing and health checks: `1 − (1 − 0.9989)² ≈ 99.9999 %`. Multiply by the global edge (CloudFront ≈ 99.99 %) and the redirect path lands at about **99.99 %**. That comfortably meets 99.95 %, and it is why [ADR-020](16-architecture-decision-records.md#adr-020) makes LinkLite active-active.
4. The parallel formula assumes the two regions fail **independently**. A shared dependency, such as one bad deployment pushed to both regions at once, breaks that assumption. For this reason, releases go to one region at a time ([doc 13](13-deployment-and-infrastructure.md)).

### 4.2 Error budgets

| SLO | Allowed failure per 30-day month | Per quarter | Per year |
|---|---|---|---|
| 99.5 % | 216 min (3 h 36 min) | 10.8 h | 43.8 h |
| **99.9 %** (PS API) | **43.2 min** | 2.16 h | 8.76 h |
| **99.95 %** (LL, CP connect, SS orders) | **21.6 min** | 64.8 min | 4.38 h |
| 99.99 % | 4.32 min | 12.96 min | 52.6 min |
| 99.999 % | 26 s | 78 s | 5.26 min |

**Error-budget policy.** While more than 50 % of the monthly budget remains, teams release freely. Between 50 % and 0 %, releases need on-call approval and must include a rollback plan. Once the budget is spent, only reliability fixes and security patches ship until the 30-day window recovers.

---

## 5. Capacity planning per product

All figures come from the traffic assumptions in the canonical reference. The sizing gives a **starting point** that load tests then confirm. It is not a final answer.

### 5.1 LinkLite

| Dimension | Calculation | Result |
|---|---|---|
| Peak redirects | given | 12,000 req/s |
| Lambda concurrency (redirect) | 12,000 req/s × 20 ms average duration | ≈ 240 concurrent; provision 300, reserve 1,000 |
| Redis working set | 20 % hot links × 100 M × ≈ 250 B | ≈ 5 GB → 2 shards × (1 primary + 1 replica) `cache.r7g.large` |
| DynamoDB reads at peak | 10 % miss × 12,000 req/s | ≈ 1,200 reads/s (≈ 600 RCU, eventually consistent), on-demand mode |
| DynamoDB writes | 1 M links/day, peak 10× average | ≈ 120 writes/s peak |
| Storage | 100 M × 0.5 KB (+ GSI) | ≈ 50 GB + ≈ 15 GB GSI |
| Click events | 1 message per redirect | Up to 12,000 SQS sends/s; aggregator Lambda consumes in batches of 100 |
| Code space | 62⁷ | ≈ 3.5 trillion codes; at 1 M/day that lasts ~9,600 years |

### 5.2 PicShare

| Dimension | Calculation | Result |
|---|---|---|
| Originals stored per day | 2 M uploads × 2 MB | ≈ 4 TB/day (≈ 120 TB/month before lifecycle) |
| Derived images per day | 3 sizes ≈ 0.5 MB total per photo | ≈ 1 TB/day |
| Resizer concurrency | 300 uploads/s peak × 2 s | ≈ 600 concurrent Lambda executions |
| Feed tasks | 10,000 req/s ÷ ≈ 500 req/s per task, + 50 % headroom | ≈ 30 Fargate tasks (2 vCPU / 4 GB) at peak, 8 at baseline |
| Fan-out writes | 2 M posts/day × ≈ 200 followers (non-celebrities) | ≈ 400 M `feed_items` writes/day ≈ 4,600/s average, ≈ 23,000/s peak |
| Social graph | 60 M registered users × 150 follows | ≈ 9 B `follows` rows (≈ 2 TB with indexes). This is the **trigger for partitioning** `follows` by `follower_id` ([doc 17](17-resilience-and-scaling-patterns.md#4-sharding)) |
| CDN egress | 200 M feed loads × ≈ 12 thumbnails × 30 KB | ≈ 72 TB/month from CloudFront (largest cost line, see §7) |

### 5.3 ChatPulse

| Dimension | Calculation | Result |
|---|---|---|
| Concurrent connections | given | 3 M at peak. Raise the API Gateway connection-rate quota **before** launch |
| Reconnect storm | 1 M clients reconnecting with jittered backoff over 10 min | ≈ 1,700 new connections/s needed. Clients use exponential backoff with full jitter |
| `sendMessage` Lambda concurrency | 25,000 msg/s × 50 ms | ≈ 1,250 concurrent |
| `@connections` posts | 25,000 msg/s × ≈ 1.3 online recipients | ≈ 33,000 posts/s at peak |
| DynamoDB `messages` writes | 25,000/s peak, items < 1 KB | ≈ 25,000 WCU/s, on-demand mode with pre-warming before launch |
| Message storage | 500 M/day × ≈ 0.5 KB incl. overhead | ≈ 250 GB/day ≈ 7.5 TB/month. Retention policy: 1 year online, then archived to S3 |

### 5.4 ShopStack

| Dimension | Calculation | Result |
|---|---|---|
| Product views at sale peak | 1,200 req/s × 10 | 12,000 req/s; ≥ 95 % served by CloudFront + Redis, so ≤ 600 req/s reach RDS |
| Search | 20 M/day, peak 10× average | ≈ 2,300 queries/s → OpenSearch 6 data nodes (`r6g.xlarge`) across 3 AZs + 3 dedicated masters |
| Orders | 100 orders/s × ≈ 10 row writes each | ≈ 1,000 writes/s on the orders schema (`db.r7g.2xlarge` Multi-AZ, ~40 % headroom) |
| Inventory hot spots | Flash-sale SKUs updated by many buyers at once | Row-level contention. Keep transactions short; queue-based admission for flash sales |
| Carts | 2 M DAU × ≈ 3 items | ≈ 6 M items, trivial for DynamoDB on-demand |
| Product images | 10 M products × 6 images × 300 KB | ≈ 18 TB in S3, served via CloudFront |

---

## 6. Observability

### 6.1 Three pillars and the golden signals

| Pillar | Answers | AWS tooling |
|---|---|---|
| **Metrics** | *What* is happening right now? | CloudWatch metrics, Embedded Metric Format, Container Insights, Lambda Insights |
| **Logs** | *What* happened in detail? | CloudWatch Logs (JSON), Logs Insights queries, S3 archive |
| **Traces** | *Where* did the time go across services? | AWS X-Ray, OpenTelemetry via the ADOT collector |

For every service we watch the four **golden signals**: **latency** (how long), **traffic** (how much), **errors** (how often it fails) and **saturation** (how full it is, such as CPU, connections or queue age).

```mermaid
flowchart LR
    subgraph Workloads["Workloads"]
        L["Lambda functions"]
        E["ECS Fargate services"]
        D["RDS, DynamoDB, Redis, SQS"]
    end
    L --> Adot["ADOT collector<br/>OpenTelemetry"]
    E --> Adot
    Adot --> Cw["CloudWatch<br/>metrics and logs"]
    Adot --> Xr["AWS X-Ray<br/>traces"]
    D --> Cw
    Cw --> Dash["Dashboards<br/>golden signals per service"]
    Cw --> Alarm["SLO burn-rate alarms"]
    Alarm --> Topic["SNS ops-alerts topic"]
    Topic --> Pager["On-call pager"]
    Topic --> Chat["Team chat channel"]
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
    class L,E compute
    class D data
    class Adot,Cw,Xr,Dash,Alarm observe
    class Topic messaging
    class Pager,Chat external
    style Workloads fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
```

### 6.2 SLI, SLO and SLA

| Term | Definition | Example (ShopStack order placement) |
|---|---|---|
| **SLI**: service level indicator | A measured ratio of good events to valid events | Successful `POST /v1/orders` responses ÷ all valid requests |
| **SLO**: service level objective | The internal target for the SLI over a window | 99.95 % over a rolling 30 days |
| **SLA**: service level agreement | An external promise to customers, with consequences such as service credits | 99.9 % monthly. It is set **looser** than the SLO so that we miss our own target long before we break a promise |

### 6.3 Burn-rate alerting

Alerting on "error rate > X %" either pages too often or too late. A **burn rate** compares how fast the error budget is being spent against the rate that would spend it exactly over 30 days. A burn rate of 1 spends the whole budget in 30 days. A burn rate of 14.4 spends 2 % of it in a single hour.

```mermaid
flowchart TB
    Start["Every minute: compute error ratio<br/>over 5 min, 1 h, 6 h and 3 days"] --> Fast{"Burn rate 14.4 or more<br/>over 1 h AND 5 min?"}
    Fast -->|"yes"| Page1["PAGE now<br/>2 % of budget gone in 1 h"]
    Fast -->|"no"| Medium{"Burn rate 6 or more<br/>over 6 h AND 30 min?"}
    Medium -->|"yes"| Page2["PAGE<br/>5 % of budget gone in 6 h"]
    Medium -->|"no"| Slow{"Burn rate 1 or more<br/>over 3 days AND 6 h?"}
    Slow -->|"yes"| Ticket["TICKET for next working day<br/>10 % of budget gone in 3 days"]
    Slow -->|"no"| Ok["Healthy - no alert"]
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
    class Start,Fast,Medium,Slow observe
    class Page1,Page2 bad
    class Ticket client
    class Ok good
```

The short window (5 min, 30 min) makes an alert **reset quickly** once the problem is fixed. The long window makes sure a brief blip does not page anyone.

### 6.4 Alarm inventory (paging and ticketing)

| Alarm | Metric | Threshold | Action |
|---|---|---|---|
| `linklite-prod-redirect-slo-burn` | Redirect 5xx ratio | Burn-rate rules in §6.3 | Page |
| `linklite-prod-redirect-latency-p99` | API Gateway `Latency` p99 | > 100 ms for 10 min | Page |
| `linklite-prod-cache-hit-low` | ElastiCache `CacheHitRate` | < 80 % for 30 min | Ticket |
| `picshare-prod-feed-latency-p95` | ALB `TargetResponseTime` p95 | > 300 ms for 10 min | Page |
| `picshare-prod-fanout-queue-age` | SQS `ApproximateAgeOfOldestMessage` | > 120 s | Page |
| `picshare-prod-resizer-errors` | Lambda `Errors` ÷ `Invocations` | > 1 % for 5 min | Page |
| `chatpulse-prod-delivery-latency-p95` | Custom `DeliveryLatency` p95 | > 500 ms for 10 min | Page |
| `chatpulse-prod-connect-failures` | `$connect` error ratio | Burn-rate rules | Page |
| `chatpulse-prod-lambda-throttles` | Lambda `Throttles` | > 0 for 5 min | Page |
| `shopstack-prod-order-api-slo-burn` | Order API 5xx ratio | Burn-rate rules | Page |
| `shopstack-prod-oversold-units` | Custom `OversoldUnits` | > 0 | Page (SEV-1) |
| `shopstack-prod-outbox-lag` | Custom `OutboxUnpublishedAge` p99 | > 5 s for 5 min | Page |
| `shopstack-prod-webhook-signature-failures` | Custom counter | > 0 | Security ticket |
| `shopstack-prod-rds-replica-lag` | RDS `ReplicaLag` | > 30 s for 10 min | Ticket |
| `shopstack-prod-opensearch-red` | `ClusterStatus.red` | ≥ 1 | Page |
| `*-prod-*-dlq-not-empty` | SQS `ApproximateNumberOfMessagesVisible` on any DLQ | > 0 | Ticket |
| `*-prod-rds-cpu-high` | RDS `CPUUtilization` | > 80 % for 15 min | Ticket |
| `*-prod-redis-evictions` | ElastiCache `Evictions` | > 1,000/min | Ticket |
| `*-budget-forecast` | AWS Budgets | Forecast > 100 % | Email to owners |

Every alarm description contains a runbook link (NFR-OBS-05) and the owning team.

---

## 7. Cost model

### 7.1 Main cost drivers per product

| Product | Biggest drivers | Why |
|---|---|---|
| LinkLite | API Gateway requests, Lambda invocations, SQS click events, ElastiCache | Billions of tiny requests a month: per-request pricing dominates |
| PicShare | **S3 storage**, **CloudFront egress**, DynamoDB fan-out writes | Media is heavy and is read many times; fan-out multiplies writes |
| ChatPulse | API Gateway WebSocket messages and connection minutes, Lambda, DynamoDB writes | Every message is a billable WebSocket message, a Lambda call and a write |
| ShopStack | ECS Fargate (8 services), RDS Multi-AZ + replicas, OpenSearch | Always-on microservices and managed clusters |

### 7.2 Illustrative monthly cost split

These charts show **proportions only**. They are illustrative, not quotes, and do not reflect real AWS prices.

```mermaid
pie title Illustrative monthly cost split - ShopStack
    "ECS Fargate services" : 30
    "RDS PostgreSQL Multi-AZ and replicas" : 25
    "OpenSearch cluster" : 12
    "CloudFront and data transfer" : 12
    "ElastiCache Redis" : 7
    "CloudWatch, X-Ray, logs" : 5
    "SQS, SNS, EventBridge and other" : 5
    "S3 product images" : 4
```

```mermaid
pie title Illustrative monthly cost split - PicShare
    "S3 media storage" : 35
    "CloudFront image egress" : 30
    "ECS Fargate services" : 12
    "DynamoDB feed and posts" : 10
    "Lambda image resizing" : 5
    "RDS users and follows" : 5
    "Other" : 3
```

### 7.3 Cost levers

```mermaid
flowchart LR
    Bill["Monthly AWS bill"] --> Right["Right-size instances and tasks<br/>Compute Optimizer"]
    Bill --> Commit["Savings Plans and Reserved Instances<br/>for steady baseline"]
    Bill --> Spot["Spot capacity for batch<br/>and interruptible workers"]
    Bill --> Life["S3 lifecycle<br/>Standard to IA to Glacier"]
    Bill --> Idle["Delete idle resources<br/>EBS, ELB, Elastic IPs"]
    Bill --> Auto["Autoscaling and<br/>non-prod schedules"]
    Bill --> Cache["Cache and CDN<br/>fewer origin calls"]
    Right --> Watch["Cost Explorer and AWS Budgets<br/>monthly unit-cost review"]
    Commit --> Watch
    Spot --> Watch
    Life --> Watch
    Idle --> Watch
    Auto --> Watch
    Cache --> Watch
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
    class Bill bad
    class Right,Commit,Spot,Auto compute
    class Life storage
    class Idle good
    class Cache cache
    class Watch observe
```

| Lever | Where it applies | Expected effect |
|---|---|---|
| **Right-sizing** | ECS task sizes, RDS instance classes, Redis node types | Pay for what the p95 workload needs, not for a guess |
| **Savings Plans / Reserved Instances** | Steady Fargate and Lambda baseline (Compute Savings Plans), RDS and ElastiCache reserved nodes | Large discount on predictable usage. Commit only after 3 months of real baseline data |
| **Spot** | PicShare re-processing jobs, analytics batch, SageMaker training | Deep discount. The workload **must** tolerate a 2-minute interruption notice and checkpoint its progress |
| **S3 lifecycle** | PicShare originals, ChatPulse media, logs | Originals move to Standard-IA after 30 days and Glacier Instant Retrieval after 180 days. Old logs go to Glacier Deep Archive |
| **Idle clean-up** | Unattached EBS, idle ALBs, old snapshots, unused Elastic IPs | Removes "forgotten" spend. Weekly report from Trusted Advisor |
| **Autoscaling + schedules** | All ECS services; `dev`/`staging` scaled to zero at night | Capacity follows demand rather than peak |
| **Cache and CDN** | LinkLite Redis, PicShare and ShopStack CloudFront | Each cache hit avoids paying for an origin request and its compute |
| **Visibility** | Cost Explorer, Cost and Usage Report, AWS Budgets, cost-allocation tags | Unit costs per product reviewed monthly (NFR-COST-07) |

---

## 8. Verification and review cadence

| Activity | Frequency | Covers |
|---|---|---|
| Load test against peak targets (k6 / Distributed Load Testing on AWS) | Before each major release, and quarterly | NFR-PERF, NFR-SCAL |
| Chaos experiments (AWS Fault Injection Service): kill tasks, fail an AZ, stop Redis | Monthly in staging, quarterly in prod game days | NFR-AVAIL, NFR-REL |
| Regional DR drill | Twice a year per product | NFR-AVAIL-06 |
| Security review + penetration test | Twice a year, and before launch | NFR-SEC |
| SLO and error-budget review | Weekly in ops review | NFR-AVAIL, NFR-OBS |
| Capacity review | Quarterly | NFR-SCAL-08 |
| Cost review with unit costs | Monthly | NFR-COST |

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md): SLOs, DR targets and traffic numbers used here
- [13-deployment-and-infrastructure.md](13-deployment-and-infrastructure.md): environments, deployment strategies, backup and DR
- [15-implementation-roadmap.md](15-implementation-roadmap.md): when each NFR is first verified
- [16-architecture-decision-records.md](16-architecture-decision-records.md): the decisions behind these targets
- [17-resilience-and-scaling-patterns.md](17-resilience-and-scaling-patterns.md): patterns that make these targets achievable
- [11-security-architecture.md](11-security-architecture.md): detail behind NFR-SEC
