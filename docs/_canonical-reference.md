# Canonical Reference

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline

This is the **single source of truth** for the whole documentation package. Every other document — the study guide, the PRD, HLD, LLD, ERDs, API specification, sequence diagrams and the slide deck — uses the names, numbers and decisions defined here. If two documents ever disagree, **this file wins**.

---

## 1. What this package designs

The package teaches AWS system design by fully designing **four reference systems**, each one chosen because it stresses a different part of a cloud architecture.

| Code | Product name | "Think of it like…" | What it teaches most |
|---|---|---|---|
| **LL** | **LinkLite** | a URL shortener (Bitly-style) | Read-heavy traffic, caching, ID generation, serverless |
| **PS** | **PicShare** | a photo-sharing social app (Instagram-style) | Media storage, CDN, async processing, feed fan-out |
| **CP** | **ChatPulse** | a real-time chat app (WhatsApp-style) | WebSockets, presence, offline delivery, ordering |
| **SS** | **ShopStack** | an e-commerce marketplace (Amazon-style) | Microservices, payments, inventory, order workflow, search |

All product names are fictional. All domains use the reserved `.example` top-level domain.

---

## 2. Global conventions

| Item | Value |
|---|---|
| Primary AWS region | `ap-south-1` (Mumbai) — 3 Availability Zones: `ap-south-1a`, `ap-south-1b`, `ap-south-1c` |
| Disaster-recovery region | `ap-southeast-1` (Singapore) |
| Environments | `dev`, `staging`, `prod` — **one AWS account per environment** under AWS Organizations, plus `shared-services` (ECR, CI roles) and `security-audit` (CloudTrail, GuardDuty, Security Hub) |
| Resource naming | `<product>-<env>-<component>` e.g. `linklite-prod-links`, `shopstack-staging-order-service` |
| Infrastructure as Code | Terraform (modules: `network`, `ecs-service`, `lambda-api`, `dynamodb-table`, `rds-postgres`, `elasticache-redis`, `observability`) |
| CI/CD | GitHub Actions → AWS via **OIDC** role `gha-deploy-role` (no long-lived keys) |
| Container registry | Amazon ECR in `shared-services` |
| Authentication | Amazon Cognito user pools issuing **JWT** access tokens (stateless app tier) |
| Secrets | AWS Secrets Manager (DB credentials, payment keys); SSM Parameter Store (config) |
| Encryption | KMS customer-managed keys per product; TLS 1.2+ everywhere via ACM certificates |
| Observability | CloudWatch (metrics, logs, alarms, dashboards) + AWS X-Ray + OpenTelemetry (ADOT collector) |
| IDs | UUID v4 for entities in relational tables; **ULID** (time-sortable) for messages, posts and events |
| Time | All timestamps stored in UTC, ISO-8601 in APIs (`2026-12-10T09:30:00Z`), epoch seconds for DynamoDB TTL attributes |
| Money | Integer minor units (`amount_cents`) + ISO-4217 currency (`INR`, `USD`) — never floats |

### Network baseline (all products)

| Layer | Subnets (per AZ, `/20`) | What lives there |
|---|---|---|
| VPC | `10.0.0.0/16` | — |
| Public | `10.0.0.0/20`, `10.0.16.0/20`, `10.0.32.0/20` | Internet-facing ALB / NLB, NAT gateways |
| Private app | `10.0.64.0/20`, `10.0.80.0/20`, `10.0.96.0/20` | ECS Fargate tasks, VPC-attached Lambdas |
| Isolated data | `10.0.128.0/20`, `10.0.144.0/20`, `10.0.160.0/20` | RDS, ElastiCache, OpenSearch (no route to internet) |

Security-group chain: **`sg-alb`** (443 from internet) → **`sg-app`** (only from `sg-alb`) → **`sg-db`** (5432/6379 only from `sg-app`). VPC endpoints (gateway) for S3 and DynamoDB; interface endpoints for SQS, SNS, Secrets Manager, ECR, CloudWatch Logs.

---

## 3. System 1 — LinkLite (URL shortener)

**Domains:** short links `https://lnk.example/{code}` · API `https://api.lnk.example/v1` · web app `https://app.lnk.example`

**Traffic assumptions:** 100 M stored links · 100 M redirects/day (≈ 1,160 req/s average, **12,000 req/s peak**) · 1 M new links/day (≈ 12 req/s) · read : write ≈ **100 : 1** · storage ≈ 100 M × 0.5 KB ≈ **50 GB**.

**Architecture:** User → Route 53 → CloudFront (+ AWS WAF) → API Gateway (REST) → Lambda (Node.js 20, in VPC) → ElastiCache for Redis (cache-aside) → DynamoDB. Static web app on S3 + CloudFront. Click events → SQS `linklite-click-events` → Lambda `click-aggregator` → DynamoDB `link_daily_stats`.

**Short-code generation:** counter-range allocator. Each Lambda instance reserves a block of **1,000 IDs** from DynamoDB table `id_ranges` (atomic `UpdateItem ADD`). The numeric ID is passed through a reversible **multiplicative permutation** (so codes are not guessable/sequential) and **Base62**-encoded (`0-9a-zA-Z`), left-padded to **7 characters** → 62⁷ ≈ **3.5 trillion** codes. Custom aliases: 4–30 chars `[A-Za-z0-9_-]`, written with a conditional put (`attribute_not_exists(short_code)`).

**Redirect:** HTTP **302** (temporary) by default so every click is counted; owner can opt into 301 for permanent links (see ADR-006).

| Table (DynamoDB) | Keys | Main attributes |
|---|---|---|
| `links` | PK `short_code` | `long_url`, `owner_id`, `created_at`, `expires_at` (TTL), `redirect_type` (301/302), `is_active` · GSI `owner_id-created_at-index` |
| `id_ranges` | PK `counter_name` | `next_value` |
| `link_daily_stats` | PK `short_code`, SK `date` (`YYYY-MM-DD`) | `clicks`, `countries` (map), `referrers` (map) |

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/v1/links` | Create short link `{long_url, custom_alias?, expires_at?, redirect_type?}` → `201 {short_code, short_url}` |
| `GET` | `/{short_code}` | Redirect (`302`/`301`, `404` unknown, `410` expired/disabled) |
| `GET` | `/v1/links/{short_code}` | Link metadata (owner only) |
| `GET` | `/v1/links?cursor=&limit=` | List my links |
| `DELETE` | `/v1/links/{short_code}` | Disable a link (soft delete) |
| `GET` | `/v1/links/{short_code}/stats?from=&to=` | Daily click stats |

---

## 4. System 2 — PicShare (photo sharing)

**Domains:** API `https://api.picshare.example/v1` · images `https://img.picshare.example` (CloudFront) · web `https://www.picshare.example`

**Traffic assumptions:** 20 M daily active users · 2 M photo uploads/day (≈ 23/s avg, 300/s peak) · average original 2 MB · 200 M feed loads/day (≈ 2,300 req/s avg, **10,000 req/s peak**).

**Architecture:** Client asks API for a **pre-signed S3 URL** → uploads directly to S3 `picshare-prod-media-originals` → S3 event → Lambda `image-resizer` creates **thumb (150 px), medium (640 px), large (1080 px)** in `picshare-prod-media-derived` → post marked `READY` → SNS `picshare-post-events` → SQS `picshare-feed-fanout` → ECS fan-out workers. API tier: ALB → ECS Fargate services `user-service`, `post-service`, `feed-service`, `social-graph-service`. Images served by CloudFront from the derived bucket.

**Feed strategy — hybrid fan-out:** authors with **≤ 100,000 followers** use **push (fan-out on write)** into followers' `feed_items`; authors **above 100,000** ("celebrities", `is_celebrity = true`) use **pull (fan-out on read)** — their recent posts are merged into the feed at read time. Assembled feed pages cached in Redis for 60 s.

| Store | Table | Keys | Main attributes |
|---|---|---|---|
| RDS PostgreSQL (Multi-AZ + 2 read replicas) | `users` | PK `user_id` (UUID) | `username` (unique), `display_name`, `bio`, `avatar_key`, `follower_count`, `following_count`, `is_celebrity`, `created_at` |
| RDS PostgreSQL | `follows` | PK (`follower_id`, `followee_id`) | `created_at` · index on `followee_id` |
| DynamoDB | `uploads` | PK `upload_id` | `user_id`, `s3_key`, `content_type`, `status` (`PENDING`/`UPLOADED`/`EXPIRED`), `expires_at` (TTL) |
| DynamoDB | `posts` | PK `post_id` (ULID) | `author_id`, `caption`, `media` (map: `thumb`,`medium`,`large` keys), `status` (`PROCESSING`/`READY`/`FAILED`/`DELETED`), `like_count`, `comment_count`, `created_at` · GSI `author_id-created_at-index` |
| DynamoDB | `feed_items` | PK `user_id`, SK `created_at#post_id` | `author_id`, `ttl` (30 days) |
| DynamoDB | `likes` | PK `post_id`, SK `user_id` | `created_at` |
| DynamoDB | `comments` | PK `post_id`, SK `created_at#comment_id` | `author_id`, `text` |

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/v1/uploads` | Get pre-signed upload URL `{content_type, size_bytes}` → `{upload_id, upload_url, expires_in}` |
| `POST` | `/v1/posts` | Create post `{upload_id, caption}` → `202 {post_id, status: PROCESSING}` |
| `GET` | `/v1/posts/{post_id}` | Get a post |
| `DELETE` | `/v1/posts/{post_id}` | Delete own post |
| `GET` | `/v1/feed?cursor=&limit=` | Home feed (cursor-paginated) |
| `GET` | `/v1/users/{user_id}` | Profile |
| `GET` | `/v1/users/{user_id}/posts?cursor=` | A user's posts |
| `PUT` / `DELETE` | `/v1/users/{user_id}/follow` | Follow / unfollow |
| `PUT` / `DELETE` | `/v1/posts/{post_id}/like` | Like / unlike (idempotent) |
| `POST` / `GET` | `/v1/posts/{post_id}/comments` | Add / list comments |

---

## 5. System 3 — ChatPulse (real-time chat)

**Domains:** WebSocket `wss://ws.chatpulse.example` · REST `https://api.chatpulse.example/v1`

**Traffic assumptions:** 10 M daily active users · **3 M concurrent connections** at peak · 500 M messages/day (≈ 5,800 msg/s avg, **25,000 msg/s peak**) · average text message 200 bytes.

**Architecture:** Client opens a WebSocket to **API Gateway WebSocket API** (routes `$connect`, `$disconnect`, `sendMessage`, `ack`, `typing`) → Lambda handlers. `$connect` validates the JWT and stores `connection_id ↔ user_id` in DynamoDB `connections`. `sendMessage` writes the message to DynamoDB `messages` (idempotent on `client_msg_id`), then for each recipient: **online** → push through the API Gateway `@connections` management API; **offline** → write to `pending_deliveries` and enqueue SQS `chatpulse-offline-push` → Lambda → SNS mobile push. On reconnect, the client calls `GET /v1/sync` to pull undelivered messages. Media goes to S3 via pre-signed URLs. Presence (online/last-seen, typing) kept in ElastiCache for Redis with short TTLs.

**Delivery guarantees:** at-least-once delivery + client-side de-duplication by `message_id`; per-conversation ordering by ULID `message_id`; message states `SENT → DELIVERED → READ`.

| Table (DynamoDB) | Keys | Main attributes |
|---|---|---|
| `connections` | PK `connection_id` | `user_id`, `connected_at`, `ttl` (24 h) · GSI `user_id-index` |
| `conversations` | PK `conversation_id` | `type` (`DIRECT`/`GROUP`), `title`, `member_ids` (set), `created_at`, `last_message_at` |
| `conversation_members` | PK `user_id`, SK `conversation_id` | `last_read_message_id`, `muted`, `joined_at` |
| `messages` | PK `conversation_id`, SK `message_id` (ULID) | `sender_id`, `client_msg_id`, `body`, `media_key`, `created_at`, `status` |
| `pending_deliveries` | PK `recipient_id`, SK `message_id` | `conversation_id`, `ttl` (30 days) |

| Channel | Route / Path | Purpose |
|---|---|---|
| WS | `$connect` | Authenticate (JWT), register connection |
| WS | `$disconnect` | Remove connection, update last-seen |
| WS | `sendMessage` | `{conversation_id, client_msg_id, body?, media_key?}` → server ack `{message_id, status: SENT}` |
| WS | `ack` | `{message_id, status: DELIVERED|READ}` |
| WS | `typing` | Ephemeral typing indicator (not stored) |
| REST | `GET /v1/conversations` | List my conversations |
| REST | `POST /v1/conversations` | Create direct/group conversation |
| REST | `GET /v1/conversations/{id}/messages?before=&limit=` | Message history (paginated) |
| REST | `GET /v1/sync?since=` | Fetch undelivered messages after reconnect |
| REST | `POST /v1/media/uploads` | Pre-signed URL for media |

> Scale-out note (ADR-012): beyond ~1 M concurrent connections per region a self-managed **ECS Fargate WebSocket gateway fleet behind an NLB** with Redis pub/sub for cross-node routing is the documented alternative.

---

## 6. System 4 — ShopStack (e-commerce)

**Domains:** web `https://www.shopstack.example` · API `https://api.shopstack.example/v1` · images `https://img.shopstack.example`

**Traffic assumptions:** 2 M daily active users · 10 M products · 100 M product views/day (≈ 1,200 req/s avg) · 20 M searches/day · 200,000 orders/day (≈ 2.3 orders/s avg, **100 orders/s during sale peaks**).

**Architecture:** Route 53 → CloudFront (+ WAF, Shield) → ALB → ECS Fargate microservices: `catalog-service`, `search-service`, `cart-service`, `order-service`, `payment-service`, `inventory-service`, `notification-service`, `recommendation-service`. Data: **RDS PostgreSQL Multi-AZ** (catalog, orders, payments, inventory — each service owns its own schema), **Amazon OpenSearch Service** (product search index), **DynamoDB** (`carts`), **ElastiCache for Redis** (hot product pages, rate limits), **S3 + CloudFront** (product images). Recommendations from an **Amazon SageMaker** endpoint trained on order history.

**Order workflow (asynchronous, idempotent):** `POST /v1/orders` with an `Idempotency-Key` header → order-service writes order `PENDING` + an `outbox` row in one transaction → outbox relay publishes `order.placed` to SNS `shopstack-order-events` → fans out to SQS `shopstack-inventory-queue`, `shopstack-payment-queue`, `shopstack-notification-queue`, `shopstack-analytics-queue`, plus the order-service's own `shopstack-order-updates-queue` (SNS filter: `inventory.*`, `payment.*`). Inventory reserves stock with a conditional atomic update; payment-service follows **"hold, then charge"** — it prepares a payment intent on `order.placed` and charges only after `inventory.reserved`, calling the external **payment provider** with the order's idempotency key; the provider's **signed webhook** confirms the result. Only a **verified** payment moves the order to `CONFIRMED`. Every queue has a DLQ (`<queue>-dlq`, `maxReceiveCount = 5`).

**Order state machine:** `PENDING → PAYMENT_PROCESSING → CONFIRMED → SHIPPED → DELIVERED`; `PAYMENT_PROCESSING → PAYMENT_FAILED → (PAYMENT_PROCESSING on retry | CANCELLED)`; `PENDING | PAYMENT_PROCESSING | CONFIRMED → CANCELLED` (before shipping).

**No overselling:** `UPDATE inventory SET available_qty = available_qty - :qty, reserved_qty = reserved_qty + :qty WHERE sku = :sku AND available_qty >= :qty` — zero rows updated means "out of stock". Reservations expire after **15 minutes** if payment does not complete.

| Store | Table | Keys | Main attributes |
|---|---|---|---|
| RDS (catalog) | `categories` | PK `category_id` | `name`, `parent_id`, `slug` |
| RDS (catalog) | `products` | PK `product_id` | `title`, `description`, `brand`, `category_id`, `status`, `rating_avg`, `created_at`, `updated_at` |
| RDS (catalog) | `skus` | PK `sku` | `product_id`, `attributes` (jsonb), `price_cents`, `currency` |
| RDS (catalog) | `product_images` | PK `image_id` | `product_id`, `s3_key`, `sort_order` |
| RDS (inventory) | `inventory` | PK `sku` | `available_qty`, `reserved_qty`, `updated_at` |
| RDS (inventory) | `inventory_reservations` | PK `reservation_id` | `order_id`, `sku`, `qty`, `status` (`HELD`/`COMMITTED`/`RELEASED`), `expires_at` |
| RDS (orders) | `customers` | PK `customer_id` | `email` (unique), `full_name`, `created_at` |
| RDS (orders) | `addresses` | PK `address_id` | `customer_id`, `line1`, `city`, `state`, `postal_code`, `country` |
| RDS (orders) | `orders` | PK `order_id` | `customer_id`, `status`, `total_cents`, `currency`, `shipping_address_id`, `idempotency_key` (unique), `created_at`, `updated_at` |
| RDS (orders) | `order_items` | PK (`order_id`, `sku`) | `qty`, `unit_price_cents` |
| RDS (orders) | `order_status_history` | PK `history_id` | `order_id`, `from_status`, `to_status`, `reason`, `changed_at` |
| RDS (orders) | `outbox` | PK `event_id` | `aggregate_type`, `aggregate_id`, `event_type`, `payload` (jsonb), `created_at`, `published_at` |
| RDS (payments) | `payments` | PK `payment_id` | `order_id`, `provider`, `provider_ref`, `amount_cents`, `currency`, `status` (`INITIATED`/`SUCCEEDED`/`FAILED`/`REFUNDED`), `idempotency_key` (unique), `created_at` |
| DynamoDB | `carts` | PK `cart_owner_id` (customer or guest session), SK `sku` | `qty`, `price_cents_snapshot`, `added_at`, `ttl` (guest carts 7 days) |
| OpenSearch | index `products` | `product_id` | `title`, `description`, `brand`, `category`, `price`, `rating`, `in_stock` |

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/products/search?q=&category=&min_price=&max_price=&sort=&cursor=` | Full-text search + filters |
| `GET` | `/v1/products/{product_id}` | Product detail (cached) |
| `GET` | `/v1/cart` | View cart |
| `POST` | `/v1/cart/items` | Add item `{sku, qty}` |
| `PATCH` / `DELETE` | `/v1/cart/items/{sku}` | Change qty / remove |
| `POST` | `/v1/orders` | Place order (header `Idempotency-Key`) → `202 {order_id, status: PENDING}` |
| `GET` | `/v1/orders/{order_id}` | Order status |
| `POST` | `/v1/orders/{order_id}/cancel` | Cancel before shipping |
| `POST` | `/v1/payments/webhook` | Payment provider callback (signature verified) |
| `GET` | `/v1/recommendations?context=home|product&product_id=` | Personalised recommendations |

---

## 7. Events and queues (all products)

| Product | Publisher → Channel | Event types | Consumers |
|---|---|---|---|
| LinkLite | redirect Lambda → SQS `linklite-click-events` | `link.clicked` | `click-aggregator` Lambda |
| PicShare | S3 `ObjectCreated` → Lambda | — | `image-resizer` |
| PicShare | post-service → SNS `picshare-post-events` | `post.created`, `post.ready`, `post.deleted` | SQS `picshare-feed-fanout` (fan-out workers), SQS `picshare-notifications` |
| ChatPulse | `sendMessage` Lambda → SQS `chatpulse-offline-push` | `message.undelivered` | push-sender Lambda → SNS mobile push |
| ShopStack | outbox relay → SNS `shopstack-order-events` | `order.placed`, `order.confirmed`, `order.cancelled`, `payment.succeeded`, `payment.failed`, `inventory.reserved`, `inventory.released` | SQS inventory / payment / notification / analytics queues, and `shopstack-order-updates-queue` (order-service) |
| ShopStack | services → EventBridge bus `shopstack-bus` | integration events (e.g. `catalog.product_updated`) | search indexer, SageMaker training pipeline, partner integrations |

Rules: SQS **standard** queues are at-least-once → **every consumer is idempotent**. FIFO queues only where strict ordering is required. DLQ on every queue, `maxReceiveCount = 5`, CloudWatch alarm on `ApproximateNumberOfMessagesVisible > 0` for every DLQ.

---

## 8. Service level objectives

| Product | SLI | SLO (rolling 30 days) |
|---|---|---|
| LinkLite | Redirect success rate | **99.95 %** |
| LinkLite | Redirect latency (server-side) | p99 ≤ **100 ms** |
| LinkLite | Create-link latency | p99 ≤ **300 ms** |
| PicShare | Feed API latency | p95 ≤ **300 ms** |
| PicShare | Upload → visible in feed | p95 ≤ **10 s** |
| PicShare | API availability | **99.9 %** |
| ChatPulse | Online message delivery latency | p95 ≤ **500 ms** |
| ChatPulse | Acknowledged messages lost | **0** |
| ChatPulse | WebSocket connect success | **99.95 %** |
| ShopStack | Order-placement API availability | **99.95 %** |
| ShopStack | Product page latency | p95 ≤ **400 ms** |
| ShopStack | Search latency | p95 ≤ **500 ms** |
| ShopStack | Oversold units | **0** |

## 9. Disaster recovery targets

| Product | Strategy | RTO | RPO | Key mechanisms |
|---|---|---|---|---|
| LinkLite | Multi-site **active-active** | ≤ 5 min | ≤ 1 min | DynamoDB global tables, Route 53 latency routing + health checks |
| ChatPulse | **Warm standby** | ≤ 15 min | ≤ 1 min | DynamoDB global tables, scaled-down stack in Singapore, Route 53 failover |
| ShopStack | **Warm standby** | ≤ 30 min | ≤ 5 min | RDS cross-region read replica (promote), S3 CRR, OpenSearch snapshots, Route 53 failover |
| PicShare | **Pilot light** | ≤ 2 h | ≤ 15 min | S3 CRR, RDS cross-region replica, DynamoDB PITR + global tables for `posts`, Terraform to start compute |

Deployment strategies: **blue/green** (CodeDeploy) for ECS APIs, **canary** (5 % for 10 min, then 100 %) for Lambda via aliases, **rolling** for queue workers.

---

## 10. Architecture decision records (index)

| ADR | Decision |
|---|---|
| ADR-001 | AWS as the cloud; `ap-south-1` primary, `ap-southeast-1` DR |
| ADR-002 | Scale out (horizontal) rather than up for all stateless tiers |
| ADR-003 | Stateless app tier: Cognito JWTs + shared Redis for any session data |
| ADR-004 | LinkLite stores mappings in DynamoDB (key-value access pattern) |
| ADR-005 | LinkLite short codes: counter ranges + permutation + Base62 (7 chars) |
| ADR-006 | LinkLite uses HTTP 302 by default (analytics) with optional 301 |
| ADR-007 | Serverless (API Gateway + Lambda) for LinkLite & ChatPulse; ECS Fargate for PicShare & ShopStack |
| ADR-008 | Media lives in S3 (never in a database); clients upload via pre-signed URLs |
| ADR-009 | PicShare hybrid feed fan-out, celebrity threshold 100,000 followers |
| ADR-010 | Polyglot persistence: RDS PostgreSQL for relational/transactional, DynamoDB for high-scale key-value |
| ADR-011 | Cache-aside on ElastiCache for Redis with TTL + jitter |
| ADR-012 | ChatPulse uses API Gateway WebSocket APIs (ECS gateway fleet as scale-out path) |
| ADR-013 | ShopStack order workflow is asynchronous via SNS → SQS with idempotent consumers and DLQs |
| ADR-014 | Inventory reservation by conditional atomic update (no overselling) |
| ADR-015 | Transactional outbox for reliable event publishing |
| ADR-016 | Product search on Amazon OpenSearch Service (not SQL `LIKE`) |
| ADR-017 | Three-tier VPC with security-group chaining; databases never public |
| ADR-018 | Least-privilege IAM roles everywhere; GitHub OIDC for CI; no long-lived keys |
| ADR-019 | Observability: CloudWatch + X-Ray + OpenTelemetry with SLO-based alerting |
| ADR-020 | DR strategy chosen per product from its RTO/RPO (see §9) |
| ADR-021 | Blue/green for ECS APIs, canary for Lambda, rolling for workers |

---

## 11. Diagram style guide (design tokens)

Every diagram in the package uses **Mermaid** (renders natively on GitHub) with the same colour legend, so a colour always means the same kind of component.

| Class | Colour | Used for |
|---|---|---|
| `client` | 🟨 amber `#FCD34D` | Users, browsers, mobile apps |
| `edge` | 🟪 violet `#C4B5FD` | Route 53, CloudFront, WAF, Shield, API Gateway |
| `network` | 🟦 blue `#93C5FD` | ALB, NLB, GWLB, NAT gateway, VPC endpoints |
| `compute` | 🟧 orange `#FDBA74` | EC2, ECS/EKS/Fargate services, Lambda |
| `data` | 🟩 green `#86EFAC` | RDS, DynamoDB, OpenSearch |
| `cache` | 🟥 red `#FCA5A5` | ElastiCache (Redis / Memcached) |
| `storage` | 🩵 teal `#5EEAD4` | S3, EBS, EFS |
| `messaging` | 🩷 pink `#F9A8D4` | SQS, SNS, EventBridge |
| `security` | ⬜ slate `#CBD5E1` | IAM, KMS, Secrets Manager, Cognito, ACM |
| `observe` | 🔵 cyan `#67E8F9` | CloudWatch, X-Ray, OpenTelemetry |
| `external` | ⬛ grey dashed `#E5E7EB` | Third parties (payment provider, email, push) |
| `good` / `bad` | lime `#BEF264` / rose `#FDA4AF` | "Do this" vs "avoid this" comparisons |

Paste this block at the end of **every** `flowchart`:

```text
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

Zone (subgraph) colours, applied with `style <SubgraphId> ...`:

```text
style Public fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
style Isolated fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
style AWS fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
```

Sequence diagrams use `autonumber`, coloured `box rgb(...)` groups (client `rgb(254,243,199)`, edge `rgb(237,233,254)`, compute `rgb(255,237,213)`, data `rgb(220,252,231)`, messaging `rgb(252,231,243)`, external `rgb(243,244,246)`) and `rect rgb(...)` to highlight phases.

**Mermaid rules** (keep diagrams valid on GitHub): always quote labels (`A["EC2 (app)"]`, edge labels `-->|"text"|`); use `<br/>` for line breaks; node IDs are CamelCase words that never start with lowercase `o` or `x` and are never reserved words (`end`, `class`, `style`, `graph`, `subgraph`, `default`); no `%%{init}%%` directives; no `;` or `#` inside sequence-diagram message text; allowed diagram types: `flowchart`, `sequenceDiagram`, `erDiagram`, `stateDiagram-v2`, `classDiagram`, `gantt`, `pie`, `mindmap`, `timeline`.

### Brand tokens (PDF and slide deck)

| Token | Hex | Role |
|---|---|---|
| `ink` | `#1E1B4B` | Dark backgrounds, headings |
| `violet` | `#7C3AED` | Primary accent |
| `teal` | `#0D9488` | Secondary accent |
| `amber` | `#F59E0B` | Highlights, call-outs |
| `coral` | `#F43F5E` | Warnings, "avoid" |
| `paper` | `#FFFFFF` | Content backgrounds |
| `mist` | `#F5F3FF` | Card tint |

---

## 12. Detail decisions added during design

These refine — never contradict — the sections above, and are used consistently across the package.

| Area | Decision |
|---|---|
| ShopStack events | Each publishing service keeps its own `outbox` table; consumers de-duplicate with a `processed_events` table (`event_id` PK). Out-of-stock reuses `inventory.released` with reason `OUT_OF_STOCK`. |
| ShopStack payments | Payment idempotency keys are `<order idempotency key>-a<attempt number>`; `payments` also records `attempt_no` and `failure_code`; `orders.request_hash` detects a reused `Idempotency-Key` with a different body (`409`). |
| PicShare uploads | `uploads` also stores `media` and `post_id`, so the resizer and post creation can finish in either order — whichever finishes second marks the post `READY`. |
| ChatPulse | REST API runs on an API Gateway **HTTP API**; clients send a keep-alive `{"action":"ping"}` every 5 minutes to the `$default` route; presence key `online:{user_id}` in Redis with a 6-minute TTL; a `pending_deliveries` row is written per recipient and deleted on `ack`. |
| Networking | DR VPC in `ap-southeast-1` uses `10.1.0.0/16`; origin hostnames `origin.lnk.example`, `origin-api.shopstack.example`; private hosted zone `svc.internal`. |
| Deployments | Lambda canary uses a custom CodeDeploy configuration `Canary5Percent10Minutes`. |

## 13. Glossary of names used across documents

`short_code` · `long_url` · `feed_items` · `fan-out on write` (push) · `fan-out on read` (pull) · `celebrity threshold` · `connection_id` · `client_msg_id` · `pending_deliveries` · `Idempotency-Key` · `outbox` · `reservation` · `DLQ` · `RTO` / `RPO` · `SLI` / `SLO` / `SLA`. Plain-English definitions live in [`01-vision-and-scope.md`](01-vision-and-scope.md#glossary) and in the study guide's chapter 30.
