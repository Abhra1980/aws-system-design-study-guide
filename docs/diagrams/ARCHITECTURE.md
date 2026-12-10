# Architecture Diagrams (ASCII)

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](../00-index.md) · Single source of truth: [_canonical-reference.md](../_canonical-reference.md)

These seven diagrams are plain-text versions of the architecture. They render the same way in any editor, terminal, code review or chat window, with no diagram renderer needed. The colourful Mermaid versions live in the numbered documents. These ASCII views are the quick "whiteboard sketch" for each system.

**How to read them:** `┌─┐` boxes are components; `──▶` arrows show the direction of a request or data flow; `◀──▶` means traffic in both directions; `├`, `┬` and `┴` show where a line leaves or joins a box; a box titled `┌─ Name ──` is a zone (region, VPC, AZ or panel) that contains other boxes. Numbers in brackets such as `[1]` give the order of steps, explained under each diagram.

## Table of contents

1. [Shared platform overview](#1-shared-platform-overview)
2. [Three-tier VPC across three AZs](#2-three-tier-vpc-across-three-azs)
3. [LinkLite - URL shortener](#3-linklite---url-shortener)
4. [PicShare - upload pipeline and hybrid fan-out](#4-picshare---upload-pipeline-and-hybrid-fan-out)
5. [ChatPulse - WebSocket message delivery](#5-chatpulse---websocket-message-delivery)
6. [ShopStack - microservices and order workflow](#6-shopstack---microservices-and-order-workflow)
7. [Multi-region disaster recovery](#7-multi-region-disaster-recovery)
8. [Related documents](#related-documents)

---

## 1. Shared platform overview

```text
                          ┌────────────────────────────────────┐
                          │  Users - browsers and mobile apps  │
                          └─────────────────┬──────────────────┘
                                            │
┌─ Edge - global ───────────────────────────┼────────────────────────────────────────────────────────────┐
│                                           ▼                                                            │
│ ┌────────────────┐     ┌──────────────────────────────────────┐    ┌──────────────────┐   ┌──────────┐ │
│ │ Route 53 (DNS) ├────▶│     CloudFront (CDN, edge cache)     ├────┤ AWS WAF + Shield ├───┤ ACM TLS  │ │
│ └────────────────┘     └────┬─────────────────────┬───────┬───┘    └──────────────────┘   └──────────┘ │
└─────────────────────────────┼─────────────────────┼───────┼────────────────────────────────────────────┘
                    ┌─────────┘                     │       └──────────────────────────┐
                    │ APIs: LinkLite, ChatPulse     │ HTTPS: PicShare, ShopStack       │ static + media
┌─ AWS Region ap-south-1 (Mumbai) - VPC 10.0.0.0/16 - 3 AZs ───────────────────────────┼─────────────────┐
│                   ▼                               ▼                                  ▼                 │
│  ┌────────────────────────────────┐   ┌────────────────────────┐      ┌────────────────────────────┐   │
│  │ API Gateway (REST + WebSocket) │   │  ALB (public subnets)  │      │ S3 (static sites + media)  │   │
│  └────────────────┬───────────────┘   └───────────┬────────────┘      └────────────────────────────┘   │
│                   │                               │                                                    │
│                   ▼                               ▼                                                    │
│  ┌────────────────────────────────┐   ┌────────────────────────┐    ┌───────────────────────────────┐  │
│  │        Lambda functions        │   │  ECS Fargate services  ├───▶│       SQS queues + DLQs       │  │
│  │  LinkLite, ChatPulse, workers  │   │  PicShare, ShopStack   │    │  SNS topics, EventBridge bus  │  │
│  └────────────────┬───────────────┘   └───────────┬────────────┘    └───────────────────────────────┘  │
│                   │                               │                                                    │
│           ┌───────┴─────────────┬─────────────────┴────┬─────────────────────┐   isolated subnets      │
│           ▼                     ▼                      ▼                     ▼                         │
│  ┌────────────────┐   ┌──────────────────┐   ┌───────────────────┐   ┌───────────────┐                 │
│  │    DynamoDB    │   │  RDS PostgreSQL  │   │ ElastiCache Redis │   │  OpenSearch   │                 │
│  └────────────────┘   └──────────────────┘   └───────────────────┘   └───────────────┘                 │
│                                                                                                        │
│  ┌──────────────────────────────────────────────┐   ┌───────────────────────────────────────────────┐  │
│  │  Security: IAM roles, KMS, Secrets Manager,  │   │   Observability: CloudWatch metrics + logs,   │  │
│  │       Cognito JWTs, ACM, VPC endpoints       │   │      X-Ray traces, ADOT / OpenTelemetry       │  │
│  └──────────────────────────────────────────────┘   └───────────────────────────────────────────────┘  │
│                                                                                                        │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘

  DR region ap-southeast-1 (Singapore) mirrors this layout per product strategy - see diagram 7
```

**What it shows.** Every product shares the same building blocks:

- **Edge (global):** Route 53 resolves the domain. CloudFront serves cached content from the location nearest the user. AWS WAF and Shield filter attacks before they reach the region. ACM provides the TLS certificates.
- **Entry points:** API Gateway fronts the serverless products (LinkLite, ChatPulse). An Application Load Balancer fronts the container products (PicShare, ShopStack). S3 serves static sites and media through CloudFront.
- **Compute:** Lambda functions and ECS Fargate services run in private subnets and hand slow work to SQS, SNS and EventBridge.
- **Data:** DynamoDB, RDS PostgreSQL, ElastiCache Redis and OpenSearch sit in isolated subnets with no internet route.
- **Cross-cutting:** security (IAM, KMS, Secrets Manager, Cognito) and observability (CloudWatch, X-Ray, OpenTelemetry) apply to everything.

---

## 2. Three-tier VPC across three AZs

```text
                                        ┌────────────────────────┐
                                        │     Internet users     │
                                        └────────────┬───────────┘
                                                     │
                                                     ▼
                                          ┌────────────────────┐
                                          │  Internet gateway  │
                                          └──────────┬─────────┘
                            ┌────────────────────────┴─────────┬──────────────────────────────────┐
┌─ VPC 10.0.0.0/16 ─────────┼──────────────────────────────────┼──────────────────────────────────┼───────┐
│                           │                                  │                                  │       │
│ ┌─ AZ ap-south-1a ────────┼─────┐  ┌─ AZ ap-south-1b ────────┼─────┐  ┌─ AZ ap-south-1c ────────┼─────┐ │
│ │                         ▼     │  │                         ▼     │  │                         ▼     │ │
│ │ ┌───────────────────────────┐ │  │ ┌───────────────────────────┐ │  │ ┌───────────────────────────┐ │ │
│ │ │    Public 10.0.0.0/20     │ │  │ │    Public 10.0.16.0/20    │ │  │ │    Public 10.0.32.0/20    │ │ │
│ │ │   ALB node, NAT gateway   │ │  │ │   ALB node, NAT gateway   │ │  │ │   ALB node, NAT gateway   │ │ │
│ │ └───────┬───────────────────┘ │  │ └───────┬───────────────────┘ │  │ └───────┬───────────────────┘ │ │
│ │         │ 443 from sg-alb     │  │         │ 443 from sg-alb     │  │         │ 443 from sg-alb     │ │
│ │         ▼                     │  │         ▼                     │  │         ▼                     │ │
│ │ ┌───────────────────────────┐ │  │ ┌───────────────────────────┐ │  │ ┌───────────────────────────┐ │ │
│ │ │ Private app 10.0.64.0/20  │ │  │ │ Private app 10.0.80.0/20  │ │  │ │ Private app 10.0.96.0/20  │ │ │
│ │ │  ECS tasks, Lambda ENIs   │ │  │ │  ECS tasks, Lambda ENIs   │ │  │ │  ECS tasks, Lambda ENIs   │ │ │
│ │ └───────┬───────────────────┘ │  │ └───────┬───────────────────┘ │  │ └───────┬───────────────────┘ │ │
│ │         │ 5432/6379 sg-app    │  │         │ 5432/6379 sg-app    │  │         │ 5432/6379 sg-app    │ │
│ │         ▼                     │  │         ▼                     │  │         ▼                     │ │
│ │ ┌───────────────────────────┐ │  │ ┌───────────────────────────┐ │  │ ┌───────────────────────────┐ │ │
│ │ │  Isolated 10.0.128.0/20   │ │  │ │  Isolated 10.0.144.0/20   │ │  │ │  Isolated 10.0.160.0/20   │ │ │
│ │ │    RDS primary, Redis     │ │  │ │  RDS standby, Redis rep.  │ │  │ │  OpenSearch, Redis rep.   │ │ │
│ │ └───────────────────────────┘ │  │ └───────────────────────────┘ │  │ └───────────────────────────┘ │ │
│ └───────────────────────────────┘  └───────────────────────────────┘  └───────────────────────────────┘ │
│                                                                                                         │
│  Gateway endpoints: S3, DynamoDB  |  Interface endpoints: SQS, SNS, Secrets Manager, ECR, Logs          │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────┘

 SG chain:  sg-alb (443 from internet) ──▶ sg-app (only from sg-alb) ──▶ sg-db (only from sg-app)
 Isolated subnets: no internet route.  Private app subnets: outbound only via the NAT in their AZ.
```

**What it shows.** One VPC (`10.0.0.0/16`) spans three Availability Zones. Each AZ has the same three subnet tiers, each a `/20` of 4,096 addresses:

| Tier | AZ a | AZ b | AZ c | Contents |
|---|---|---|---|---|
| Public | `10.0.0.0/20` | `10.0.16.0/20` | `10.0.32.0/20` | ALB nodes, NAT gateways |
| Private app | `10.0.64.0/20` | `10.0.80.0/20` | `10.0.96.0/20` | ECS tasks, VPC-attached Lambdas |
| Isolated data | `10.0.128.0/20` | `10.0.144.0/20` | `10.0.160.0/20` | RDS, ElastiCache, OpenSearch |

Traffic only flows **down** the chain: the internet reaches the ALB, the ALB reaches the app tier, and the app tier reaches the data tier. Each hop is enforced by a security group that accepts traffic only from the group above it. Losing a whole AZ removes one column. The other two keep serving.

---

## 3. LinkLite - URL shortener

```text
           ┌────────────────────────┐       serves UI     ┌────────────────────────────────────────────┐
           │   Users and browsers   │◀────────────────────┤ Web app: S3 + CloudFront (app.lnk.example) │
           └────────────┬───────────┘                     └────────────────────────────────────────────┘
                        ▼
  ┌────────────────────────────────────────────┐      ┌─ How a request flows ──────────────────────────┐
  │  Route 53 - lnk.example, api.lnk.example   │      │ Redirect: Redis GET, hit -> 302 at once        │
  └─────────────────────┬──────────────────────┘      │ Miss: DynamoDB GetItem, then SET in Redis      │
                        ▼                             │ Create: next ID from block -> permute          │
  ┌────────────────────────────────────────────┐      │         -> Base62, 7 chars -> PutItem          │
  │  CloudFront + AWS WAF (rate-based rules)   │      │ Peak 12,000 redirects/s - 1 M new links/day    │
  └─────────────────────┬──────────────────────┘      │                                                │
                        ▼                             └────────────────────────────────────────────────┘
  ┌────────────────────────────────────────────┐
  │  API Gateway REST - /v1/links and /{code}  │
  └─────────┬────────────────────────┬─────────┘
            │ POST /v1/links         │ GET /{code}
            ▼                        ▼
  ┌──────────────────┐    ┌────────────────────┐    ┌───────────────────────┐   ┌────────────────────┐
  │      Lambda      │    │  Lambda redirect   ├───▶│          SQS          ├──▶│       Lambda       │
  │   create-link    │    │  302, opt-in 301   │    │ linklite-click-events │   │  click-aggregator  │
  └─────┬───────┬────┘    └──────────┬─────┬───┘    └───────────────────────┘   └──────────┬─────────┘
        │       │                    │     │                                               │
        │       └──────────────┐     │     └───────────────────┐                           │
        ▼                      ▼     ▼                         ▼                           ▼
  ┌────────────────────┐   ┌──────────────────┐   ┌────────────────────────┐   ┌─────────────────────────┐
  │ DynamoDB id_ranges │   │  DynamoDB links  │   │   ElastiCache Redis    │   │        DynamoDB         │
  │ ID blocks of 1,000 │   │  PK short_code   │   │ cache-aside, 24 h TTL  │   │    link_daily_stats     │
  └────────────────────┘   └──────────────────┘   └────────────────────────┘   └─────────────────────────┘
```

**What it shows.**

- **Create (`POST /v1/links`):** the `create-link` Lambda takes the next ID from its reserved block of 1,000 (`id_ranges`), scrambles it with a permutation, Base62-encodes it to 7 characters and writes it to `links` with a conditional put.
- **Redirect (`GET /{code}`):** the `redirect` Lambda checks Redis first. On a hit it answers `302` immediately. On a miss it reads `links` in DynamoDB and fills the cache.
- **Analytics:** every redirect drops a `link.clicked` event on SQS. `click-aggregator` rolls the events up into `link_daily_stats`. A failure here never blocks a redirect.
- The web app is a static site on S3 behind CloudFront that calls the same API.

---

## 4. PicShare - upload pipeline and hybrid fan-out

```text
┌─ A. Upload pipeline ────────────────────────────────────────────────────────────────────────────────────┐
│                                                                                                         │
│ ┌──────────────┐  [1]   ┌────────────────────┐        ┌────────────────────┐                            │
│ │    Mobile    ├───────▶│    post-service    ├───────▶│  DynamoDB uploads  │                            │
│ │     app      │◀───────┤  POST /v1/uploads  │        │   status PENDING   │                            │
│ └──────┬───────┘  [2]   └────────────────────┘        └────────────────────┘                            │
│        │ [3] PUT photo to pre-signed URL  ▲                                                             │
│        ▼                                  │ [6] mark post READY                                         │
│ ┌──────────────────┐ [4]  ┌───────────────┴──┐ [5]  ┌────────────────────┐     ┌──────────────────────┐ │
│ │        S3        ├─────▶│      Lambda      ├─────▶│  S3 media-derived  ├────▶│      CloudFront      │ │
│ │ media-originals  │      │  image-resizer   │      │  150/640/1080 px   │     │ img.picshare.example │ │
│ └──────────────────┘      └──────────────────┘      └────────────────────┘     └──────────────────────┘ │
│                                                                                                         │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────┘

┌─ B. Hybrid fan-out and feed ────────────────────────────────────────────────────────────────────────────┐
│                                                                                                         │
│ ┌────────────────┐      ┌──────────────────────┐      ┌──────────────────────┐      ┌─────────────────┐ │
│ │  post-service  ├─────▶│         SNS          ├─────▶│         SQS          ├─────▶│   ECS fan-out   │ │
│ │   post.ready   │      │ picshare-post-events │      │ picshare-feed-fanout │      │     workers     │ │
│ └────────────────┘      └──────────────────────┘      └──────────────────────┘      └────────┬────────┘ │
│                                                                                              │          │
│                                                      only authors with <= 100,000 followers  │          │
│                                                                                              ▼          │
│ ┌──────────────────────┐ [a] ┌────────────────────┐    ┌──────────────────┐   ┌───────────────────────┐ │
│ │     feed-service     ├────▶│ ElastiCache Redis  │    │  DynamoDB posts  │   │  DynamoDB feed_items  │ │
│ │     GET /v1/feed     │     │  feed pages, 60 s  │    │    author GSI    │   │  pushed, 30-day TTL   │ │
│ └─────┬─────┬──────────┘     └────────────────────┘    └──────────────────┘   └───────────────────────┘ │
│       │     │                                                   ▲                         ▲             │
│       │     └───────────────────────────────────────────────────┘                         │             │
│       │         [c] pull recent posts of followed celebrities                             │             │
│       │                                                                                   │             │
│       └───────────────────────────────────────────────────────────────────────────────────┘             │
│                 [b] read pushed items                                                                   │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Panel A, upload pipeline:**

1. **[1]** The app asks `post-service` to start an upload. An `uploads` row is recorded as `PENDING`.
2. **[2]** The service returns a short-lived pre-signed S3 URL.
3. **[3]** The app uploads the photo **directly** to the originals bucket, so our servers never carry the bytes.
4. **[4]** The S3 `ObjectCreated` event triggers `image-resizer`.
5. **[5]** It writes thumb (150 px), medium (640 px) and large (1080 px) versions to the derived bucket, served by CloudFront.
6. **[6]** The resizer tells `post-service` the post is `READY`.

**Panel B, hybrid fan-out.** `post.ready` flows SNS → SQS → fan-out workers. Authors with **≤ 100,000 followers** are pushed into each follower's `feed_items`. Celebrity posts are not fanned out. When a user opens the feed, `feed-service` checks the Redis page cache **[a]**, reads the pushed items **[b]**, pulls recent posts from followed celebrities via the `posts` author GSI **[c]**, merges them and caches the page for 60 seconds.

---

## 5. ChatPulse - WebSocket message delivery

```text
┌────────────────┐   [1]      ┌────────────────────────────────────────────┐    [5]     ┌────────────────┐
│   Sender app   ├───────────▶│         API Gateway WebSocket API          ├───────────▶│ Recipient app  │
│   WebSocket    │◀───────────┤         wss://ws.chatpulse.example         │◀───────────┤     online     │
└────────────────┘   [2]      └─────────┬──────────────────────────────────┘    [6]     └────────────────┘
                                        │ invoke                    ▲ [4] POST @connections
                                        ▼                           │
                              ┌─────────────────────────────────────┴──────┐
                              │         Lambda: sendMessage route          │
                              │     validate, store, look up, deliver      │
                              └──────────────────────┬─────────────────────┘
           ┌───────────────────────────┬─────────────┴──────────┬───────────────────────────┐
           ▼ [3] store first           ▼                        ▼                           ▼ [7] offline
┌──────────────────────┐   ┌──────────────────────┐   ┌────────────────────┐   ┌─────────────────────────┐
│  DynamoDB messages   │   │ DynamoDB connections │   │   Redis presence   │   │        DynamoDB         │
│    idempotent put    │   │ is recipient online? │   │ typing, last-seen  │   │   pending_deliveries    │
└──────────────────────┘   └──────────────────────┘   └────────────────────┘   └────────────┬────────────┘
                                                                                            │
                                                                                            ▼
┌──────────────────┐      ┌────────────────────┐    ┌──────────────────┐       ┌─────────────────────────┐
│  Recipient app   │◀─────┤  SNS mobile push   │◀───┤      Lambda      │◀──────┤           SQS           │
│     offline      │      │     APNs / FCM     │    │   push-sender    │       │ chatpulse-offline-push  │
└─────────┬────────┘      └────────────────────┘    └──────────────────┘       └─────────────────────────┘
          │ [8] on reconnect
          ▼
┌──────────────────────────────────────────────────┐
│   REST GET /v1/sync - returns pending messages   │
└──────────────────────────────────────────────────┘
```

**What it shows.**

1. **[1]** The sender sends `sendMessage` over its open WebSocket.
2. **[2]** The server replies with an ack carrying the `message_id` and status `SENT`. The ack goes out **only after** step 3 succeeds.
3. **[3]** The `sendMessage` Lambda stores the message in `messages` first (idempotent on `client_msg_id`). It then checks `connections` to see whether each recipient is online, and updates presence in Redis.
4. **[4]** For an online recipient, the Lambda posts the message to their connection through the `@connections` API.
5. **[5]** API Gateway pushes the message to the recipient app.
6. **[6]** The recipient acks `DELIVERED` (and later `READ`).
7. **[7]** For an offline recipient, the message goes into `pending_deliveries` and onto SQS `chatpulse-offline-push`. The `push-sender` Lambda then sends a mobile notification through SNS.
8. **[8]** When the app reconnects, `GET /v1/sync` returns everything still pending, so nothing is lost even if the push never arrived.

---

## 6. ShopStack - microservices and order workflow

```text
┌──────────────────┐      ┌──────────────────────────────────────┐      ┌───────────────────────────────┐
│     Shoppers     ├─────▶│    CloudFront + AWS WAF + Shield     ├─────▶│   ALB - path-based routing    │
└──────────────────┘      └──────────────────────────────────────┘      └───────────────┬───────────────┘
                                                                                        ▼
┌─ ECS Fargate services - private app subnets ───────────────────────────────────────────────────────────────┐
│                                                                                                            │
│ ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  ┌─────────────────────────┐  │
│ │   catalog-service    │  │    search-service    │  │     cart-service     │  │ recommendation-service  │  │
│ └──────────────────────┘  └──────────────────────┘  └──────────────────────┘  └─────────────────────────┘  │
│                                                                                                            │
│ ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  ┌─────────────────────────┐  │
│ │    order-service     │  │   payment-service    │  │  inventory-service   │  │  notification-service   │  │
│ └──────────────────────┘  └──────────────────────┘  └──────────────────────┘  └─────────────────────────┘  │
│                                                                                                            │
└──────────────────────────────────────────────────────┬─────────────────────────────────────────────────────┘
              ┌─────────────────────────┬──────────────┴──────────┬──────────────────────────┐
              ▼                         ▼                         ▼                          ▼
  ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  ┌─────────────────────────┐
  │    RDS PostgreSQL    │  │      OpenSearch      │  │    DynamoDB carts    │  │   SageMaker endpoint    │
  │ Multi-AZ, per schema │  │    products index    │  │   + Redis hot data   │  │   + S3 product images   │
  └──────────────────────┘  └──────────────────────┘  └──────────────────────┘  └─────────────────────────┘


┌─ Order workflow - asynchronous and idempotent ─────────────────────────────────────────────────────────────┐
│                                                                                                            │
│ ┌─────────────────────┐     ┌──────────────────────┐     ┌───────────────┐    ┌─────────────────────────┐  │
│ │    order-service    ├────▶│ one RDS transaction  ├────▶│ outbox relay  ├───▶│        SNS topic        │  │
│ │ POST /v1/orders 202 │     │ orders + outbox row  │     │   publishes   │    │ shopstack-order-events  │  │
│ └─────────────────────┘     └──────────────────────┘     └───────────────┘    └────────────┬────────────┘  │
│             ┌─────────────────────────┬─────────────────────────┬──────────────────────────┤               │
│             ▼                         ▼                         ▼                          ▼               │
│ ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  ┌─────────────────────────┐  │
│ │   inventory-queue    │  │    payment-queue     │  │  notification-queue  │  │     analytics-queue     │  │
│ │      SQS + DLQ       │  │      SQS + DLQ       │  │      SQS + DLQ       │  │        SQS + DLQ        │  │
│ └───────────┬──────────┘  └───────────┬──────────┘  └──────────────────────┘  └─────────────────────────┘  │
│             │                         │                                                                    │
│             ▼                         ▼                                                                    │
│ ┌──────────────────────┐  ┌──────────────────────┐  charge  ┌──────────────────────────┐                   │
│ │  inventory-service   │  │   payment-service    ├─────────▶│     Payment provider     │                   │
│ │ conditional reserve  │  │ same idempotency key │◀─────────┤ external, signed webhook │                   │
│ └──────────────────────┘  └──────────────────────┘  webhook └──────────────────────────┘                   │
│                                                                                                            │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

 Only a verified webhook result moves the order PENDING -> PAYMENT_PROCESSING -> CONFIRMED.
```

**What it shows.**

- **Top panel:** the ALB routes by path to eight ECS Fargate services. Each service owns its data: RDS schemas per service, the OpenSearch `products` index, DynamoDB `carts`, Redis for hot data, and a SageMaker endpoint for recommendations.
- **Bottom panel, order workflow:** `order-service` writes the order (`PENDING`) **and** an `outbox` row in one transaction, then returns `202 Accepted`. The outbox relay publishes `order.placed` to SNS, which fans out to four SQS queues, each with a DLQ. `inventory-service` reserves stock with a conditional update. `payment-service` charges the external provider with the same idempotency key. The provider's signed webhook is the only thing that can confirm payment.

---

## 7. Multi-region disaster recovery

```text
             ┌──────────────────────────────────────────────────────────────────────────────┐
             │   Route 53 - latency routing (LinkLite), failover routing + health checks    │
             └───────────┬──────────────────────────────────────────────────────┬───────────┘
                         │                                                      │
                         ▼                                                      ▼
┌─ ap-south-1 Mumbai - primary ────────┐                          ┌─ ap-southeast-1 Singapore - DR ──────┐
│                                      │                          │                                      │
│ ┌──────────────────────────────────┐ │  DynamoDB global tables  │ ┌──────────────────────────────────┐ │
│ │        LinkLite - active         │◀┼──────────────────────────┼▶│        LinkLite - active         │ │
│ │ API GW, Lambda, Redis, DynamoDB  │ │                          │ │ full stack, serves nearby users  │ │
│ └──────────────────────────────────┘ │                          │ └──────────────────────────────────┘ │
│                                      │                          │                                      │
│ ┌──────────────────────────────────┐ │  DynamoDB global tables  │ ┌──────────────────────────────────┐ │
│ │       ChatPulse - primary        │◀┼──────────────────────────┼▶│     ChatPulse - warm standby     │ │
│ │ WebSocket API, Lambda, DynamoDB  │ │                          │ │     scaled-down stack, ready     │ │
│ └──────────────────────────────────┘ │                          │ └──────────────────────────────────┘ │
│                                      │                          │                                      │
│ ┌──────────────────────────────────┐ │   RDS replica + S3 CRR   │ ┌──────────────────────────────────┐ │
│ │       ShopStack - primary        │─┼──────────────────────────┼▶│     ShopStack - warm standby     │ │
│ │  ECS services, RDS, OpenSearch   │ │                          │ │   scaled-down ECS, RDS replica   │ │
│ └──────────────────────────────────┘ │                          │ └──────────────────────────────────┘ │
│                                      │                          │                                      │
│ ┌──────────────────────────────────┐ │   S3 CRR + RDS replica   │ ┌──────────────────────────────────┐ │
│ │        PicShare - primary        │─┼──────────────────────────┼▶│      PicShare - pilot light      │ │
│ │   ECS, S3 media, RDS, DynamoDB   │ │                          │ │   data replicated, compute off   │ │
│ └──────────────────────────────────┘ │                          │ └──────────────────────────────────┘ │
│                                      │                          │                                      │
└──────────────────────────────────────┘                          └──────────────────────────────────────┘

 RTO / RPO:  LinkLite <= 5 min / <= 1 min   ChatPulse <= 15 min / <= 1 min
             ShopStack <= 30 min / <= 5 min  PicShare <= 2 h / <= 15 min
```

**What it shows.** Route 53 sends users to the right region: latency routing for active-active LinkLite, and health-checked failover routing for the others. Each product gets the DR strategy its business impact justifies:

| Product | Strategy | What runs in Singapore | Replication | RTO | RPO |
|---|---|---|---|---|---|
| LinkLite | Multi-site active-active | Full stack, serving traffic | DynamoDB global tables | ≤ 5 min | ≤ 1 min |
| ChatPulse | Warm standby | Scaled-down full stack | DynamoDB global tables | ≤ 15 min | ≤ 1 min |
| ShopStack | Warm standby | Scaled-down ECS, RDS cross-region replica | RDS replica, S3 CRR, OpenSearch snapshots | ≤ 30 min | ≤ 5 min |
| PicShare | Pilot light | Data only, compute started by Terraform | S3 CRR, RDS replica, DynamoDB PITR + global table for `posts` | ≤ 2 h | ≤ 15 min |

Copying data is only half of DR. Every drill also covers DNS failover, secrets, IAM, configuration and promoting databases.

---

## Related documents

- [../_canonical-reference.md](../_canonical-reference.md): names, CIDRs, tables and targets used in these diagrams
- [../02-hld-high-level-design.md](../02-hld-high-level-design.md): colourful Mermaid versions of these architectures
- [../09-networking-and-traffic-routing.md](../09-networking-and-traffic-routing.md): VPC, subnets and routing in depth
- [../13-deployment-and-infrastructure.md](../13-deployment-and-infrastructure.md): environments, deployment and DR runbooks
- [../16-architecture-decision-records.md](../16-architecture-decision-records.md): why each piece is there
- [../17-resilience-and-scaling-patterns.md](../17-resilience-and-scaling-patterns.md): patterns behind the fan-out, caching and DR choices
