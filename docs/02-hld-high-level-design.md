# 02 — High-Level Design (HLD)

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

---

## Contents

1. [Purpose and scope](#1-purpose-and-scope)
2. [The standard request path](#2-the-standard-request-path)
3. [System context](#3-system-context)
4. [Shared platform](#4-shared-platform)
5. [LinkLite — URL shortener](#5-linklite--url-shortener)
6. [PicShare — photo sharing](#6-picshare--photo-sharing)
7. [ChatPulse — real-time chat](#7-chatpulse--real-time-chat)
8. [ShopStack — e-commerce](#8-shopstack--e-commerce)
9. [Technology choices and justification](#9-technology-choices-and-justification)
10. [Cross-cutting concerns](#10-cross-cutting-concerns)
11. [Disaster-recovery topology](#11-disaster-recovery-topology)
12. [Capacity estimates summary](#12-capacity-estimates-summary)

---

## 1. Purpose and scope

The HLD shows the **big picture** of each product: which AWS building blocks are used, how they connect and why. It is the document to read before a design review or a system-design interview. Classes, algorithms and exact schemas belong to the [LLD](03-lld-low-level-design.md), [ERDs](04-data-architecture-and-erd.md) and [schema dictionary](05-database-schema-dictionary.md).

> [!NOTE]
> **Plain English:** the HLD is the architect's floor plan. It shows rooms, doors and corridors, not where each plug socket goes.

---

## 2. The standard request path

Almost every request in all four products travels through the same layers. Learning this path once makes every product diagram easier to read.

```mermaid
flowchart LR
    Client["Client<br/>browser or app"]
    DNS["Route 53<br/>find the address"]
    CDN["CloudFront + WAF<br/>serve cached content,<br/>block attacks"]
    Door["API Gateway or ALB<br/>authenticate, throttle,<br/>route"]
    Compute["Lambda or ECS Fargate<br/>business logic"]
    Cache["ElastiCache Redis<br/>hot data"]
    DB["RDS or DynamoDB<br/>source of truth"]
    Queue["SQS / SNS<br/>slow work for later"]
    Worker["Background workers<br/>emails, resizing,<br/>fan-out, stats"]

    Client --> DNS --> CDN --> Door --> Compute
    Compute -->|"1 try cache"| Cache
    Compute -->|"2 on miss"| DB
    Compute -->|"3 hand off"| Queue --> Worker --> DB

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

    class Client client
    class DNS,CDN edge
    class Door network
    class Compute,Worker compute
    class Cache cache
    class DB data
    class Queue messaging
```

| Layer | Job | Why it exists |
|---|---|---|
| DNS (Route 53) | Turns `api.shopstack.example` into an address; health-checks endpoints | Lets us move traffic between regions without changing clients |
| Edge (CloudFront + WAF) | Serves cached content near the user; filters attacks | Cuts latency for global users and protects the origin |
| Front door (API Gateway / ALB) | Auth, throttling, routing, TLS termination | One controlled entry point instead of exposing servers |
| Compute (Lambda / Fargate) | Runs business logic, **stateless** | Any copy can serve any request, so we scale by adding copies |
| Cache (Redis) | Answers repeated reads in under a millisecond | Protects the database from read storms |
| Database | Source of truth | Durable, consistent storage |
| Queue + workers | Slow or non-urgent work happens later | The user gets a fast answer; failures are retried safely |

---

## 3. System context

The context diagram shows who and what the platform talks to: people, the four products and the outside systems they depend on.

```mermaid
flowchart TB
    Visitors["Link owners and visitors"]
    Creators["Photo creators and followers"]
    Chatters["Chat users"]
    Shoppers["Shoppers"]
    Ops["Platform engineers<br/>on-call"]

    subgraph Platform["AWS System Design reference platform"]
        LL["LinkLite"]
        PS["PicShare"]
        CP["ChatPulse"]
        SS["ShopStack"]
    end

    PayProv["Payment provider"]
    PushSvc["APNs and FCM<br/>mobile push"]
    Mail["Amazon SES<br/>email delivery"]
    Blocklist["URL block-list feed"]
    GitHub["GitHub Actions<br/>CI/CD via OIDC"]

    Visitors --> LL
    Creators --> PS
    Chatters --> CP
    Shoppers --> SS
    Ops -->|"dashboards, alarms,<br/>runbooks"| Platform
    GitHub -->|"deploys"| Platform
    LL -->|"checks URLs"| Blocklist
    CP -->|"offline alerts"| PushSvc
    PS -->|"activity alerts"| PushSvc
    SS -->|"charges and refunds"| PayProv
    PayProv -->|"signed webhooks"| SS
    SS -->|"order emails"| Mail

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

    class Visitors,Creators,Chatters,Shoppers,Ops client
    class LL,PS,CP,SS compute
    class PayProv,PushSvc,Blocklist,GitHub external
    class Mail messaging

    style Platform fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
```

| External system | Direction | Purpose | Failure handling |
|---|---|---|---|
| Payment provider | Both ways | Create payments, receive signed result webhooks | Idempotency keys; webhook retries; order stays `PAYMENT_PROCESSING` until verified |
| APNs / FCM (via SNS mobile push) | Outbound | Notify offline users | Best effort; messages remain in `pending_deliveries` for sync |
| Amazon SES | Outbound | Transactional email | Queue-driven, retried, DLQ |
| URL block-list feed | Inbound (periodic) | Reject known-malicious destinations | Cached list; fail-open with stricter rate limits if the feed is stale |
| GitHub Actions | Inbound | Build and deploy | OIDC short-lived credentials; deployments are reversible |

---

## 4. Shared platform

All four products run on one platform that is built once and reused.

```mermaid
flowchart TB
    Users["Users worldwide"]

    subgraph EdgeLayer["Edge - global"]
        R53["Route 53<br/>latency + failover routing"]
        CF["CloudFront<br/>400+ edge locations"]
        WAF["AWS WAF<br/>managed + rate rules"]
        Shield["AWS Shield<br/>DDoS protection"]
    end

    subgraph AWS["Region ap-south-1 - VPC 10.0.0.0/16 across 3 AZs"]
        subgraph Public["Public subnets"]
            ALB["ALB / NLB"]
            NAT["NAT gateways<br/>one per AZ"]
        end
        APIGW["API Gateway<br/>REST + WebSocket"]
        subgraph PrivateApp["Private app subnets"]
            ECS["ECS Fargate services"]
            Lambda["VPC Lambda functions"]
        end
        subgraph Isolated["Isolated data subnets"]
            RDS["RDS PostgreSQL<br/>Multi-AZ"]
            Redis["ElastiCache Redis<br/>cluster mode"]
            OS["OpenSearch"]
        end
        Endpoints["VPC endpoints<br/>S3, DynamoDB, SQS, SNS,<br/>Secrets, ECR, Logs"]
        DDB["DynamoDB"]
        S3["S3"]
        Msg["SQS + SNS + EventBridge"]
    end

    subgraph SharedSvc["Shared services"]
        Cognito["Cognito user pools"]
        Secrets["Secrets Manager<br/>+ Parameter Store"]
        KMS["KMS keys"]
        ECR["ECR registry"]
    end

    subgraph Observe["Observability"]
        CW["CloudWatch<br/>metrics, logs, alarms"]
        XRay["X-Ray traces"]
        OTel["ADOT collector"]
    end

    Users --> R53 --> CF
    WAF -.- CF
    Shield -.- CF
    CF --> ALB
    CF --> APIGW
    ALB --> ECS
    APIGW --> Lambda
    ECS --> RDS
    ECS --> Redis
    ECS --> OS
    Lambda --> Redis
    ECS --> Endpoints
    Lambda --> Endpoints
    Endpoints --> DDB
    Endpoints --> S3
    Endpoints --> Msg
    ECS -->|"outbound only"| NAT
    PrivateApp -.-> SharedSvc
    PrivateApp -.-> Observe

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

    class Users client
    class R53,CF,WAF,Shield,APIGW edge
    class ALB,NAT,Endpoints network
    class ECS,Lambda compute
    class RDS,OS,DDB data
    class Redis cache
    class S3 storage
    class Msg messaging
    class Cognito,Secrets,KMS,ECR security
    class CW,XRay,OTel observe

    style AWS fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style Public fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Isolated fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
    style EdgeLayer fill:#F5F3FF,stroke:#6D28D9,stroke-width:2px,stroke-dasharray:6 4
    style SharedSvc fill:#F8FAFC,stroke:#334155,stroke-width:2px,stroke-dasharray:6 4
    style Observe fill:#ECFEFF,stroke:#0E7490,stroke-width:2px,stroke-dasharray:6 4
```

### 4.1 Platform building blocks

| Block | Choice | Shared or per product | Notes |
|---|---|---|---|
| Accounts | AWS Organizations: `dev`, `staging`, `prod`, `shared-services`, `security-audit` | Shared | Blast-radius isolation and clean billing |
| Network | One VPC per environment, 3 AZs, public / private-app / isolated-data subnets | Shared | Full layout in [09](09-networking-and-traffic-routing.md) |
| Identity | Cognito user pools per product, JWT access tokens | Per product | Keeps app servers stateless (ADR-003) |
| Secrets and keys | Secrets Manager, Parameter Store, KMS CMKs per product | Per product | Rotation enabled for database credentials |
| Container registry | ECR in `shared-services` | Shared | Images are scanned on push |
| CI/CD | GitHub Actions + OIDC → `gha-deploy-role` | Shared | No long-lived keys (ADR-018) |
| Observability | CloudWatch, X-Ray, ADOT collector | Shared | SLO dashboards per product (ADR-019) |
| IaC | Terraform modules | Shared | `network`, `ecs-service`, `lambda-api`, `dynamodb-table`, `rds-postgres`, `elasticache-redis`, `observability` |

---

## 5. LinkLite — URL shortener

### 5.1 Architecture

```mermaid
flowchart LR
    User["Visitor or link owner"]

    subgraph EdgeLayer["Global edge"]
        R53["Route 53<br/>lnk.example"]
        CF["CloudFront<br/>+ AWS WAF rate rules"]
    end

    subgraph AWS["AWS ap-south-1"]
        APIGW["API Gateway REST<br/>throttling + validation"]
        WebApp["S3 static web app<br/>app.lnk.example"]
        subgraph PrivateApp["Private app subnets - VPC Lambda"]
            CreateFn["Lambda create-link"]
            RedirectFn["Lambda redirect"]
            StatsFn["Lambda get-stats"]
            AggFn["Lambda click-aggregator"]
        end
        subgraph Isolated["Isolated data subnets"]
            Redis["ElastiCache Redis<br/>hot short codes"]
        end
        Links["DynamoDB links"]
        Ranges["DynamoDB id_ranges"]
        Stats["DynamoDB link_daily_stats"]
        ClickQ["SQS linklite-click-events"]
        ClickDLQ["SQS click-events DLQ"]
    end

    Obs["CloudWatch + X-Ray"]

    User --> R53 --> CF
    CF -->|"API and short codes"| APIGW
    CF -->|"web app"| WebApp
    APIGW --> CreateFn
    APIGW --> RedirectFn
    APIGW --> StatsFn
    RedirectFn -->|"1 cache-aside"| Redis
    RedirectFn -->|"2 on miss"| Links
    RedirectFn -->|"3 async click"| ClickQ
    CreateFn -->|"reserve ID block"| Ranges
    CreateFn -->|"conditional put"| Links
    ClickQ --> AggFn --> Stats
    ClickQ -.->|"after 5 failures"| ClickDLQ
    StatsFn --> Stats
    AWS -.-> Obs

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
    class R53,CF,APIGW edge
    class CreateFn,RedirectFn,StatsFn,AggFn compute
    class Links,Ranges,Stats data
    class Redis cache
    class WebApp storage
    class ClickQ messaging
    class ClickDLQ bad
    class Obs observe

    style AWS fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style EdgeLayer fill:#F5F3FF,stroke:#6D28D9,stroke-width:2px,stroke-dasharray:6 4
    style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Isolated fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
```

### 5.2 Components

| Component | Responsibility | Key settings |
|---|---|---|
| CloudFront + WAF | Edge entry, TLS, rate-based rules, caches 301 responses for opted-in links | WAF rate rule per IP; 302 responses not cached so every click is counted |
| API Gateway (REST) | Routes `/v1/*` and `/{short_code}`; request validation; usage-plan throttling | Stage throttling; Cognito authoriser on `/v1/*` |
| `create-link` Lambda | Validate URL, generate code (or reserve alias), conditional write | Holds an ID block of 1,000 in memory |
| `redirect` Lambda | Cache-aside lookup, expiry check, 302/301 response, publish click event | Kept warm with provisioned concurrency for the hot path |
| `get-stats` Lambda | Reads daily stats for an owner's link | Owner check on `owner_id` |
| `click-aggregator` Lambda | Batches click events and increments daily counters | SQS batch size 10, partial batch failure reporting |
| ElastiCache Redis | Hot `short_code → long_url` mappings | TTL 1 h + jitter; negative caching for unknown codes |
| DynamoDB `links` | Source of truth for mappings | On-demand capacity; TTL on `expires_at`; global table for active-active |
| DynamoDB `id_ranges` | Hands out blocks of IDs atomically | One item per counter, `UpdateItem ADD` |
| DynamoDB `link_daily_stats` | Daily click counters | PK `short_code`, SK `date` |

### 5.3 Key flows (summary)

- **Create:** client → API Gateway → `create-link` → (alias? conditional put : take next ID from the in-memory block → permute → Base62) → `links` → `201`.
- **Redirect:** visitor → CloudFront → API Gateway → `redirect` → Redis (hit ≈ 90 %) or DynamoDB → check `is_active` and `expires_at` → `302 Location: long_url` → click event to SQS (fire-and-forget, never blocks the redirect).
- **Stats:** SQS → `click-aggregator` (batches) → `UpdateItem ADD clicks` on `link_daily_stats`.

Full step-by-step sequences are in [08-sequence-diagrams.md](08-sequence-diagrams.md).

### 5.4 Meeting the pillars

| Pillar | How LinkLite meets it |
|---|---|
| Scalability | Lambda scales per request; DynamoDB on-demand; Redis absorbs ~90 % of reads |
| Availability | Multi-AZ by default (Lambda, DynamoDB, Redis replicas); active-active across two regions |
| Reliability | Conditional writes prevent code collisions; clicks are queued with a DLQ, so none are silently lost |
| Performance | Cache hit path < 10 ms in-region; provisioned concurrency avoids cold starts on redirects |
| Security | WAF, URL validation and block list, least-privilege Lambda roles, JWT on management APIs |
| Cost | Pay-per-request compute and storage; caching cuts DynamoDB reads by ~10× |

---

## 6. PicShare — photo sharing

### 6.1 Architecture

```mermaid
flowchart LR
    App["PicShare app"]

    subgraph EdgeLayer["Global edge"]
        R53["Route 53"]
        CFApi["CloudFront + WAF<br/>api.picshare.example"]
        CFImg["CloudFront<br/>img.picshare.example"]
    end

    subgraph AWS["AWS ap-south-1"]
        subgraph Public["Public subnets"]
            ALB["ALB<br/>path-based routing"]
        end
        subgraph PrivateApp["Private app subnets - ECS Fargate"]
            UserSvc["user-service"]
            PostSvc["post-service"]
            FeedSvc["feed-service"]
            GraphSvc["social-graph-service"]
            FanoutW["fan-out workers"]
        end
        subgraph Isolated["Isolated data subnets"]
            RDS["RDS PostgreSQL Multi-AZ<br/>users, follows<br/>+ 2 read replicas"]
            Redis["ElastiCache Redis<br/>feed pages, counters"]
        end
        DDB["DynamoDB<br/>uploads, posts, feed_items,<br/>likes, comments"]
        S3Orig["S3 media-originals"]
        S3Der["S3 media-derived"]
        Resizer["Lambda image-resizer"]
        SNS["SNS picshare-post-events"]
        FanQ["SQS picshare-feed-fanout"]
        NotifQ["SQS picshare-notifications"]
    end

    App --> R53
    R53 --> CFApi --> ALB
    R53 --> CFImg
    ALB --> UserSvc
    ALB --> PostSvc
    ALB --> FeedSvc
    ALB --> GraphSvc
    App -->|"PUT photo via<br/>pre-signed URL"| S3Orig
    S3Orig -->|"ObjectCreated event"| Resizer
    Resizer -->|"thumb, medium, large"| S3Der
    Resizer -->|"media ready"| PostSvc
    PostSvc --> DDB
    PostSvc -->|"post.created, post.ready"| SNS
    SNS --> FanQ --> FanoutW
    SNS --> NotifQ
    FanoutW -->|"read followers"| RDS
    FanoutW -->|"write feed_items"| DDB
    FeedSvc -->|"cached pages"| Redis
    FeedSvc --> DDB
    GraphSvc --> RDS
    UserSvc --> RDS
    CFImg --> S3Der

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
    class R53,CFApi,CFImg edge
    class ALB network
    class UserSvc,PostSvc,FeedSvc,GraphSvc,FanoutW,Resizer compute
    class RDS,DDB data
    class Redis cache
    class S3Orig,S3Der storage
    class SNS,FanQ,NotifQ messaging

    style AWS fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style EdgeLayer fill:#F5F3FF,stroke:#6D28D9,stroke-width:2px,stroke-dasharray:6 4
    style Public fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Isolated fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
```

### 6.2 Components

| Component | Responsibility | Data it owns |
|---|---|---|
| `user-service` | Sign-up profile, profile reads, follower counts, `is_celebrity` flag | RDS `users` |
| `social-graph-service` | Follow / unfollow, "who do I follow", "who follows me" | RDS `follows` |
| `post-service` | Issue pre-signed URLs, create posts, mark media ready, publish post events | DynamoDB `uploads`, `posts` |
| `image-resizer` (Lambda) | On upload, create 150 / 640 / 1080 px versions; tell `post-service` media is ready | S3 `media-derived` |
| `fan-out workers` | On `post.ready`, write `feed_items` for each follower of non-celebrity authors | DynamoDB `feed_items` |
| `feed-service` | Build a feed page: pushed items + pulled celebrity posts, merged and cached | Redis feed pages |
| Likes and comments | Handled by `post-service` endpoints | DynamoDB `likes`, `comments` |

### 6.3 The feed in one picture: hybrid fan-out

```mermaid
flowchart TB
    NewPost["New post is READY"]
    Check{"Author has more than<br/>100,000 followers?"}
    Push["PUSH - fan-out on write<br/>write a feed_item for<br/>every follower"]
    Skip["Skip fan-out<br/>celebrity post stays<br/>only in posts table"]
    Open["Follower opens feed"]
    ReadPushed["Read my feed_items<br/>pushed posts"]
    ReadPulled["Query recent posts of<br/>celebrities I follow<br/>PULL - fan-out on read"]
    Merge["Merge by time,<br/>hydrate, cache 60 s"]
    Page["Feed page of 20 posts"]

    NewPost --> Check
    Check -->|"no"| Push
    Check -->|"yes"| Skip
    Open --> ReadPushed
    Open --> ReadPulled
    Push -.->|"stored"| ReadPushed
    Skip -.->|"queried later"| ReadPulled
    ReadPushed --> Merge
    ReadPulled --> Merge
    Merge --> Page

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

    class NewPost,Open client
    class Check security
    class Push,ReadPushed good
    class Skip,ReadPulled edge
    class Merge compute
    class Page cache
```

> [!TIP]
> **Real-life analogy:** a local newspaper is delivered to every subscriber's door (push). A celebrity's announcement is pinned on a public noticeboard, and readers look at the board when they want it (pull). Delivering the announcement to millions of doors would take far too long.

### 6.4 Meeting the pillars

| Pillar | How PicShare meets it |
|---|---|
| Scalability | Uploads bypass the API servers entirely; Fargate services autoscale on CPU and request count; fan-out work is queued |
| Availability | ALB across 3 AZs; RDS Multi-AZ; DynamoDB and S3 are multi-AZ by design |
| Reliability | Post becomes `READY` only after all sizes exist; fan-out is idempotent (same `created_at#post_id` key); DLQs on all queues |
| Performance | Images from CloudFront edge; feed pages cached 60 s; read replicas serve follower lookups |
| Security | Pre-signed URLs scoped to one key and 15 minutes; buckets private, served only via CloudFront origin access control |
| Cost | S3 lifecycle moves originals to cheaper storage classes; derived images are what users actually download |

---

## 7. ChatPulse — real-time chat

### 7.1 Architecture

```mermaid
flowchart LR
    Sender["Sender app"]
    Recipient["Recipient app"]

    subgraph EdgeLayer["Edge"]
        R53["Route 53"]
        WSAPI["API Gateway WebSocket API<br/>ws.chatpulse.example"]
        RestAPI["API Gateway REST<br/>api.chatpulse.example"]
    end

    subgraph AWS["AWS ap-south-1"]
        subgraph PrivateApp["Lambda handlers - VPC"]
            ConnFn["connect and disconnect"]
            SendFn["sendMessage"]
            AckFn["ack and typing"]
            SyncFn["REST: sync, history,<br/>conversations, media"]
            PushFn["push-sender"]
        end
        subgraph Isolated["Isolated data subnets"]
            Redis["ElastiCache Redis<br/>presence, dedup, typing"]
        end
        DDB["DynamoDB<br/>connections, conversations,<br/>conversation_members,<br/>messages, pending_deliveries"]
        PushQ["SQS chatpulse-offline-push"]
        Media["S3 chat media"]
        Cognito["Cognito<br/>JWT validation"]
    end

    SNSPush["SNS mobile push<br/>to APNs and FCM"]

    Sender -->|"wss"| R53
    R53 --> WSAPI
    WSAPI --> ConnFn
    WSAPI --> SendFn
    WSAPI --> AckFn
    ConnFn -->|"verify token"| Cognito
    ConnFn -->|"register connection"| DDB
    SendFn -->|"dedup and presence"| Redis
    SendFn -->|"store message first"| DDB
    SendFn -->|"online: post to connection"| WSAPI
    WSAPI -->|"push frame"| Recipient
    SendFn -->|"offline"| PushQ
    PushQ --> PushFn --> SNSPush --> Recipient
    Recipient -->|"GET /v1/sync<br/>after reconnect"| RestAPI
    RestAPI --> SyncFn --> DDB
    Sender -->|"pre-signed upload"| Media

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

    class Sender,Recipient client
    class R53,WSAPI,RestAPI edge
    class ConnFn,SendFn,AckFn,SyncFn,PushFn compute
    class DDB data
    class Redis cache
    class Media storage
    class PushQ messaging
    class Cognito security
    class SNSPush external

    style AWS fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style EdgeLayer fill:#F5F3FF,stroke:#6D28D9,stroke-width:2px,stroke-dasharray:6 4
    style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Isolated fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
```

### 7.2 Components

| Component | Responsibility | Notes |
|---|---|---|
| API Gateway WebSocket API | Holds millions of open connections; routes frames by the `action` field | Max connection 2 h, idle timeout 10 min → client keep-alive every 5 min to `$default` (mock integration, no Lambda) |
| `$connect` / `$disconnect` handlers | Validate JWT; write or delete `connections` items; update last-seen | `connections` item has a 24 h TTL as a safety net |
| `sendMessage` handler | De-duplicate, **store**, acknowledge sender, deliver or queue | Ack is sent only after the DynamoDB write succeeds |
| `ack` / `typing` handlers | Update message status; relay ephemeral typing events | Typing is never stored |
| REST handlers | Conversations, history, `GET /v1/sync`, media pre-signed URLs | Cognito authoriser |
| `push-sender` Lambda | Turns `message.undelivered` into SNS mobile pushes | Collapses bursts into one notification per conversation |
| ElastiCache Redis | Presence (`online:{user_id}` set of live connections, TTL 6 min refreshed by activity), `client_msg_id` dedup keys (24 h), typing throttle keys (5 s) | Ephemeral data only; loss is tolerable |
| DynamoDB tables | Durable conversations, messages, pending deliveries | Global tables for warm standby |

### 7.3 Delivery rules

1. **Store, then acknowledge.** A message is acknowledged to the sender only after it is safely in `messages`.
2. **At-least-once delivery.** A recipient might receive a message twice after a network blip; the app de-duplicates by `message_id`.
3. **Ordering.** Messages in a conversation are ordered by their ULID `message_id`, which sorts by time.
4. **Offline means stored, not lost.** Offline recipients get a `pending_deliveries` item plus a push notification and pull it with `GET /v1/sync`.

> [!NOTE]
> **Scale-out path (ADR-012):** above roughly 1 M concurrent connections per region, a self-managed **ECS Fargate WebSocket gateway fleet behind an NLB** with Redis pub/sub for routing between nodes replaces the managed WebSocket API. The message store and offline path stay the same.

### 7.4 Meeting the pillars

| Pillar | How ChatPulse meets it |
|---|---|
| Scalability | API Gateway manages connections; Lambda scales per message; DynamoDB partitions by `conversation_id` |
| Availability | Fully managed, multi-AZ components; warm standby in Singapore |
| Reliability | Store-before-ack; idempotent sends; offline queue with DLQ; sync endpoint as the safety net |
| Performance | Direct post-to-connection for online users; presence lookups in Redis (< 1 ms) |
| Security | JWT on `$connect`; a user can post only to conversations they belong to; media via scoped pre-signed URLs |
| Cost | No idle servers holding sockets; pay per message and per connection-minute |

---

## 8. ShopStack — e-commerce

### 8.1 Architecture

```mermaid
flowchart TB
    Shopper["Shopper<br/>web and mobile"]

    subgraph EdgeLayer["Global edge"]
        R53["Route 53"]
        CF["CloudFront + WAF + Shield"]
    end

    subgraph AWS["AWS ap-south-1"]
        subgraph Public["Public subnets"]
            ALB["ALB<br/>path-based routing"]
        end
        subgraph PrivateApp["Private app subnets - ECS Fargate"]
            Catalog["catalog-service"]
            SearchSvc["search-service"]
            Cart["cart-service"]
            Order["order-service"]
            Relay["outbox relay"]
            Inventory["inventory-service"]
            Payment["payment-service"]
            Notify["notification-service"]
            Reco["recommendation-service"]
        end
        subgraph Isolated["Isolated data subnets"]
            RDS["RDS PostgreSQL Multi-AZ<br/>catalog, orders,<br/>inventory, payments schemas"]
            Redis["ElastiCache Redis<br/>product cache, rate limits"]
            OS["OpenSearch<br/>products index"]
        end
        Carts["DynamoDB carts"]
        Images["S3 product images"]
        SNS["SNS shopstack-order-events"]
        Queues["SQS queues<br/>inventory, payment,<br/>notification, analytics,<br/>order-updates + DLQs"]
        Bus["EventBridge shopstack-bus"]
        SM["SageMaker endpoint"]
    end

    PayProv["Payment provider"]
    Mail["Amazon SES"]

    Shopper --> R53 --> CF
    CF --> ALB
    CF -->|"img.shopstack.example"| Images
    ALB --> Catalog
    ALB --> SearchSvc
    ALB --> Cart
    ALB --> Order
    ALB --> Payment
    ALB --> Reco
    Catalog --> RDS
    Catalog --> Redis
    Catalog -->|"catalog.product_updated"| Bus
    Bus --> SearchSvc
    SearchSvc --> OS
    Cart --> Carts
    Order -->|"order + outbox<br/>one transaction"| RDS
    Relay -->|"poll outbox"| RDS
    Relay --> SNS --> Queues
    Queues --> Inventory
    Queues --> Payment
    Queues --> Notify
    Queues --> Order
    Inventory --> RDS
    Payment --> RDS
    Payment -->|"create payment"| PayProv
    PayProv -->|"signed webhook"| Payment
    Notify --> Mail
    Reco --> SM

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

    class Shopper client
    class R53,CF edge
    class ALB network
    class Catalog,SearchSvc,Cart,Order,Relay,Inventory,Payment,Notify,Reco compute
    class RDS,OS,Carts,SM data
    class Redis cache
    class Images storage
    class SNS,Queues,Bus messaging
    class PayProv external
    class Mail messaging

    style AWS fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style EdgeLayer fill:#F5F3FF,stroke:#6D28D9,stroke-width:2px,stroke-dasharray:6 4
    style Public fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Isolated fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
```

### 8.2 Services

| Service | Responsibility | Owns | Publishes / consumes |
|---|---|---|---|
| `catalog-service` | Products, SKUs, categories, product pages (cache-aside) | RDS catalog schema | Publishes `catalog.product_updated` to EventBridge |
| `search-service` | Search queries, filters, sorting; keeps the index fresh | OpenSearch `products` | Consumes catalog events from EventBridge |
| `cart-service` | Guest and customer carts, price snapshot, merge at sign-in | DynamoDB `carts` | — |
| `order-service` | Order placement (idempotent), state machine, status history, outbox | RDS orders schema | Publishes `order.*` via outbox; consumes `inventory.*`, `payment.*` from `shopstack-order-updates-queue` |
| `inventory-service` | Reservations (conditional atomic update), commit, release, expiry sweeper | RDS inventory schema | Consumes `order.placed`, `order.confirmed`, `order.cancelled`; publishes `inventory.reserved`, `inventory.released` |
| `payment-service` | Creates payments with the provider; verifies webhooks; refunds | RDS payments schema | Consumes `order.placed` (prepare a payment intent), `inventory.reserved` (charge — "hold, then charge"), `order.cancelled` (void/refund); publishes `payment.succeeded`, `payment.failed` |
| `notification-service` | Order emails and push | — | Consumes `order.confirmed`, `order.cancelled`, shipping events |
| `recommendation-service` | Home and product-page recommendations | Redis cache of results | Calls the SageMaker endpoint |
| outbox relay | Publishes unpublished outbox rows to SNS | — | At-least-once publishing |

> [!NOTE]
> `shopstack-order-updates-queue` is the order-service's own SQS subscription to `shopstack-order-events`, filtered (SNS filter policy) to `inventory.*` and `payment.*` events. It is how the order-service learns the results of the steps it started.

### 8.3 Order workflow at a glance

1. `POST /v1/orders` with `Idempotency-Key` → order-service stores the order as `PENDING` **and** an `order.placed` outbox row **in one transaction** → returns `202`.
2. The outbox relay publishes `order.placed` → SNS fans out to the inventory, payment, notification and analytics queues.
3. **Inventory** reserves stock with one conditional update per SKU → `inventory.reserved` (order moves to `PAYMENT_PROCESSING`), or `inventory.released` with reason `OUT_OF_STOCK` (order is cancelled).
4. **Payment** prepares a payment intent on `order.placed` and charges only after `inventory.reserved` ("hold, then charge"), using the order's idempotency key; the provider sends a **signed webhook** → `payment.succeeded` or `payment.failed`.
5. Order-service moves the order to `CONFIRMED` only when stock is reserved **and** payment is verified → `order.confirmed` → inventory commits the reservation, notification sends the email.
6. Unpaid reservations are released after **15 minutes**; failed messages go to DLQs after 5 attempts.

The full sequence is in [08-sequence-diagrams.md](08-sequence-diagrams.md) and the state machine in [03-lld-low-level-design.md](03-lld-low-level-design.md#84-order-state-machine).

### 8.4 Meeting the pillars

| Pillar | How ShopStack meets it |
|---|---|
| Scalability | Each service scales independently on Fargate; search scales on OpenSearch; carts on DynamoDB on-demand |
| Availability | ALB + services across 3 AZs; RDS Multi-AZ; a slow downstream (email) never blocks checkout thanks to queues |
| Reliability | Idempotency keys, transactional outbox, idempotent consumers, DLQs, no-oversell conditional updates |
| Performance | Product pages from Redis; images from CloudFront; search from OpenSearch rather than SQL `LIKE` |
| Security | No card data stored (provider-hosted payment); webhook signatures verified; WAF + Shield; secrets in Secrets Manager |
| Cost | Fargate tasks right-sized per service; Spot capacity for analytics and batch workers; caching reduces RDS size |

---

## 9. Technology choices and justification

| Need | Choice | Why | Alternatives considered | ADR |
|---|---|---|---|---|
| Cloud and regions | AWS, Mumbai primary, Singapore DR | Users concentrated in South Asia; mature managed services | Other regions/clouds | ADR-001 |
| Scaling model | Horizontal scaling, stateless tiers | No ceiling, survives instance loss | Bigger single servers | ADR-002, ADR-003 |
| LinkLite compute | API Gateway + Lambda | Spiky traffic, tiny functions, pay per request | ECS Fargate | ADR-007 |
| PicShare / ShopStack compute | ECS on Fargate | Long-running services, steady load, no node management | EKS, EC2 ASGs | ADR-007 |
| ChatPulse connections | API Gateway WebSocket API | Managed connections and routing to connections | ECS gateway fleet + NLB | ADR-012 |
| Key-value data | DynamoDB | Predictable single-digit-ms latency at any scale | RDS, self-managed Cassandra | ADR-004, ADR-010 |
| Relational data | RDS PostgreSQL Multi-AZ | Transactions, constraints, joins for orders, payments, social graph | Aurora, DynamoDB | ADR-010 |
| Caching | ElastiCache for Redis | Rich data types, TTLs, atomic Lua scripts for rate limiting | Memcached, DAX | ADR-011 |
| Media | S3 + CloudFront, pre-signed uploads | Eleven-nines durability, global delivery, no server in the upload path | EFS, database blobs | ADR-008 |
| Asynchronous work | SQS (+ SNS fan-out), EventBridge for integration events | Decoupling, retries, DLQs; publish once, deliver many | Synchronous calls, Kafka | ADR-013 |
| Reliable events | Transactional outbox | No "saved but never published" gaps | Dual writes | ADR-015 |
| Search | Amazon OpenSearch Service | Full-text relevance, facets, typo tolerance | SQL `LIKE` | ADR-016 |
| Identity | Cognito JWTs | Stateless verification on every server | Server sessions | ADR-003 |
| Network | Three-tier VPC + SG chaining | Defence in depth; databases never public | Flat network | ADR-017 |
| Observability | CloudWatch + X-Ray + OpenTelemetry | Native metrics/logs, distributed traces, vendor-neutral instrumentation | Self-hosted stack only | ADR-019 |

---

## 10. Cross-cutting concerns

| Concern | Approach | Detail |
|---|---|---|
| Security | Least-privilege IAM roles per function/task; OIDC for CI; KMS everywhere; WAF + Shield; secrets in Secrets Manager | [11-security-architecture.md](11-security-architecture.md) |
| Observability | Structured JSON logs with `request_id`; RED metrics (rate, errors, duration) per endpoint; X-Ray traces; SLO burn-rate alarms | [14-non-functional-requirements.md](14-non-functional-requirements.md) |
| Deployment | Blue/green (CodeDeploy) for ECS APIs, canary 5 % for 10 min for Lambda, rolling for workers | [13-deployment-and-infrastructure.md](13-deployment-and-infrastructure.md) |
| Resilience | Timeouts, retries with exponential back-off and jitter, circuit breakers, bulkheads, DLQs, rate limiting | [17-resilience-and-scaling-patterns.md](17-resilience-and-scaling-patterns.md) |
| Messaging | Idempotent consumers, DLQ alarms, FIFO only where order matters | [10-event-driven-and-messaging.md](10-event-driven-and-messaging.md) |
| Cost | Autoscaling, right-sizing, Savings Plans for steady load, Spot for batch, S3 lifecycle, budgets and anomaly alerts | [14-non-functional-requirements.md](14-non-functional-requirements.md) |

---

## 11. Disaster-recovery topology

Each product picks the cheapest DR strategy that still meets its RTO and RPO (ADR-020).

```mermaid
flowchart LR
    R53["Route 53<br/>health checks +<br/>latency / failover routing"]

    subgraph Primary["Primary - ap-south-1 Mumbai"]
        LLp["LinkLite<br/>active"]
        CPp["ChatPulse<br/>active"]
        SSp["ShopStack<br/>active"]
        PSp["PicShare<br/>active"]
    end

    subgraph Secondary["DR - ap-southeast-1 Singapore"]
        LLs["LinkLite<br/>ACTIVE-ACTIVE<br/>RTO 5 min, RPO 1 min"]
        CPs["ChatPulse<br/>WARM STANDBY<br/>RTO 15 min, RPO 1 min"]
        SSs["ShopStack<br/>WARM STANDBY<br/>RTO 30 min, RPO 5 min"]
        PSs["PicShare<br/>PILOT LIGHT<br/>RTO 2 h, RPO 15 min"]
    end

    R53 --> LLp
    R53 --> LLs
    R53 -.->|"failover"| CPs
    R53 -.->|"failover"| SSs
    R53 -.->|"failover"| PSs
    LLp <-->|"DynamoDB global tables"| LLs
    CPp -->|"DynamoDB global tables"| CPs
    SSp -->|"RDS cross-region replica,<br/>S3 CRR, OpenSearch snapshots"| SSs
    PSp -->|"S3 CRR, RDS replica,<br/>DynamoDB global table"| PSs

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

    class R53 edge
    class LLp,CPp,SSp,PSp compute
    class LLs good
    class CPs,SSs data
    class PSs storage

    style Primary fill:#EFF6FF,stroke:#2563EB,stroke-width:2px
    style Secondary fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
```

| Product | Strategy | RTO | RPO | What runs in Singapore day to day |
|---|---|---|---|---|
| LinkLite | Multi-site active-active | ≤ 5 min | ≤ 1 min | The full stack, serving nearby users |
| ChatPulse | Warm standby | ≤ 15 min | ≤ 1 min | A scaled-down full stack; data replicated continuously |
| ShopStack | Warm standby | ≤ 30 min | ≤ 5 min | Minimal Fargate tasks, RDS read replica (promoted on failover) |
| PicShare | Pilot light | ≤ 2 h | ≤ 15 min | Data replication only; compute is created by Terraform during failover |

Runbooks and drill schedules are in [13-deployment-and-infrastructure.md](13-deployment-and-infrastructure.md).

---

## 12. Capacity estimates summary

Back-of-the-envelope maths. It is not meant to be precise; it tells us **which** components must scale and roughly **how far**.

### 12.1 LinkLite

| Quantity | Calculation | Result |
|---|---|---|
| Average redirects | 100 M ÷ 86,400 s | ≈ **1,160 req/s** |
| Peak redirects | ~10 × average | ≈ **12,000 req/s** |
| New links | 1 M ÷ 86,400 s | ≈ **12 req/s** |
| Storage today | 100 M links × 0.5 KB | ≈ **50 GB** |
| Storage growth | 1 M × 0.5 KB × 365 | ≈ **180 GB / year** |
| Hot cache set | ~20 % of links get ~80 % of clicks → 20 M × 0.5 KB | ≈ **10 GB** in Redis |
| Lambda concurrency at peak | 12,000 req/s × ~20 ms | ≈ **240** concurrent executions |
| DynamoDB reads at peak | 10 % cache misses × 12,000 | ≈ **1,200 reads/s** |
| Code space | 62⁷ | ≈ **3.5 trillion** codes, ~9,600 years at 1 M/day |

### 12.2 PicShare

| Quantity | Calculation | Result |
|---|---|---|
| Uploads | 2 M/day ÷ 86,400 | ≈ **23/s** average, **300/s** peak |
| New original storage | 2 M × 2 MB | ≈ **4 TB/day** (≈ 1.5 PB/year, tiered by lifecycle) |
| Derived images | 2 M × ~0.5 MB (three sizes) | ≈ **1 TB/day** |
| Feed reads | 200 M/day ÷ 86,400 | ≈ **2,300/s** average, **10,000/s** peak |
| Fan-out writes | 2 M posts × ~200 followers (non-celebrities) | ≈ **400 M feed_items/day** (≈ 4,600 writes/s) |
| Feed items kept | 30-day TTL | ≈ **12 B items** steady state (~1.2 TB) |

### 12.3 ChatPulse

| Quantity | Calculation | Result |
|---|---|---|
| Messages | 500 M/day ÷ 86,400 | ≈ **5,800/s** average, **25,000/s** peak |
| Concurrent connections | peak | **3 M** |
| Message storage | 500 M × ~0.5 KB with attributes | ≈ **250 GB/day** |
| Presence keys | 3 M × ~100 B | ≈ **300 MB** in Redis |
| Keep-alive frames | 3 M connections ÷ 300 s | ≈ **10,000 frames/s** (mock integration, no Lambda cost) |

### 12.4 ShopStack

| Quantity | Calculation | Result |
|---|---|---|
| Product views | 100 M/day ÷ 86,400 | ≈ **1,200/s** average, ~12,000/s in sales |
| Searches | 20 M/day ÷ 86,400 | ≈ **230/s** average, ~2,500/s in sales |
| Orders | 200,000/day | ≈ **2.3/s** average, **100/s** peak |
| Order write load | 100 orders/s × ~10 rows | ≈ **1,000 row writes/s** at peak |
| Catalogue | 10 M products × ~5 KB | ≈ **50 GB** in RDS; similar in OpenSearch with replicas |
| Product images | 10 M × 5 images × ~200 KB | ≈ **10 TB** in S3 |

> [!IMPORTANT]
> **Key takeaways**
> - Every product follows the same request path; what changes is which layer carries the most load.
> - Read-heavy products (LinkLite, PicShare feed, ShopStack pages) are mostly caching problems.
> - Write-heavy or correctness-critical flows (chat messages, orders) rely on durable stores, idempotency and queues.
> - The DR strategy follows each product's RTO and RPO, not a one-size-fits-all rule.

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md): names, numbers and decisions
- [PRD.md](PRD.md): requirements this design satisfies
- [03-lld-low-level-design.md](03-lld-low-level-design.md): classes, algorithms and state machines
- [04-data-architecture-and-erd.md](04-data-architecture-and-erd.md): data models
- [08-sequence-diagrams.md](08-sequence-diagrams.md): step-by-step critical flows
- [09-networking-and-traffic-routing.md](09-networking-and-traffic-routing.md): VPC and routing detail
- [16-architecture-decision-records.md](16-architecture-decision-records.md): the reasoning behind every choice
- [diagrams/ARCHITECTURE.md](diagrams/ARCHITECTURE.md): ASCII versions of these diagrams
