# Database Schema Dictionary

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

This is the **column-by-column dictionary** for every table, index and search mapping in the four reference systems. The *why* behind each store lives in [04-data-architecture-and-erd.md](04-data-architecture-and-erd.md); this document is the *what*: exact names, types, rules and examples that developers code against.

---

## Table of contents

1. [How to read this dictionary](#1-how-to-read-this-dictionary)
2. [Storage overview](#2-storage-overview)
3. [LinkLite (DynamoDB)](#3-linklite-dynamodb)
4. [PicShare — relational (RDS PostgreSQL)](#4-picshare--relational-rds-postgresql)
5. [PicShare — content (DynamoDB)](#5-picshare--content-dynamodb)
6. [ChatPulse (DynamoDB)](#6-chatpulse-dynamodb)
7. [ShopStack — catalog schema](#7-shopstack--catalog-schema)
8. [ShopStack — inventory schema](#8-shopstack--inventory-schema)
9. [ShopStack — orders schema](#9-shopstack--orders-schema)
10. [ShopStack — payments schema](#10-shopstack--payments-schema)
11. [ShopStack — carts (DynamoDB)](#11-shopstack--carts-dynamodb)
12. [ShopStack — OpenSearch `products` index](#12-shopstack--opensearch-products-index)
13. [PostgreSQL DDL](#13-postgresql-ddl)
14. [Related documents](#related-documents)

---

## 1. How to read this dictionary

| Column | Meaning |
|---|---|
| **Type** | PostgreSQL type for RDS tables; DynamoDB type for DynamoDB (`S` string, `N` number, `BOOL`, `M` map, `SS` string set, `L` list) |
| **Req.** | `Yes` = `NOT NULL` / must be present on every item; `No` = optional |
| **Default** | Value applied when the writer omits the field (`—` = none) |
| **Keys / constraints** | `PK` primary key, `PK-HASH` DynamoDB partition key, `PK-RANGE` DynamoDB sort key, `FK` foreign key, `UK` unique, `CHK` check constraint, `GSI` global secondary index key, `TTL` DynamoDB time-to-live attribute |

Naming rules: tables and columns are `lower_snake_case`; DynamoDB physical table names are prefixed per environment (for example `linklite-prod-links`), the logical names below omit the prefix.

---

## 2. Storage overview

```mermaid
flowchart LR
    subgraph RDSBox["RDS PostgreSQL - 15 tables"]
        PSR["PicShare<br/>users, follows"]
        SSC["ShopStack catalog<br/>4 tables"]
        SSI["ShopStack inventory<br/>2 tables"]
        SSO["ShopStack orders<br/>6 tables"]
        SSP["ShopStack payments<br/>1 table"]
    end
    subgraph DDBBox["DynamoDB - 14 tables"]
        LLD["LinkLite<br/>3 tables"]
        PSD["PicShare<br/>5 tables"]
        CPD["ChatPulse<br/>5 tables"]
        SSD["ShopStack<br/>carts"]
    end
    subgraph OSBox["OpenSearch - 1 index"]
        SSS["ShopStack<br/>products index"]
    end

    SSC -->|"catalog events"| SSS
    SSI -->|"stock events"| SSS
    PSR -.->|"author ids"| PSD
    SSO -.->|"customer ids"| SSD

    class PSR,SSC,SSI,SSO,SSP,LLD,PSD,CPD,SSD,SSS data
    style RDSBox fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style DDBBox fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style OSBox fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4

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

```mermaid
pie title Tables per product - 30 in total
    "LinkLite" : 3
    "PicShare" : 7
    "ChatPulse" : 5
    "ShopStack" : 15
```

| Product | Store | Tables / indexes |
|---|---|---|
| LinkLite | DynamoDB | `links`, `id_ranges`, `link_daily_stats` |
| PicShare | RDS PostgreSQL | `users`, `follows` |
| PicShare | DynamoDB | `uploads`, `posts`, `feed_items`, `likes`, `comments` |
| ChatPulse | DynamoDB | `connections`, `conversations`, `conversation_members`, `messages`, `pending_deliveries` |
| ShopStack | RDS PostgreSQL | `catalog.categories`, `catalog.products`, `catalog.skus`, `catalog.product_images`, `inventory.inventory`, `inventory.inventory_reservations`, `orders.customers`, `orders.addresses`, `orders.orders`, `orders.order_items`, `orders.order_status_history`, `orders.outbox`, `payments.payments` |
| ShopStack | DynamoDB | `carts` |
| ShopStack | OpenSearch | index `products` |

---

## 3. LinkLite (DynamoDB)

Billing mode: **on-demand** for `links` and `link_daily_stats` (spiky, viral traffic); **provisioned 5 WCU / 5 RCU** for `id_ranges`. PITR enabled on all three. Global tables (Mumbai + Singapore) for active-active.

### 3.1 `links`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `short_code` | S | Yes | — | **PK-HASH** · 7-char Base62 or alias `[A-Za-z0-9_-]{4,30}` | The code after `https://lnk.example/` |
| `long_url` | S | Yes | — | `http`/`https` only, ≤ 2,048 chars, not on the block list | Destination |
| `owner_id` | S | Yes | — | **GSI** `owner_id-created_at-index` hash key | Cognito `sub` of the creator |
| `created_at` | S | Yes | now (UTC) | **GSI** range key · ISO-8601 | Creation time |
| `expires_at` | N | No | — | **TTL** · epoch seconds | When the link stops working |
| `redirect_type` | N | Yes | `302` | `301` or `302` | Permanent or temporary redirect (ADR-006) |
| `is_active` | BOOL | Yes | `true` | — | `false` after the owner disables it |
| `custom_alias` | BOOL | No | `false` | — | `true` when the code was chosen by the user |

**GSI `owner_id-created_at-index`** — hash `owner_id`, range `created_at`, projection `INCLUDE (long_url, is_active, expires_at)`.

```json
{
  "short_code": { "S": "aZ3kQ9x" },
  "long_url":   { "S": "https://www.example.com/blog/2026/12/a-very-long-article-title" },
  "owner_id":   { "S": "7d1c6b2e-4f3a-4c11-9a77-2b8f0e5c9d10" },
  "created_at": { "S": "2026-12-10T09:30:00Z" },
  "expires_at": { "N": "1796947200" },
  "redirect_type": { "N": "302" },
  "is_active":  { "BOOL": true },
  "custom_alias": { "BOOL": false }
}
```

### 3.2 `id_ranges`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `counter_name` | S | Yes | — | **PK-HASH** | Counter identifier, e.g. `links` |
| `next_value` | N | Yes | `0` | Only ever incremented with `ADD` | First ID of the next unreserved block of 1,000 |
| `updated_at` | S | No | now | ISO-8601 | Last reservation time |

```json
{ "counter_name": { "S": "links" }, "next_value": { "N": "418253000" }, "updated_at": { "S": "2026-12-10T09:29:58Z" } }
```

### 3.3 `link_daily_stats`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `short_code` | S | Yes | — | **PK-HASH** | The link |
| `date` | S | Yes | — | **PK-RANGE** · `YYYY-MM-DD` (UTC) | Day bucket |
| `clicks` | N | Yes | `0` | Incremented with `ADD` | Total clicks that day |
| `countries` | M | No | `{}` | Keys are ISO-3166 alpha-2 | Clicks per country |
| `referrers` | M | No | `{}` | Keys are referrer host names (top 50) | Clicks per referrer |

```json
{
  "short_code": { "S": "aZ3kQ9x" },
  "date":       { "S": "2026-12-10" },
  "clicks":     { "N": "18342" },
  "countries":  { "M": { "IN": { "N": "12001" }, "US": { "N": "4210" }, "SG": { "N": "2131" } } },
  "referrers":  { "M": { "t.example": { "N": "9120" }, "direct": { "N": "6012" } } }
}
```

---

## 4. PicShare — relational (RDS PostgreSQL)

Engine: PostgreSQL 16 on RDS, Multi-AZ, 2 read replicas, database `picshare`, schema `public`, owner role `picshare_app`.

### 4.1 `users`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `user_id` | `uuid` | Yes | `gen_random_uuid()` | **PK** | Stable user identifier (equals Cognito `sub`) |
| `username` | `text` | Yes | — | **UK** on `lower(username)` · **CHK** `^[a-z0-9._]{3,30}$` | Public handle |
| `display_name` | `text` | Yes | — | ≤ 60 chars | Name on profile |
| `bio` | `text` | No | `NULL` | **CHK** ≤ 300 chars | Profile text |
| `avatar_key` | `text` | No | `NULL` | — | S3 key of the avatar in the derived bucket |
| `follower_count` | `bigint` | Yes | `0` | **CHK** ≥ 0 | Denormalised count of followers |
| `following_count` | `bigint` | Yes | `0` | **CHK** ≥ 0 | Denormalised count of followees |
| `is_celebrity` | `boolean` | Yes | `false` | — | `true` once followers exceed 100,000; reset below 90,000 (hysteresis) |
| `created_at` | `timestamptz` | Yes | `now()` | — | Sign-up time |

Indexes: `users_pkey (user_id)`, `ux_users_username (lower(username))`, partial `ix_users_celebrity (user_id) WHERE is_celebrity`.

| user_id | username | display_name | follower_count | following_count | is_celebrity |
|---|---|---|---|---|---|
| `0b6f…a91` | `meera.clicks` | Meera R | 1,284 | 310 | false |
| `5c2e…07d` | `travel.with.kabir` | Kabir S | 2,450,118 | 92 | true |

### 4.2 `follows`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `follower_id` | `uuid` | Yes | — | **PK** (1st) · **FK** → `users.user_id` `ON DELETE CASCADE` | The person who follows |
| `followee_id` | `uuid` | Yes | — | **PK** (2nd) · **FK** → `users.user_id` `ON DELETE CASCADE` · **CHK** `<> follower_id` | The person being followed |
| `created_at` | `timestamptz` | Yes | `now()` | — | When the follow happened |

Indexes: `follows_pkey (follower_id, followee_id)` answers *whom do I follow*; `ix_follows_followee (followee_id, follower_id)` answers *who follows this author* for fan-out.

---

## 5. PicShare — content (DynamoDB)

Billing mode: on-demand. PITR on. `posts` is a global table (DR).

### 5.1 `uploads`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `upload_id` | S | Yes | ULID | **PK-HASH** | Upload ticket |
| `user_id` | S | Yes | — | — | Who requested it |
| `s3_key` | S | Yes | — | `originals/{user_id}/{upload_id}` | Target key in `picshare-prod-media-originals` |
| `content_type` | S | Yes | — | `image/jpeg`, `image/png`, `image/webp` | Declared MIME type (enforced in the pre-signed policy) |
| `size_bytes` | N | Yes | — | ≤ 20,971,520 (20 MB) | Declared size |
| `status` | S | Yes | `PENDING` | `PENDING`, `UPLOADED`, `EXPIRED` | Upload progress (`UPLOADED` = file received **and** resized) |
| `media` | M | No | — | keys `thumb`, `medium`, `large` | Derived image keys, written by `image-resizer` |
| `post_id` | S | No | — | Written once with `attribute_not_exists(post_id)` | The post that claimed this upload (an upload can be used only once) |
| `expires_at` | N | Yes | now + 24 h | **TTL** | Ticket clean-up (removed from the item once a post claims it) |

```json
{ "upload_id": { "S": "01JEX8K2W3Q4R5T6Y7U8I9O0P1" }, "user_id": { "S": "0b6f2d1e-8c55-4f0e-a3c1-6e2f9b7d0a91" },
  "s3_key": { "S": "originals/0b6f2d1e-8c55-4f0e-a3c1-6e2f9b7d0a91/01JEX8K2W3Q4R5T6Y7U8I9O0P1" },
  "content_type": { "S": "image/jpeg" }, "size_bytes": { "N": "2310044" },
  "status": { "S": "UPLOADED" },
  "media": { "M": { "thumb": { "S": "derived/01JEX8K2/thumb.webp" }, "medium": { "S": "derived/01JEX8K2/medium.webp" }, "large": { "S": "derived/01JEX8K2/large.webp" } } },
  "post_id": { "S": "01JEX8M0A1B2C3D4E5F6G7H8J9" } }
```

### 5.2 `posts`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `post_id` | S | Yes | ULID | **PK-HASH** | Post identifier (time-sortable) |
| `author_id` | S | Yes | — | **GSI** `author_id-created_at-index` hash | Author |
| `caption` | S | No | `""` | ≤ 2,200 chars | Caption text |
| `media` | M | When READY | — | keys `thumb`, `medium`, `large` | S3 keys in `picshare-prod-media-derived` |
| `upload_id` | S | Yes | — | — | Source upload |
| `status` | S | Yes | `PROCESSING` | `PROCESSING`, `READY`, `FAILED`, `DELETED` | Lifecycle |
| `like_count` | N | Yes | `0` | ≥ 0 | Counter |
| `comment_count` | N | Yes | `0` | ≥ 0 | Counter |
| `created_at` | S | Yes | now | **GSI** range key | Creation time |

**GSI `author_id-created_at-index`** — hash `author_id`, range `created_at`, projection `KEYS_ONLY` + `status`.

```json
{ "post_id": { "S": "01JEX8M0A1B2C3D4E5F6G7H8J9" }, "author_id": { "S": "0b6f2d1e-8c55-4f0e-a3c1-6e2f9b7d0a91" },
  "caption": { "S": "Sunrise over the Western Ghats" },
  "media": { "M": { "thumb": { "S": "derived/01JEX8K2/thumb.webp" }, "medium": { "S": "derived/01JEX8K2/medium.webp" }, "large": { "S": "derived/01JEX8K2/large.webp" } } },
  "upload_id": { "S": "01JEX8K2W3Q4R5T6Y7U8I9O0P1" }, "status": { "S": "READY" },
  "like_count": { "N": "142" }, "comment_count": { "N": "9" }, "created_at": { "S": "2026-12-10T06:12:44Z" } }
```

### 5.3 `feed_items`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `user_id` | S | Yes | — | **PK-HASH** | Owner of the feed |
| `sk` | S | Yes | — | **PK-RANGE** · `created_at#post_id` | Sort key; newest first when queried descending |
| `post_id` | S | Yes | — | — | Post reference (also inside `sk`) |
| `author_id` | S | Yes | — | — | Author (used to hide posts after unfollow) |
| `ttl` | N | Yes | now + 30 days | **TTL** | Automatic clean-up |

```json
{ "user_id": { "S": "9a1d…f02" }, "sk": { "S": "2026-12-10T06:12:44Z#01JEX8M0A1B2C3D4E5F6G7H8J9" },
  "post_id": { "S": "01JEX8M0A1B2C3D4E5F6G7H8J9" }, "author_id": { "S": "0b6f…a91" }, "ttl": { "N": "1767939164" } }
```

### 5.4 `likes`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `post_id` | S | Yes | — | **PK-HASH** (with `.0`–`.9` suffix only for posts flagged hot) | Liked post |
| `user_id` | S | Yes | — | **PK-RANGE** | Who liked it |
| `created_at` | S | Yes | now | — | When |

```json
{ "post_id": { "S": "01JEX8M0A1B2C3D4E5F6G7H8J9" }, "user_id": { "S": "9a1d…f02" }, "created_at": { "S": "2026-12-10T06:20:01Z" } }
```

### 5.5 `comments`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `post_id` | S | Yes | — | **PK-HASH** | Post |
| `sk` | S | Yes | — | **PK-RANGE** · `created_at#comment_id` | Time-ordered sort key |
| `comment_id` | S | Yes | ULID | — | Comment identifier |
| `author_id` | S | Yes | — | — | Commenter |
| `text` | S | Yes | — | 1–1,000 chars, moderated | Comment body |

```json
{ "post_id": { "S": "01JEX8M0A1B2C3D4E5F6G7H8J9" }, "sk": { "S": "2026-12-10T06:25:10Z#01JEX8R7Z9" },
  "comment_id": { "S": "01JEX8R7Z9" }, "author_id": { "S": "9a1d…f02" }, "text": { "S": "Stunning colours!" } }
```

---

## 6. ChatPulse (DynamoDB)

Billing mode: on-demand. PITR on. All tables are global tables (warm standby in Singapore).

### 6.1 `connections`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `connection_id` | S | Yes | — | **PK-HASH** | API Gateway WebSocket connection id |
| `user_id` | S | Yes | — | **GSI** `user_id-index` hash | Owner of the connection |
| `device` | S | No | — | `ios`, `android`, `web` | Client type |
| `connected_at` | S | Yes | now | — | Connect time |
| `ttl` | N | Yes | now + 24 h | **TTL** | Removes stale connections |

```json
{ "connection_id": { "S": "L0SM9cOFvHcCIhw=" }, "user_id": { "S": "u_4f9c…" }, "device": { "S": "android" },
  "connected_at": { "S": "2026-12-10T09:01:12Z" }, "ttl": { "N": "1765443672" } }
```

### 6.2 `conversations`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `conversation_id` | S | Yes | ULID | **PK-HASH** | Conversation identifier |
| `type` | S | Yes | — | `DIRECT` or `GROUP` | Kind of chat |
| `title` | S | No | `""` | ≤ 100 chars, groups only | Group name |
| `member_ids` | SS | Yes | — | 2 for `DIRECT`; 2–1,024 for `GROUP` | Members |
| `created_by` | S | Yes | — | — | Creator |
| `created_at` | S | Yes | now | — | Creation time |
| `last_message_at` | S | No | — | — | For inbox ordering |

```json
{ "conversation_id": { "S": "01JEXA0C1D2E3F4G5H6J7K8L9M" }, "type": { "S": "GROUP" }, "title": { "S": "Weekend trek" },
  "member_ids": { "SS": ["u_4f9c…", "u_88ab…", "u_d01e…"] }, "created_by": { "S": "u_4f9c…" },
  "created_at": { "S": "2026-12-01T10:00:00Z" }, "last_message_at": { "S": "2026-12-10T09:05:31Z" } }
```

### 6.3 `conversation_members`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `user_id` | S | Yes | — | **PK-HASH** | Member |
| `conversation_id` | S | Yes | — | **PK-RANGE** | Conversation |
| `last_read_message_id` | S | No | — | ULID | Read marker (drives unread badges) |
| `muted` | BOOL | Yes | `false` | — | Suppress push notifications |
| `role` | S | Yes | `MEMBER` | `ADMIN` or `MEMBER` | Group permissions |
| `joined_at` | S | Yes | now | — | Join time |

```json
{ "user_id": { "S": "u_88ab…" }, "conversation_id": { "S": "01JEXA0C1D2E3F4G5H6J7K8L9M" },
  "last_read_message_id": { "S": "01JEXB9Q8W7E6R5T4Y3U2I1O0P" }, "muted": { "BOOL": false },
  "role": { "S": "MEMBER" }, "joined_at": { "S": "2026-12-01T10:00:00Z" } }
```

### 6.4 `messages`

The table holds **two item types** in the same partition: message items and de-duplication markers.

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `conversation_id` | S | Yes | — | **PK-HASH** | Conversation |
| `message_id` | S | Yes | ULID (server) | **PK-RANGE** · for markers: `CMSG#{client_msg_id}` | Time-ordered id; marker items sort after all ULIDs |
| `sender_id` | S | Yes | — | — | Author |
| `client_msg_id` | S | Yes | — | UUID generated by the client | Idempotency key for retries |
| `body` | S | One of body/media | — | ≤ 4,096 chars | Text |
| `media_key` | S | One of body/media | — | S3 key in `chatpulse-prod-media` | Attachment |
| `created_at` | S | Yes | now | — | Server receive time |
| `status` | S | Yes | `SENT` | `SENT`, `DELIVERED`, `READ` | Aggregate status (for 1:1 chats) |
| `item_type` | S | Yes | `MSG` | `MSG` or `DEDUPE` | Distinguishes the two item types |

```json
{ "conversation_id": { "S": "01JEXA0C1D2E3F4G5H6J7K8L9M" }, "message_id": { "S": "01JEXBA1S2D3F4G5H6J7K8L9Z0" },
  "sender_id": { "S": "u_4f9c…" }, "client_msg_id": { "S": "c6f1d0a4-3b8e-4e6a-9d2f-71a0b5c4e9f2" },
  "body": { "S": "Leaving at 6 sharp tomorrow" }, "created_at": { "S": "2026-12-10T09:05:31Z" },
  "status": { "S": "DELIVERED" }, "item_type": { "S": "MSG" } }
```

### 6.5 `pending_deliveries`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `recipient_id` | S | Yes | — | **PK-HASH** | Offline user |
| `message_id` | S | Yes | — | **PK-RANGE** | Undelivered message |
| `conversation_id` | S | Yes | — | — | Where to fetch the full message |
| `ttl` | N | Yes | now + 30 days | **TTL** | Clean-up |

```json
{ "recipient_id": { "S": "u_d01e…" }, "message_id": { "S": "01JEXBA1S2D3F4G5H6J7K8L9Z0" },
  "conversation_id": { "S": "01JEXA0C1D2E3F4G5H6J7K8L9M" }, "ttl": { "N": "1767949531" } }
```

---

## 7. ShopStack — catalog schema

Database `shopstack`, schema `catalog`, owner role `catalog_svc`. Read-heavy: product pages served through Redis; `catalog-service` reads from a read replica.

### 7.1 `catalog.categories`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `category_id` | `uuid` | Yes | `gen_random_uuid()` | **PK** | Category id |
| `name` | `text` | Yes | — | ≤ 100 chars | Display name |
| `parent_id` | `uuid` | No | `NULL` | **FK** → `categories.category_id` | Parent (null = top level) |
| `slug` | `text` | Yes | — | **UK** · `^[a-z0-9-]+$` | URL segment, e.g. `running-shoes` |
| `created_at` | `timestamptz` | Yes | `now()` | — | Created |

### 7.2 `catalog.products`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `product_id` | `uuid` | Yes | `gen_random_uuid()` | **PK** | Product id |
| `title` | `text` | Yes | — | **CHK** 1–300 chars | Product title |
| `description` | `text` | No | `NULL` | — | Long description (Markdown) |
| `brand` | `text` | No | `NULL` | — | Brand |
| `category_id` | `uuid` | Yes | — | **FK** → `categories` | Leaf category |
| `status` | `text` | Yes | `'DRAFT'` | **CHK** in `DRAFT`, `ACTIVE`, `ARCHIVED` | Visibility |
| `rating_avg` | `numeric(2,1)` | Yes | `0` | **CHK** 0–5 | Average review rating |
| `created_at` | `timestamptz` | Yes | `now()` | — | Created |
| `updated_at` | `timestamptz` | Yes | `now()` | trigger-maintained | Last change (drives re-indexing) |

Indexes: `ix_products_category_active (category_id) WHERE status = 'ACTIVE'`, `ix_products_updated (updated_at)`.

### 7.3 `catalog.skus`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `sku` | `text` | Yes | — | **PK** · `^[A-Z0-9-]{4,40}$` | Stock-keeping unit, e.g. `SHOE-RUN-RED-42` |
| `product_id` | `uuid` | Yes | — | **FK** → `products` | Parent product |
| `attributes` | `jsonb` | Yes | `'{}'` | — | Variant attributes, e.g. `{"size":"42","colour":"red"}` |
| `price_cents` | `bigint` | Yes | — | **CHK** ≥ 0 | Price in minor units |
| `currency` | `char(3)` | Yes | `'INR'` | ISO-4217 | Currency |

### 7.4 `catalog.product_images`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `image_id` | `uuid` | Yes | `gen_random_uuid()` | **PK** | Image id |
| `product_id` | `uuid` | Yes | — | **FK** → `products` `ON DELETE CASCADE` | Product |
| `s3_key` | `text` | Yes | — | — | Key in `shopstack-prod-product-images` |
| `sort_order` | `smallint` | Yes | `0` | **UK** with `product_id` | Display order (0 = hero) |
| `alt_text` | `text` | No | `NULL` | — | Accessibility text |

| product_id | title | brand | status | sku | price_cents | currency |
|---|---|---|---|---|---|---|
| `3f0a…c21` | Trail Runner 2 | Northpeak | ACTIVE | `SHOE-RUN-RED-42` | 499900 | INR |
| `3f0a…c21` | Trail Runner 2 | Northpeak | ACTIVE | `SHOE-RUN-RED-43` | 499900 | INR |

---

## 8. ShopStack — inventory schema

Schema `inventory`, owner role `inventory_svc`. All writes go to the primary; the reservation update is a single atomic statement (ADR-014).

### 8.1 `inventory.inventory`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `sku` | `text` | Yes | — | **PK** (logical ref → `catalog.skus.sku`) | Sellable unit |
| `available_qty` | `integer` | Yes | `0` | **CHK** ≥ 0 | Units that can be sold now |
| `reserved_qty` | `integer` | Yes | `0` | **CHK** ≥ 0 | Units held for unpaid orders |
| `updated_at` | `timestamptz` | Yes | `now()` | — | Last change |

### 8.2 `inventory.inventory_reservations`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `reservation_id` | `uuid` | Yes | `gen_random_uuid()` | **PK** | Reservation id |
| `order_id` | `uuid` | Yes | — | **UK** with `sku` (logical ref → `orders.orders`) | Order holding the stock — the unique pair makes reservation **idempotent** |
| `sku` | `text` | Yes | — | **FK** → `inventory.sku` | Reserved SKU |
| `qty` | `integer` | Yes | — | **CHK** > 0 | Units |
| `status` | `text` | Yes | `'HELD'` | **CHK** in `HELD`, `COMMITTED`, `RELEASED` | Reservation state |
| `expires_at` | `timestamptz` | Yes | `now() + interval '15 minutes'` | — | Auto-release deadline |
| `created_at` | `timestamptz` | Yes | `now()` | — | Created |

Indexes: `ix_resv_expiry (expires_at) WHERE status = 'HELD'` — used by the sweeper that releases expired holds every minute.

| reservation_id | order_id | sku | qty | status | expires_at |
|---|---|---|---|---|---|
| `a71e…` | `5b3d…` | `SHOE-RUN-RED-42` | 1 | HELD | 2026-12-10T09:45:00Z |

---

## 9. ShopStack — orders schema

Schema `orders`, owner role `order_svc`.

### 9.1 `orders.customers`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `customer_id` | `uuid` | Yes | — | **PK** (equals Cognito `sub`) | Customer id |
| `email` | `text` | Yes | — | **UK** on `lower(email)` | Login / contact email (PII) |
| `full_name` | `text` | Yes | — | ≤ 120 chars | Name (PII) |
| `created_at` | `timestamptz` | Yes | `now()` | — | Created |

### 9.2 `orders.addresses`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `address_id` | `uuid` | Yes | `gen_random_uuid()` | **PK** | Address id |
| `customer_id` | `uuid` | Yes | — | **FK** → `customers` | Owner |
| `line1` | `text` | Yes | — | — | Street address (PII) |
| `line2` | `text` | No | `NULL` | — | Apartment, landmark |
| `city` | `text` | Yes | — | — | City |
| `state` | `text` | Yes | — | — | State / province |
| `postal_code` | `text` | Yes | — | — | PIN / ZIP |
| `country` | `char(2)` | Yes | `'IN'` | ISO-3166 alpha-2 | Country |

### 9.3 `orders.orders`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `order_id` | `uuid` | Yes | `gen_random_uuid()` | **PK** | Order id |
| `customer_id` | `uuid` | Yes | — | **FK** → `customers` | Buyer |
| `status` | `text` | Yes | `'PENDING'` | **CHK** in `PENDING`, `PAYMENT_PROCESSING`, `PAYMENT_FAILED`, `CONFIRMED`, `SHIPPED`, `DELIVERED`, `CANCELLED` | State machine value |
| `total_cents` | `bigint` | Yes | — | **CHK** ≥ 0 | Order total |
| `currency` | `char(3)` | Yes | — | ISO-4217 | Currency |
| `shipping_address_id` | `uuid` | Yes | — | **FK** → `addresses` | Delivery address |
| `idempotency_key` | `text` | Yes | — | **UK** · 16–64 chars | Value of the `Idempotency-Key` header |
| `request_hash` | `text` | Yes | — | SHA-256 hex | Hash of the request body (detects key reuse with a different body) |
| `created_at` | `timestamptz` | Yes | `now()` | — | Placed at |
| `updated_at` | `timestamptz` | Yes | `now()` | — | Last change |

Indexes: `ux_orders_idem (idempotency_key)`, `ix_orders_customer_created (customer_id, created_at DESC)`, `ix_orders_status_updated (status, updated_at) WHERE status IN ('PENDING','PAYMENT_PROCESSING')` (stuck-order monitor).

### 9.4 `orders.order_items`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `order_id` | `uuid` | Yes | — | **PK** (1st) · **FK** → `orders` `ON DELETE CASCADE` | Order |
| `sku` | `text` | Yes | — | **PK** (2nd) (logical ref → `catalog.skus`) | Item |
| `qty` | `integer` | Yes | — | **CHK** 1–10 | Units |
| `unit_price_cents` | `bigint` | Yes | — | **CHK** ≥ 0 | Price at the moment of purchase |

### 9.5 `orders.order_status_history`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `history_id` | `bigint` | Yes | identity | **PK** | Row id |
| `order_id` | `uuid` | Yes | — | **FK** → `orders` | Order |
| `from_status` | `text` | No | `NULL` | — | Previous state (null for creation) |
| `to_status` | `text` | Yes | — | — | New state |
| `reason` | `text` | No | `NULL` | — | e.g. `payment_timeout`, `customer_request` |
| `changed_at` | `timestamptz` | Yes | `now()` | — | When |

### 9.6 `orders.outbox`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `event_id` | `uuid` | Yes | `gen_random_uuid()` | **PK** | Event id (consumers de-duplicate on it) |
| `aggregate_type` | `text` | Yes | — | — | `order` |
| `aggregate_id` | `uuid` | Yes | — | — | The `order_id` |
| `event_type` | `text` | Yes | — | e.g. `order.placed`, `order.confirmed`, `order.cancelled` | Event name |
| `payload` | `jsonb` | Yes | — | — | Event body |
| `created_at` | `timestamptz` | Yes | `now()` | — | Written in the same transaction as the order change |
| `published_at` | `timestamptz` | No | `NULL` | — | Set by the relay after SNS publish succeeds |

Index: `ix_outbox_unpublished (created_at) WHERE published_at IS NULL`. The same table shape is reused in the `inventory` and `payments` schemas for their own events.

| order_id | status | total_cents | currency | idempotency_key | created_at |
|---|---|---|---|---|---|
| `5b3d…` | PAYMENT_PROCESSING | 499900 | INR | `ck_7f3a9e2c41b84d0e` | 2026-12-10T09:30:00Z |

---

## 10. ShopStack — payments schema

Schema `payments`, owner role `payment_svc`. Card data is never stored (provider tokenisation).

### 10.1 `payments.payments`

| Column | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `payment_id` | `uuid` | Yes | `gen_random_uuid()` | **PK** | Payment attempt id |
| `order_id` | `uuid` | Yes | — | logical ref → `orders.orders` | Order being paid |
| `attempt_no` | `smallint` | Yes | `1` | **UK** with `order_id` | Retry counter |
| `provider` | `text` | Yes | — | — | Payment provider name |
| `provider_ref` | `text` | No | `NULL` | **UK** | Provider's transaction id (set on response/webhook) |
| `amount_cents` | `bigint` | Yes | — | **CHK** > 0 | Amount |
| `currency` | `char(3)` | Yes | — | ISO-4217 | Currency |
| `status` | `text` | Yes | `'INITIATED'` | **CHK** in `INITIATED`, `SUCCEEDED`, `FAILED`, `REFUNDED` | Attempt state |
| `idempotency_key` | `text` | Yes | — | **UK** · `{order Idempotency-Key}-a{attempt_no}` | Sent to the provider so a retried call never double-charges |
| `failure_code` | `text` | No | `NULL` | — | Provider decline / timeout code |
| `created_at` | `timestamptz` | Yes | `now()` | — | Initiated |
| `updated_at` | `timestamptz` | Yes | `now()` | — | Last change |

| payment_id | order_id | attempt_no | status | idempotency_key | provider_ref |
|---|---|---|---|---|---|
| `e90c…` | `5b3d…` | 1 | FAILED | `ck_7f3a9e2c41b84d0e-a1` | `pay_8XkQ2` |
| `f1a4…` | `5b3d…` | 2 | SUCCEEDED | `ck_7f3a9e2c41b84d0e-a2` | `pay_8XkR9` |

---

## 11. ShopStack — carts (DynamoDB)

### 11.1 `carts`

| Attribute | Type | Req. | Default | Keys / constraints | Description |
|---|---|---|---|---|---|
| `cart_owner_id` | S | Yes | — | **PK-HASH** · `cus_{customer_id}` or `gst_{session_id}` | Customer or guest session |
| `sku` | S | Yes | — | **PK-RANGE** | Item |
| `qty` | N | Yes | `1` | 1–10 | Units |
| `price_cents_snapshot` | N | Yes | — | — | Price when added (shown with a "price changed" warning if different at checkout) |
| `currency` | S | Yes | `INR` | ISO-4217 | Currency |
| `added_at` | S | Yes | now | — | When added |
| `ttl` | N | Guests only | now + 7 days | **TTL** | Guest cart expiry |

```json
{ "cart_owner_id": { "S": "cus_7d1c6b2e-4f3a-4c11-9a77-2b8f0e5c9d10" }, "sku": { "S": "SHOE-RUN-RED-42" },
  "qty": { "N": "1" }, "price_cents_snapshot": { "N": "499900" }, "currency": { "S": "INR" },
  "added_at": { "S": "2026-12-10T09:20:00Z" } }
```

---

## 12. ShopStack — OpenSearch `products` index

Domain: 3 data nodes across 3 AZs, 3 dedicated master nodes, 2 primary shards × 1 replica (10 M documents ≈ 15 GB). Index alias `products` points to the current physical index (`products-v3`) so the index can be rebuilt and swapped with zero downtime.

| Field | Type | Analyzer / options | Description |
|---|---|---|---|
| `product_id` | `keyword` | — | Document id |
| `title` | `text` + `title.raw` `keyword` | `english` analyzer, `edge_ngram` sub-field for autocomplete | Product title |
| `description` | `text` | `english` | Description |
| `brand` | `keyword` | — | Facet |
| `category` | `keyword` | path like `footwear/running` | Facet / filter |
| `price` | `scaled_float` | `scaling_factor: 100` | Lowest SKU price |
| `rating` | `half_float` | — | Sort / filter |
| `in_stock` | `boolean` | — | Filter |
| `updated_at` | `date` | — | Freshness |

```json
{
  "mappings": {
    "dynamic": "strict",
    "properties": {
      "product_id":  { "type": "keyword" },
      "title":       { "type": "text", "analyzer": "english",
                       "fields": { "raw": { "type": "keyword" } } },
      "description": { "type": "text", "analyzer": "english" },
      "brand":       { "type": "keyword" },
      "category":    { "type": "keyword" },
      "price":       { "type": "scaled_float", "scaling_factor": 100 },
      "rating":      { "type": "half_float" },
      "in_stock":    { "type": "boolean" },
      "updated_at":  { "type": "date" }
    }
  }
}
```

---

## 13. PostgreSQL DDL

### 13.1 PicShare

```sql
-- PicShare: social graph (RDS PostgreSQL 16)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
    user_id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    username         text        NOT NULL CHECK (username ~ '^[a-z0-9._]{3,30}$'),
    display_name     text        NOT NULL CHECK (char_length(display_name) <= 60),
    bio              text        CHECK (char_length(bio) <= 300),
    avatar_key       text,
    follower_count   bigint      NOT NULL DEFAULT 0 CHECK (follower_count >= 0),
    following_count  bigint      NOT NULL DEFAULT 0 CHECK (following_count >= 0),
    is_celebrity     boolean     NOT NULL DEFAULT false,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_users_username ON users (lower(username));
CREATE INDEX ix_users_celebrity ON users (user_id) WHERE is_celebrity;

CREATE TABLE follows (
    follower_id  uuid        NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    followee_id  uuid        NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    created_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (follower_id, followee_id),
    CHECK (follower_id <> followee_id)
);
CREATE INDEX ix_follows_followee ON follows (followee_id, follower_id);
```

### 13.2 ShopStack

```sql
-- ShopStack (RDS PostgreSQL 16) - one schema per service
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA catalog;
CREATE SCHEMA inventory;
CREATE SCHEMA orders;
CREATE SCHEMA payments;

-- ---------- catalog ----------
CREATE TABLE catalog.categories (
    category_id  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    name         text        NOT NULL CHECK (char_length(name) <= 100),
    parent_id    uuid        REFERENCES catalog.categories (category_id),
    slug         text        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE catalog.products (
    product_id   uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    title        text         NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
    description  text,
    brand        text,
    category_id  uuid         NOT NULL REFERENCES catalog.categories (category_id),
    status       text         NOT NULL DEFAULT 'DRAFT'
                              CHECK (status IN ('DRAFT', 'ACTIVE', 'ARCHIVED')),
    rating_avg   numeric(2,1) NOT NULL DEFAULT 0 CHECK (rating_avg BETWEEN 0 AND 5),
    created_at   timestamptz  NOT NULL DEFAULT now(),
    updated_at   timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX ix_products_category_active ON catalog.products (category_id) WHERE status = 'ACTIVE';
CREATE INDEX ix_products_updated ON catalog.products (updated_at);

CREATE TABLE catalog.skus (
    sku          text    PRIMARY KEY CHECK (sku ~ '^[A-Z0-9-]{4,40}$'),
    product_id   uuid    NOT NULL REFERENCES catalog.products (product_id),
    attributes   jsonb   NOT NULL DEFAULT '{}'::jsonb,
    price_cents  bigint  NOT NULL CHECK (price_cents >= 0),
    currency     char(3) NOT NULL DEFAULT 'INR'
);
CREATE INDEX ix_skus_product ON catalog.skus (product_id);

CREATE TABLE catalog.product_images (
    image_id    uuid     PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id  uuid     NOT NULL REFERENCES catalog.products (product_id) ON DELETE CASCADE,
    s3_key      text     NOT NULL,
    sort_order  smallint NOT NULL DEFAULT 0,
    alt_text    text,
    UNIQUE (product_id, sort_order)
);

-- ---------- inventory ----------
CREATE TABLE inventory.inventory (
    sku            text        PRIMARY KEY,          -- logical ref to catalog.skus
    available_qty  integer     NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
    reserved_qty   integer     NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE inventory.inventory_reservations (
    reservation_id  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        uuid        NOT NULL,            -- logical ref to orders.orders
    sku             text        NOT NULL REFERENCES inventory.inventory (sku),
    qty             integer     NOT NULL CHECK (qty > 0),
    status          text        NOT NULL DEFAULT 'HELD'
                                CHECK (status IN ('HELD', 'COMMITTED', 'RELEASED')),
    expires_at      timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (order_id, sku)
);
CREATE INDEX ix_resv_expiry ON inventory.inventory_reservations (expires_at) WHERE status = 'HELD';

-- The no-oversell reservation (ADR-014): zero rows updated means out of stock
-- UPDATE inventory.inventory
--    SET available_qty = available_qty - $2, reserved_qty = reserved_qty + $2, updated_at = now()
--  WHERE sku = $1 AND available_qty >= $2;

-- ---------- orders ----------
CREATE TABLE orders.customers (
    customer_id  uuid        PRIMARY KEY,            -- equals Cognito sub
    email        text        NOT NULL,
    full_name    text        NOT NULL CHECK (char_length(full_name) <= 120),
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_customers_email ON orders.customers (lower(email));

CREATE TABLE orders.addresses (
    address_id   uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id  uuid    NOT NULL REFERENCES orders.customers (customer_id),
    line1        text    NOT NULL,
    line2        text,
    city         text    NOT NULL,
    state        text    NOT NULL,
    postal_code  text    NOT NULL,
    country      char(2) NOT NULL DEFAULT 'IN'
);
CREATE INDEX ix_addresses_customer ON orders.addresses (customer_id);

CREATE TABLE orders.orders (
    order_id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id          uuid        NOT NULL REFERENCES orders.customers (customer_id),
    status               text        NOT NULL DEFAULT 'PENDING'
                         CHECK (status IN ('PENDING', 'PAYMENT_PROCESSING', 'PAYMENT_FAILED',
                                           'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED')),
    total_cents          bigint      NOT NULL CHECK (total_cents >= 0),
    currency             char(3)     NOT NULL,
    shipping_address_id  uuid        NOT NULL REFERENCES orders.addresses (address_id),
    idempotency_key      text        NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 16 AND 64),
    request_hash         text        NOT NULL,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_orders_customer_created ON orders.orders (customer_id, created_at DESC);
CREATE INDEX ix_orders_in_flight ON orders.orders (status, updated_at)
    WHERE status IN ('PENDING', 'PAYMENT_PROCESSING');

CREATE TABLE orders.order_items (
    order_id          uuid    NOT NULL REFERENCES orders.orders (order_id) ON DELETE CASCADE,
    sku               text    NOT NULL,              -- logical ref to catalog.skus
    qty               integer NOT NULL CHECK (qty BETWEEN 1 AND 10),
    unit_price_cents  bigint  NOT NULL CHECK (unit_price_cents >= 0),
    PRIMARY KEY (order_id, sku)
);

CREATE TABLE orders.order_status_history (
    history_id   bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id     uuid        NOT NULL REFERENCES orders.orders (order_id),
    from_status  text,
    to_status    text        NOT NULL,
    reason       text,
    changed_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_status_history_order ON orders.order_status_history (order_id, changed_at);

CREATE TABLE orders.outbox (
    event_id        uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    aggregate_type  text        NOT NULL,
    aggregate_id    uuid        NOT NULL,
    event_type      text        NOT NULL,
    payload         jsonb       NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    published_at    timestamptz
);
CREATE INDEX ix_outbox_unpublished ON orders.outbox (created_at) WHERE published_at IS NULL;

-- ---------- payments ----------
CREATE TABLE payments.payments (
    payment_id       uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id         uuid        NOT NULL,           -- logical ref to orders.orders
    attempt_no       smallint    NOT NULL DEFAULT 1,
    provider         text        NOT NULL,
    provider_ref     text        UNIQUE,
    amount_cents     bigint      NOT NULL CHECK (amount_cents > 0),
    currency         char(3)     NOT NULL,
    status           text        NOT NULL DEFAULT 'INITIATED'
                     CHECK (status IN ('INITIATED', 'SUCCEEDED', 'FAILED', 'REFUNDED')),
    idempotency_key  text        NOT NULL UNIQUE,
    failure_code     text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (order_id, attempt_no)
);

-- ---------- least-privilege grants (one role per service) ----------
GRANT USAGE ON SCHEMA catalog   TO catalog_svc;
GRANT USAGE ON SCHEMA inventory TO inventory_svc;
GRANT USAGE ON SCHEMA orders    TO order_svc;
GRANT USAGE ON SCHEMA payments  TO payment_svc;
```

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md) — the canonical names used here
- [04-data-architecture-and-erd.md](04-data-architecture-and-erd.md) — ERDs, access patterns, lifecycle and backups
- [06-api-specification.md](06-api-specification.md) — API fields that map onto these columns
- [08-sequence-diagrams.md](08-sequence-diagrams.md) — the flows that read and write these tables
- [11-security-architecture.md](11-security-architecture.md) — encryption and IAM for each store
