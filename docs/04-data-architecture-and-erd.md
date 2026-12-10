# Data Architecture and Entity-Relationship Diagrams

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

This document explains **where every piece of data lives, why it lives there, how the pieces relate, and how long we keep them**. It covers all four reference systems — LinkLite, PicShare, ChatPulse and ShopStack — and contains the entity-relationship diagrams (ERDs) that the [schema dictionary](05-database-schema-dictionary.md) describes column by column.

---

## Table of contents

1. [Purpose and scope](#1-purpose-and-scope)
2. [Data architecture principles](#2-data-architecture-principles)
3. [Data-store map](#3-data-store-map)
4. [LinkLite data model](#4-linklite-data-model)
5. [PicShare data model](#5-picshare-data-model)
6. [ChatPulse data model](#6-chatpulse-data-model)
7. [ShopStack data model](#7-shopstack-data-model)
8. [Partition-key design and hot-partition avoidance](#8-partition-key-design-and-hot-partition-avoidance)
9. [Data lifecycle, retention and TTL](#9-data-lifecycle-retention-and-ttl)
10. [Backup, point-in-time recovery and replication](#10-backup-point-in-time-recovery-and-replication)
11. [Encryption and data protection](#11-encryption-and-data-protection)
12. [Related documents](#related-documents)

---

## 1. Purpose and scope

| In scope | Out of scope |
|---|---|
| Logical and physical data models for all four products | Analytics warehouse and BI dashboards |
| Choice of data store per data set, with reasons | Machine-learning feature engineering details |
| DynamoDB key design and access patterns | Vendor-specific payment-provider data |
| Retention, TTL, backup, PITR, replication and encryption | Legal retention schedules per country |

**Plain English:** a data architecture is the "filing system" of an application. Some files must never be lost (orders, payments), some are huge (photos), some are read millions of times a minute (short links) and some only matter for a few seconds (a "typing…" indicator). One cabinet cannot serve all of these well, so we choose the right cabinet for each kind of file.

---

## 2. Data architecture principles

| # | Principle | What it means in practice | Where it is applied |
|---|---|---|---|
| P1 | **Polyglot persistence** | Pick the store that matches the *access pattern*, not the one the team knows best | RDS for relational/transactional data, DynamoDB for key-value at scale, OpenSearch for text search, S3 for files, Redis for speed |
| P2 | **Database per service** | A service owns its data; other services ask through an API or listen to events — never by reading another service's tables | ShopStack schemas `catalog`, `inventory`, `orders`, `payments`, each with its own database user |
| P3 | **Media in S3, references in the database** | Photos, videos and documents are stored as S3 objects; tables store only the object key | PicShare `posts.media`, ChatPulse `messages.media_key`, ShopStack `product_images.s3_key` |
| P4 | **Cache in layers** | CloudFront at the edge, ElastiCache for Redis in the region, small in-process caches in the code | LinkLite redirects, PicShare feeds, ShopStack product pages |
| P5 | **Every item has a lifetime** | Temporary data carries a TTL so it deletes itself; cold files move to cheaper storage classes | `expires_at`, `ttl` attributes; S3 lifecycle rules (§9) |
| P6 | **Recoverable by default** | PITR on every DynamoDB table, automated backups on every RDS instance, versioning on every bucket | §10 |
| P7 | **Encrypted by default** | KMS customer-managed keys at rest, TLS 1.2+ in transit, no secrets in code | §11 |
| P8 | **Money is integers, time is UTC** | `amount_cents` + ISO-4217 currency; all timestamps UTC | ShopStack `orders`, `payments`, `skus` |
| P9 | **Design keys from queries** | For DynamoDB we list the access patterns *first* and derive partition and sort keys from them | §4–§7 access-pattern tables |

### 2.1 Polyglot persistence — the decision rule

| If the data… | …use | Because |
|---|---|---|
| has relationships, constraints and multi-row transactions | **RDS PostgreSQL** (Multi-AZ) | Foreign keys, ACID transactions, rich SQL |
| is read/written by a single key at very high volume | **DynamoDB** | Single-digit-millisecond latency at any scale, no servers to manage |
| needs full-text search, typo tolerance, facets | **OpenSearch Service** | Inverted indexes and relevance scoring |
| is a file (image, video, document, backup) | **S3** | Eleven nines of designed durability, cheap, CDN-friendly |
| is read again and again and can be slightly stale | **ElastiCache for Redis** | In-memory, sub-millisecond |
| is ephemeral (presence, typing, rate-limit counters) | **ElastiCache for Redis** with short TTL | No need to persist |

### 2.2 Database per service (ShopStack)

Each ShopStack microservice gets its **own PostgreSQL schema and database user**, with grants only on that schema. When the order service needs a product price it calls `catalog-service` (or uses the price snapshot carried in the cart); it never runs `SELECT` on `catalog.skus`. Cross-schema references such as `order_items.sku → catalog.skus.sku` are **logical references**, not enforced foreign keys. This keeps services independently deployable and lets us later move a schema to its own RDS instance with no code change in other services.

### 2.3 Caching layers

| Layer | Technology | What is cached | TTL |
|---|---|---|---|
| Edge | CloudFront | Static web apps, images, permanent (301) LinkLite redirects | 1 day – 1 year (versioned file names) |
| Regional | ElastiCache for Redis | LinkLite `short_code → long_url`, PicShare feed pages, ShopStack product pages, presence | 5 s – 24 h (+ jitter) |
| In-process | Lambda / container memory | Configuration, feature flags, very hot keys | 30 – 60 s |

---

## 3. Data-store map

Which product uses which store. Colours follow the legend in the canonical reference: green = databases, red = cache, teal = object storage, pink = messaging.

```mermaid
flowchart LR
    subgraph Products["Four reference products"]
        LL["LinkLite<br/>URL shortener"]
        PS["PicShare<br/>photo sharing"]
        CP["ChatPulse<br/>real-time chat"]
        SS["ShopStack<br/>e-commerce"]
    end

    subgraph Stores["AWS data stores"]
        DDB[("DynamoDB<br/>key-value at scale")]
        RDS[("RDS PostgreSQL<br/>Multi-AZ")]
        OS[("OpenSearch<br/>search index")]
        Redis[("ElastiCache Redis<br/>cache and presence")]
        S3[("S3<br/>objects and media")]
        Queues["SQS / SNS / EventBridge<br/>events in flight"]
    end

    LL -->|"links, id_ranges, stats"| DDB
    LL -->|"hot mappings"| Redis
    LL -->|"click events"| Queues
    LL -->|"static web app"| S3

    PS -->|"users, follows"| RDS
    PS -->|"posts, feed_items, likes, comments, uploads"| DDB
    PS -->|"feed pages"| Redis
    PS -->|"originals and resized images"| S3
    PS -->|"post events"| Queues

    CP -->|"connections, messages, conversations"| DDB
    CP -->|"presence, typing"| Redis
    CP -->|"chat media"| S3
    CP -->|"offline push jobs"| Queues

    SS -->|"catalog, inventory, orders, payments"| RDS
    SS -->|"carts"| DDB
    SS -->|"products index"| OS
    SS -->|"product pages, rate limits"| Redis
    SS -->|"product images"| S3
    SS -->|"order events"| Queues

    class LL,PS,CP,SS client
    class DDB,RDS,OS data
    class Redis cache
    class S3 storage
    class Queues messaging
    style Products fill:#FFFBEB,stroke:#B45309,stroke-width:2px,stroke-dasharray:6 4
    style Stores fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px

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

| Product | RDS tables | DynamoDB tables | Other stores |
|---|---|---|---|
| LinkLite | — | `links`, `id_ranges`, `link_daily_stats` | Redis, S3 (web app), SQS |
| PicShare | `users`, `follows` | `uploads`, `posts`, `feed_items`, `likes`, `comments` | S3 (2 buckets), Redis, SNS/SQS |
| ChatPulse | — | `connections`, `conversations`, `conversation_members`, `messages`, `pending_deliveries` | Redis, S3, SQS |
| ShopStack | 13 tables across `catalog`, `inventory`, `orders`, `payments` | `carts` | OpenSearch `products`, Redis, S3, SNS/SQS, EventBridge |

---

## 4. LinkLite data model

LinkLite is a pure key-value problem: "given `aZ3kQ9x`, where do I send the visitor?" That is exactly what DynamoDB is best at (ADR-004).

```mermaid
erDiagram
    cognito_user ||--o{ links : "owns"
    id_ranges ||--o{ links : "allocates ids for"
    links ||--o{ link_daily_stats : "aggregated into"

    cognito_user {
        string sub PK "Cognito user id, used as owner_id"
        string email "held in Cognito, not in LinkLite tables"
    }
    links {
        string short_code PK "partition key, 7-char Base62 or custom alias"
        string long_url "destination URL, max 2048 chars"
        string owner_id FK "Cognito sub of the creator"
        timestamp created_at "UTC ISO-8601"
        bigint expires_at "epoch seconds, DynamoDB TTL attribute"
        int redirect_type "302 default or 301"
        bool is_active "false once disabled"
    }
    id_ranges {
        string counter_name PK "partition key, e.g. links"
        bigint next_value "first id of the next unreserved block"
    }
    link_daily_stats {
        string short_code PK "partition key"
        string date PK "sort key, YYYY-MM-DD"
        bigint clicks "total clicks that day"
        map countries "country code to clicks"
        map referrers "referrer host to clicks"
    }
```

### 4.1 LinkLite access patterns

| # | Access pattern | Table / index | Key condition / operation |
|---|---|---|---|
| LL-1 | Resolve a short code on redirect | `links` | `GetItem` `short_code = :code` (after a Redis miss) |
| LL-2 | Create a link with generated code | `links` | `PutItem` with `attribute_not_exists(short_code)` |
| LL-3 | Create a link with custom alias | `links` | Same conditional `PutItem`; failure → `409 ALIAS_TAKEN` |
| LL-4 | List my links, newest first | GSI `owner_id-created_at-index` | `Query` `owner_id = :me`, `ScanIndexForward = false`, `Limit 20` |
| LL-5 | Disable a link | `links` | `UpdateItem SET is_active = false` with `owner_id = :me` condition |
| LL-6 | Reserve a block of 1,000 IDs | `id_ranges` | `UpdateItem ADD next_value :1000`, `ReturnValues = UPDATED_NEW` |
| LL-7 | Add a batch of clicks | `link_daily_stats` | `UpdateItem ADD clicks :n` on `short_code = :code AND date = :day` |
| LL-8 | Stats for a date range | `link_daily_stats` | `Query` `short_code = :code AND date BETWEEN :from AND :to` |

**Why it works:** every hot path (LL-1) is a single-key lookup, so cost and latency stay flat whether there are 1 thousand or 100 million links. Expired links disappear automatically through the `expires_at` TTL, and the redirect function also checks `expires_at` because TTL deletion can lag by up to a couple of days.

---

## 5. PicShare data model

PicShare splits its data across two stores (ADR-010): the **social graph** (who follows whom, profile counters) is relational and lives in RDS PostgreSQL; the **high-volume content** (posts, feed entries, likes, comments) lives in DynamoDB.

### 5.1 Relational part — users and follows (RDS PostgreSQL)

```mermaid
erDiagram
    users ||--o{ follows : "follows as follower_id"
    users ||--o{ follows : "is followed as followee_id"

    users {
        uuid user_id PK "primary key"
        string username UK "unique, case-insensitive, 3 to 30 chars"
        string display_name "shown on profile"
        string bio "max 300 chars"
        string avatar_key "S3 key of avatar image"
        bigint follower_count "denormalised counter"
        bigint following_count "denormalised counter"
        bool is_celebrity "true above 100000 followers"
        timestamp created_at "UTC"
    }
    follows {
        uuid follower_id PK "part of composite key, references users"
        uuid followee_id PK "part of composite key, references users"
        timestamp created_at "UTC"
    }
```

The `follows` table answers two questions: *"whom do I follow?"* (primary key starts with `follower_id`) and *"who follows this author?"* (secondary index on `followee_id`) — the second one drives feed fan-out. Writes go to the primary; fan-out workers read follower lists from the **read replicas**.

### 5.2 Content part — uploads, posts, feeds, likes, comments (DynamoDB)

```mermaid
erDiagram
    users_ref ||--o{ uploads : "requests"
    users_ref ||--o{ posts : "authors"
    uploads ||--o| posts : "becomes"
    posts ||--o{ feed_items : "fanned out to"
    users_ref ||--o{ feed_items : "owns feed"
    posts ||--o{ likes : "receives"
    posts ||--o{ comments : "receives"

    users_ref {
        uuid user_id PK "lives in RDS users, referenced logically"
    }
    uploads {
        string upload_id PK "partition key"
        uuid user_id "uploader"
        string s3_key "key in picshare-prod-media-originals"
        string content_type "image/jpeg, image/png, image/webp"
        string status "PENDING, UPLOADED or EXPIRED"
        map media "derived image keys once resized"
        string post_id "set when a post claims this upload"
        bigint expires_at "TTL, 24 hours after issue"
    }
    posts {
        string post_id PK "partition key, ULID"
        uuid author_id "GSI author_id-created_at-index"
        string caption "max 2200 chars"
        map media "thumb, medium, large S3 keys"
        string status "PROCESSING, READY, FAILED or DELETED"
        bigint like_count "counter"
        bigint comment_count "counter"
        timestamp created_at "GSI sort key"
    }
    feed_items {
        uuid user_id PK "partition key, feed owner"
        string created_at_post_id PK "sort key, created_at plus post_id"
        uuid author_id "who posted"
        bigint ttl "expires after 30 days"
    }
    likes {
        string post_id PK "partition key"
        uuid user_id PK "sort key"
        timestamp created_at "UTC"
    }
    comments {
        string post_id PK "partition key"
        string created_at_comment_id PK "sort key, created_at plus comment_id"
        uuid author_id "commenter"
        string text "max 1000 chars"
    }
```

> In the real table the sort keys are written `created_at#post_id` and `created_at#comment_id`; the diagram spells them out because ERD attribute names cannot contain that character.

### 5.3 PicShare access patterns (DynamoDB)

| # | Access pattern | Table / index | Key condition / operation |
|---|---|---|---|
| PS-1 | Issue an upload ticket | `uploads` | `PutItem` (`status = PENDING`, `expires_at = now + 24 h`) |
| PS-2 | Record a processed upload (resizer, after S3 event) | `uploads` | `UpdateItem SET status = UPLOADED, media = :m`, `ReturnValues = ALL_NEW` (reveals `post_id` if already claimed) |
| PS-3 | Create post from upload | `posts` + `uploads` | `TransactWriteItems`: put post (`PROCESSING`) + `SET post_id` on the upload with `attribute_not_exists(post_id)` (an upload can be used once) |
| PS-4 | Mark post ready (whichever of PS-2 / PS-3 happens second) | `posts` | `UpdateItem SET status = READY, media = :m` if `status = PROCESSING` |
| PS-5 | Get one post | `posts` | `GetItem post_id = :id` (`BatchGetItem` for a feed page) |
| PS-6 | A user's posts, newest first | GSI `author_id-created_at-index` | `Query author_id = :a`, descending |
| PS-7 | A celebrity's recent posts (pull) | GSI `author_id-created_at-index` | `Query author_id = :a AND created_at > :sevenDaysAgo`, `Limit 20` |
| PS-8 | Push a post into a follower's feed | `feed_items` | `BatchWriteItem` (25 items per call) |
| PS-9 | Read a feed page | `feed_items` | `Query user_id = :me AND sk < :cursor`, descending, `Limit 20` |
| PS-10 | Like (idempotent) | `likes` | `PutItem` with `attribute_not_exists(user_id)`; on success `ADD like_count 1` |
| PS-11 | Unlike | `likes` | `DeleteItem` with `attribute_exists`; on success `ADD like_count -1` |
| PS-12 | Has the viewer liked these posts? | `likes` | `BatchGetItem` on (`post_id`, `user_id`) pairs |
| PS-13 | Comments on a post | `comments` | `Query post_id = :p`, descending, `Limit 20` |

---

## 6. ChatPulse data model

Every chat table is keyed so that the two most frequent operations — *"store this message"* and *"show me the latest messages of this conversation"* — are single-partition operations.

```mermaid
erDiagram
    users_ref ||--o{ connections : "holds"
    users_ref ||--o{ conversation_members : "belongs to"
    conversations ||--|{ conversation_members : "has"
    conversations ||--o{ messages : "contains"
    messages ||--o{ pending_deliveries : "awaits delivery as"
    users_ref ||--o{ pending_deliveries : "receives"

    users_ref {
        string user_id PK "Cognito sub, profile held in Cognito"
    }
    connections {
        string connection_id PK "partition key, from API Gateway"
        string user_id "GSI user_id-index"
        timestamp connected_at "UTC"
        bigint ttl "24 hours, cleans stale connections"
    }
    conversations {
        string conversation_id PK "partition key, ULID"
        string type "DIRECT or GROUP"
        string title "group name, empty for DIRECT"
        set member_ids "user ids, max 1024"
        timestamp created_at "UTC"
        timestamp last_message_at "for inbox sorting"
    }
    conversation_members {
        string user_id PK "partition key"
        string conversation_id PK "sort key"
        string last_read_message_id "read marker"
        bool muted "notification preference"
        timestamp joined_at "UTC"
    }
    messages {
        string conversation_id PK "partition key"
        string message_id PK "sort key, ULID, time ordered"
        string sender_id "author"
        string client_msg_id "client generated, for de-duplication"
        string body "text, max 4096 chars"
        string media_key "S3 key, optional"
        timestamp created_at "UTC"
        string status "SENT, DELIVERED or READ"
    }
    pending_deliveries {
        string recipient_id PK "partition key"
        string message_id PK "sort key"
        string conversation_id "where the message lives"
        bigint ttl "30 days"
    }
```

### 6.1 ChatPulse access patterns

| # | Access pattern | Table / index | Key condition / operation |
|---|---|---|---|
| CP-1 | Register a connection on `$connect` | `connections` | `PutItem` |
| CP-2 | Remove a connection on `$disconnect` | `connections` | `DeleteItem connection_id = :c` |
| CP-3 | Find all live connections of a user | GSI `user_id-index` | `Query user_id = :u` (a user can have phone + laptop) |
| CP-4 | Store a message exactly once | `messages` | `TransactWriteItems`: message item + de-duplication marker item (sort key `CMSG#<client_msg_id>`), both `attribute_not_exists` |
| CP-5 | Latest messages of a conversation | `messages` | `Query conversation_id = :c AND message_id < :before`, descending, `Limit 50` |
| CP-6 | My conversations (inbox) | `conversation_members` | `Query user_id = :me`, then `BatchGetItem` on `conversations` |
| CP-7 | Mark conversation read | `conversation_members` | `UpdateItem SET last_read_message_id = :m` |
| CP-8 | Record an undelivered message | `pending_deliveries` | `PutItem` |
| CP-9 | Sync after reconnect | `pending_deliveries` | `Query recipient_id = :me AND message_id > :since` |
| CP-10 | Clear delivered items | `pending_deliveries` | `BatchWriteItem` deletes after `DELIVERED` ack |

---

## 7. ShopStack data model

ShopStack has the richest model. The overview below shows **all** entities and how they relate; the following sub-sections zoom into each service's own schema.

### 7.1 Overview across services

```mermaid
erDiagram
    categories ||--o{ categories : "parent of"
    categories ||--o{ products : "classifies"
    products ||--|{ skus : "sold as"
    products ||--o{ product_images : "shown by"
    skus ||--|| inventory : "stocked as"
    inventory ||--o{ inventory_reservations : "held by"
    customers ||--o{ addresses : "has"
    customers ||--o{ orders : "places"
    customers ||--o{ carts : "fills"
    addresses ||--o{ orders : "ships to"
    orders ||--|{ order_items : "contains"
    skus ||--o{ order_items : "ordered as"
    skus ||--o{ carts : "added as"
    orders ||--o{ order_status_history : "transitions"
    orders ||--o{ payments : "paid by"
    orders ||--o{ inventory_reservations : "reserves"
    orders ||--o{ outbox : "emits events via"
```

### 7.2 Catalog schema (`catalog-service`)

```mermaid
erDiagram
    categories ||--o{ categories : "parent of"
    categories ||--o{ products : "classifies"
    products ||--|{ skus : "sold as"
    products ||--o{ product_images : "shown by"

    categories {
        uuid category_id PK "primary key"
        string name "display name"
        uuid parent_id FK "null for top level"
        string slug UK "URL-friendly name"
    }
    products {
        uuid product_id PK "primary key"
        string title "max 300 chars"
        string description "long text"
        string brand "brand name"
        uuid category_id FK "leaf category"
        string status "DRAFT, ACTIVE or ARCHIVED"
        float rating_avg "0.0 to 5.0"
        timestamp created_at "UTC"
        timestamp updated_at "UTC"
    }
    skus {
        string sku PK "stock keeping unit code"
        uuid product_id FK "parent product"
        jsonb attributes "size, colour and so on"
        bigint price_cents "price in minor units"
        string currency "ISO-4217, e.g. INR"
    }
    product_images {
        uuid image_id PK "primary key"
        uuid product_id FK "product"
        string s3_key "object key in images bucket"
        int sort_order "0 is the hero image"
    }
```

### 7.3 Inventory schema (`inventory-service`)

```mermaid
erDiagram
    skus_ref ||--|| inventory : "stocked as"
    inventory ||--o{ inventory_reservations : "held by"
    orders_ref ||--o{ inventory_reservations : "reserves"

    skus_ref {
        string sku PK "lives in catalog.skus, logical reference"
    }
    orders_ref {
        uuid order_id PK "lives in orders.orders, logical reference"
    }
    inventory {
        string sku PK "one row per sellable unit"
        int available_qty "can be sold now, never below 0"
        int reserved_qty "held for unpaid orders"
        timestamp updated_at "UTC"
    }
    inventory_reservations {
        uuid reservation_id PK "primary key"
        uuid order_id "order holding the stock"
        string sku FK "reserved sku"
        int qty "units held"
        string status "HELD, COMMITTED or RELEASED"
        timestamp expires_at "now plus 15 minutes when HELD"
    }
```

### 7.4 Orders schema (`order-service`)

```mermaid
erDiagram
    customers ||--o{ addresses : "has"
    customers ||--o{ orders : "places"
    addresses ||--o{ orders : "ships to"
    orders ||--|{ order_items : "contains"
    orders ||--o{ order_status_history : "transitions"
    orders ||--o{ outbox : "emits"

    customers {
        uuid customer_id PK "same value as Cognito sub"
        string email UK "unique login email"
        string full_name "display name"
        timestamp created_at "UTC"
    }
    addresses {
        uuid address_id PK "primary key"
        uuid customer_id FK "owner"
        string line1 "street"
        string city "city"
        string state "state or province"
        string postal_code "PIN or ZIP"
        string country "ISO-3166 alpha-2"
    }
    orders {
        uuid order_id PK "primary key"
        uuid customer_id FK "buyer"
        string status "state machine value"
        bigint total_cents "order total"
        string currency "ISO-4217"
        uuid shipping_address_id FK "delivery address"
        string idempotency_key UK "from Idempotency-Key header"
        timestamp created_at "UTC"
        timestamp updated_at "UTC"
    }
    order_items {
        uuid order_id PK "part of composite key"
        string sku PK "part of composite key, logical ref to catalog"
        int qty "units"
        bigint unit_price_cents "price at purchase time"
    }
    order_status_history {
        bigint history_id PK "identity"
        uuid order_id FK "order"
        string from_status "previous state"
        string to_status "new state"
        string reason "why it changed"
        timestamp changed_at "UTC"
    }
    outbox {
        uuid event_id PK "primary key, also the event id"
        string aggregate_type "e.g. order"
        uuid aggregate_id "e.g. order_id"
        string event_type "e.g. order.placed"
        jsonb payload "event body"
        timestamp created_at "UTC"
        timestamp published_at "null until relayed to SNS"
    }
```

The **transactional outbox** (ADR-015) is the reason `outbox` sits in the same schema as `orders`: the order row and its `order.placed` event are written in **one database transaction**, so it is impossible to save an order and "forget" to announce it.

### 7.5 Payments schema (`payment-service`) and cart (DynamoDB)

```mermaid
erDiagram
    orders_ref ||--o{ payments : "paid by"
    customers_ref ||--o{ carts : "fills"
    skus_ref ||--o{ carts : "added as"

    orders_ref {
        uuid order_id PK "lives in orders.orders"
    }
    customers_ref {
        uuid customer_id PK "lives in orders.customers"
    }
    skus_ref {
        string sku PK "lives in catalog.skus"
    }
    payments {
        uuid payment_id PK "primary key"
        uuid order_id "order being paid, logical reference"
        string provider "payment provider name"
        string provider_ref UK "provider transaction id"
        bigint amount_cents "amount charged"
        string currency "ISO-4217"
        string status "INITIATED, SUCCEEDED, FAILED or REFUNDED"
        string idempotency_key UK "sent to the provider"
        timestamp created_at "UTC"
    }
    carts {
        string cart_owner_id PK "partition key, customer id or guest session"
        string sku PK "sort key"
        int qty "units"
        bigint price_cents_snapshot "price when added"
        timestamp added_at "UTC"
        bigint ttl "guest carts expire after 7 days"
    }
```

### 7.6 Carts access patterns (DynamoDB)

| # | Access pattern | Key condition / operation |
|---|---|---|
| SS-1 | View cart | `Query cart_owner_id = :owner` |
| SS-2 | Add item / change quantity | `UpdateItem ADD qty :n` (creates the item if missing) |
| SS-3 | Remove item | `DeleteItem cart_owner_id = :owner AND sku = :sku` |
| SS-4 | Merge guest cart at login | `Query` guest cart → `BatchWriteItem` into customer cart → delete guest items |
| SS-5 | Clear cart after order | `BatchWriteItem` deletes |

### 7.7 Search document (OpenSearch index `products`)

The search index is a **read model** — a denormalised copy of catalog + inventory data shaped for searching. It is rebuilt from `catalog.product_updated` and `inventory.*` events delivered over EventBridge.

| Field | OpenSearch type | Source |
|---|---|---|
| `product_id` | `keyword` | `catalog.products.product_id` |
| `title` | `text` (+ `keyword` sub-field) | `catalog.products.title` |
| `description` | `text` | `catalog.products.description` |
| `brand` | `keyword` | `catalog.products.brand` |
| `category` | `keyword` | category path from `catalog.categories` |
| `price` | `scaled_float` (factor 100) | lowest `catalog.skus.price_cents` |
| `rating` | `half_float` | `catalog.products.rating_avg` |
| `in_stock` | `boolean` | any `inventory.available_qty > 0` |

---

## 8. Partition-key design and hot-partition avoidance

**Plain English:** DynamoDB spreads data over many small "drawers" (partitions) using the partition key. If one key gets most of the traffic, one drawer gets jammed while the others sit idle — a **hot partition**. A single partition handles roughly 3,000 reads and 1,000 writes per second, so key design matters even on a fully managed service.

```mermaid
flowchart TB
    Start["Choose a partition key"] --> Q1{"Is the key value<br/>high-cardinality?"}
    Q1 -->|"No, e.g. status or date"| Bad1["Hot partition risk<br/>pick another key"]
    Q1 -->|"Yes, e.g. short_code, user_id"| Q2{"Can one key get<br/>extreme traffic?"}
    Q2 -->|"No"| Good1["Good key"]
    Q2 -->|"Yes, reads"| Fix1["Put a cache in front<br/>Redis or CloudFront"]
    Q2 -->|"Yes, writes"| Fix2["Batch or buffer writes<br/>or add a shard suffix"]
    Fix1 --> Good2["Hot key absorbed"]
    Fix2 --> Good2

    class Start client
    class Q1,Q2 compute
    class Bad1 bad
    class Good1,Good2 good
    class Fix1 cache
    class Fix2 messaging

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

| Table | Partition key | Hot-key risk | Mitigation |
|---|---|---|---|
| `links` | `short_code` | A viral link read 50,000×/s | Redis cache-aside (24 h TTL + jitter), CloudFront for 301 links, DynamoDB adaptive capacity |
| `link_daily_stats` | `short_code` | Viral link → one counter written per click | Clicks are **buffered in SQS**; `click-aggregator` sums a batch and writes one `ADD clicks :n` per code per batch |
| `id_ranges` | `counter_name` | Single counter item | Blocks of 1,000 IDs → ~1,000 updates/day for 1 M links |
| `posts` | `post_id` | `like_count` on a celebrity post | Likes counted in Redis and flushed every 5 s with one `ADD like_count :n` |
| `likes` | `post_id` | Mega-viral post receiving > 1,000 likes/s | Write-sharding: partition key `post_id` + `.0`–`.9` suffix for posts flagged hot |
| `feed_items` | `user_id` | Evenly spread (one feed per user) | Celebrities are **pulled**, not pushed (ADR-009), avoiding 10 M writes per post |
| `messages` | `conversation_id` | Very large groups | Groups capped at 1,024 members; human typing speed limits per-conversation writes |
| `pending_deliveries` | `recipient_id` | Evenly spread | — |
| `connections` | `connection_id` | Evenly spread | GSI `user_id-index` also high-cardinality |
| `carts` | `cart_owner_id` | Evenly spread | — |

---

## 9. Data lifecycle, retention and TTL

### 9.1 S3 lifecycle

```mermaid
flowchart LR
    Upload["New object<br/>S3 Standard"] --> D30{"30 days old?"}
    D30 -->|"originals"| IA["S3 Standard-IA"]
    D30 -->|"derived images"| IT["S3 Intelligent-Tiering"]
    IA --> D90{"90 days old?"}
    D90 --> GIR["S3 Glacier<br/>Instant Retrieval"]
    GIR --> D365{"1 year old?"}
    D365 -->|"logs and backups"| GDA["S3 Glacier<br/>Deep Archive"]
    GDA --> Expire["Expire after<br/>retention period"]
    Abort["Incomplete multipart uploads"] -->|"abort after 1 day"| Expire

    class Upload,IA,IT,GIR,GDA storage
    class D30,D90,D365 compute
    class Expire bad
    class Abort external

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

| Bucket | Rule |
|---|---|
| `picshare-prod-media-originals` | Standard → Standard-IA at 30 days → Glacier Instant Retrieval at 90 days. Kept so derived sizes can be regenerated. Versioning on, non-current versions expire after 30 days |
| `picshare-prod-media-derived` | Intelligent-Tiering (access is unpredictable; hot photos stay hot automatically) |
| `chatpulse-prod-media` | Standard → Standard-IA at 30 days → Glacier Instant Retrieval at 180 days |
| `shopstack-prod-product-images` | Standard (always hot, served via CloudFront) |
| `*-prod-logs` (ALB, CloudFront, exported CloudWatch Logs) | Standard → Glacier Deep Archive at 180 days → expire after 2 years |
| All buckets | Abort incomplete multipart uploads after 1 day |

### 9.2 TTL and retention summary

| Data | Mechanism | Lifetime |
|---|---|---|
| LinkLite `links.expires_at` | DynamoDB TTL (+ check at read time) | Owner-defined; none by default |
| PicShare `uploads.expires_at` | DynamoDB TTL | 24 h after issue |
| PicShare `feed_items.ttl` | DynamoDB TTL | 30 days (older feed pages are rebuilt from author posts) |
| ChatPulse `connections.ttl` | DynamoDB TTL | 24 h (catches connections whose `$disconnect` never fired) |
| ChatPulse `pending_deliveries.ttl` | DynamoDB TTL | 30 days |
| ShopStack `carts.ttl` | DynamoDB TTL | 7 days for guest carts; none for signed-in customers |
| ShopStack `inventory_reservations.expires_at` | Sweeper job every minute | 15 min while `HELD` |
| Redis — LinkLite mappings | Key TTL | 24 h ± 10 % jitter |
| Redis — PicShare feed pages | Key TTL | 60 s |
| Redis — ChatPulse presence / typing | Key TTL | 60 s / 5 s |
| Redis — ShopStack product pages | Key TTL | 5 min ± 10 % jitter |
| ShopStack `orders`, `payments` | Never deleted by TTL | Retained 8 years (financial records); archived to S3 after 2 years |

---

## 10. Backup, point-in-time recovery and replication

| Store | Backup / PITR | Cross-region (DR) | Restore target |
|---|---|---|---|
| DynamoDB (all tables) | PITR on (35-day window) + daily AWS Backup | Global tables for LinkLite and ChatPulse tables and PicShare `posts`; AWS Backup copy to `ap-southeast-1` for the rest | Restore to any second in 35 days |
| RDS PostgreSQL | Automated backups 14 days + PITR; daily snapshot | Cross-region read replica (ShopStack, PicShare) + snapshot copy | Promote replica (DR) or PITR (data corruption) |
| S3 | Versioning on every bucket | Cross-Region Replication to Singapore for media and images | Restore previous version or fail over to replica bucket |
| OpenSearch | Automated hourly snapshots + daily manual snapshot to S3 | Snapshot bucket replicated | Restore snapshot or **rebuild index from catalog events** |
| ElastiCache | Daily snapshot (optional) | Not replicated — caches rebuild themselves | Warm up from the database (cache-aside) |
| SQS / SNS | Messages are in-flight data; DLQs keep failures for 14 days | Not replicated | Producers retry; outbox replays unpublished events |

**Backups are only real if restores are tested:** every quarter one table per product is restored into `staging` and verified with row counts and checksums.

---

## 11. Encryption and data protection

| Area | Control |
|---|---|
| At rest | KMS customer-managed keys per product (`alias/linklite-prod`, `alias/picshare-prod`, `alias/chatpulse-prod`, `alias/shopstack-prod`) for DynamoDB, RDS, S3 (SSE-KMS with bucket keys), ElastiCache, OpenSearch, SQS and SNS |
| In transit | TLS 1.2+ for clients (ACM certificates), TLS to RDS (`rds.force_ssl = 1`), ElastiCache in-transit encryption, OpenSearch node-to-node encryption |
| Personal data | Emails and addresses only in ShopStack `customers`/`addresses` and Cognito; logs mask emails and tokens |
| Payment data | **No card numbers are ever stored** — the payment provider tokenises cards, keeping ShopStack out of most PCI scope |
| Access | Each service's IAM role can reach only its own tables, keys and buckets (see [11-security-architecture.md](11-security-architecture.md)) |
| Deletion requests | A per-user deletion job removes profile, posts, media and messages; financial records are retained but pseudonymised |

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md) — names, tables and keys this document follows
- [05-database-schema-dictionary.md](05-database-schema-dictionary.md) — every column, index and example row
- [06-api-specification.md](06-api-specification.md) — the APIs that read and write this data
- [07-data-flow-diagrams.md](07-data-flow-diagrams.md) — how data moves between processes and stores
- [08-sequence-diagrams.md](08-sequence-diagrams.md) — step-by-step critical flows
- [16-architecture-decision-records.md](16-architecture-decision-records.md) — ADR-004, ADR-008, ADR-010, ADR-014, ADR-015, ADR-016
