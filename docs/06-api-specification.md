# API Specification

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

This is the **REST contract** (and the ChatPulse WebSocket protocol) for all four reference systems. Every endpoint lives under `/v1`, speaks JSON, and follows the shared conventions in section 2 — so once you have learned how one product's API behaves, you know how all of them behave.

---

## Table of contents

1. [Base URLs](#1-base-urls)
2. [Conventions](#2-conventions)
3. [Errors](#3-errors)
4. [Request lifecycle, authentication and idempotency](#4-request-lifecycle-authentication-and-idempotency)
5. [LinkLite API](#5-linklite-api)
6. [PicShare API](#6-picshare-api)
7. [ChatPulse API and WebSocket protocol](#7-chatpulse-api-and-websocket-protocol)
8. [ShopStack API](#8-shopstack-api)
9. [OpenAPI 3.1 snippet (LinkLite)](#9-openapi-31-snippet-linklite)
10. [Related documents](#related-documents)

---

## 1. Base URLs

| Product | Base URL | Front door | Notes |
|---|---|---|---|
| LinkLite | `https://api.lnk.example/v1` | API Gateway (REST) behind CloudFront | Redirects are served from `https://lnk.example/{short_code}` |
| PicShare | `https://api.picshare.example/v1` | CloudFront → ALB → ECS | Images from `https://img.picshare.example` |
| ChatPulse | `https://api.chatpulse.example/v1` · `wss://ws.chatpulse.example` | API Gateway (REST + WebSocket) | — |
| ShopStack | `https://api.shopstack.example/v1` | CloudFront → ALB → ECS | Images from `https://img.shopstack.example` |

Environments use the same paths with an environment prefix on the host, e.g. `https://api.staging.lnk.example/v1`.

---

## 2. Conventions

### 2.1 Transport and format

- HTTPS only (TLS 1.2+); plain HTTP is redirected at CloudFront and never reaches the API.
- Request and response bodies are `application/json; charset=utf-8`. Field names are `snake_case`.
- Unknown request fields are rejected with `400 VALIDATION_FAILED` (helps catch client typos early).
- Every response carries `X-Request-Id` (echoed if the client sent one, otherwise generated). Clients may send a W3C `traceparent` header; it is propagated to X-Ray / OpenTelemetry.

### 2.2 Authentication

**Plain English:** you sign in once with Amazon Cognito and receive a signed "wristband" (a JWT access token). You show that wristband on every request. The API checks the signature and expiry without calling a database, which keeps the app tier **stateless** (ADR-003).

| Item | Value |
|---|---|
| Identity provider | Amazon Cognito user pool per product |
| Token | JWT access token, `Authorization: Bearer <token>` |
| Lifetime | Access token 60 min · refresh token 30 days |
| Verification | API Gateway JWT/Cognito authorizer (LinkLite, ChatPulse) or service middleware with cached JWKS (PicShare, ShopStack) |
| Identity used by services | `sub` claim (becomes `owner_id`, `user_id`, `customer_id`) |
| Scopes | `linklite/read`, `linklite/write`, `picshare/read`, `picshare/write`, `chatpulse/chat`, `shopstack/shop` |

Public (no token) endpoints: LinkLite `GET /{short_code}`, ShopStack `GET /v1/products/search`, `GET /v1/products/{product_id}`, guest-cart calls (identified by `X-Guest-Session`), and `POST /v1/payments/webhook` (authenticated by **signature** instead, §8.10).

### 2.3 Time, IDs and money

- Timestamps: ISO-8601 UTC, e.g. `2026-12-10T09:30:00Z`.
- IDs: UUID v4 for relational entities, ULID for posts, messages and uploads (sortable by time). Treat all IDs as opaque strings.
- Money: `amount_cents` (integer minor units) + `currency` (ISO-4217). Never floats.

### 2.4 Pagination

List endpoints use **cursor pagination** — stable even while new items arrive, and cheap on DynamoDB.

```http
GET /v1/feed?limit=20&cursor=eyJ1IjoiOWExZCIsInMiOiIyMDI2LTEyLTEwVDA2OjEyOjQ0WiJ9.k3J9
```

```json
{ "items": [ "…" ], "next_cursor": "eyJ1IjoiOWExZCIsInMiOiIyMDI2LTEyLTA5VDIxOjAwOjAwWiJ9.Qm7a" }
```

| Rule | Value |
|---|---|
| `limit` | default 20, maximum 100 |
| `cursor` | opaque, HMAC-signed (tampering → `400 INVALID_CURSOR`), valid 24 h |
| End of list | `next_cursor` is `null` |

### 2.5 Idempotency

**Plain English:** if your phone loses signal right after you tap "Place order", the app will retry. The `Idempotency-Key` makes sure the retry returns the *same* order instead of creating a second one.

| Rule | Value |
|---|---|
| Header | `Idempotency-Key: <16–64 chars, client-generated, e.g. UUID>` |
| Required on | `POST /v1/orders` |
| Optional on | `POST /v1/links`, `POST /v1/posts`, `POST /v1/conversations`, `POST /v1/posts/{post_id}/comments` |
| Naturally idempotent | All `PUT` and `DELETE` calls (like, follow, remove) |
| Retention | 24 h (ShopStack orders keep the key forever in `orders.idempotency_key`) |
| Same key + same body | Original status code and body are **replayed**, header `Idempotent-Replayed: true` |
| Same key + different body | `422 IDEMPOTENCY_KEY_REUSED` |
| Same key while first request still running | `409 REQUEST_IN_PROGRESS` — retry after `Retry-After` seconds |

### 2.6 Rate limiting

Limits are enforced at three layers: AWS WAF rate-based rules (per IP), API Gateway usage plans / throttling, and a Redis token bucket in the services (per user).

| Header | Meaning |
|---|---|
| `X-RateLimit-Limit` | Requests allowed in the current window |
| `X-RateLimit-Remaining` | Requests left in the window |
| `X-RateLimit-Reset` | Epoch seconds when the window resets |
| `Retry-After` | On `429` only — seconds to wait |

| Product | Default limits |
|---|---|
| LinkLite | Create: 100/min per user · Redirect: 2,000 per 5 min per IP (WAF) |
| PicShare | 600 requests/min per user · uploads 30/hour per user |
| ChatPulse | `sendMessage` 60/min per user (burst 20) · REST 300/min per user |
| ShopStack | 300 requests/min per user or guest session · `POST /v1/orders` 10/min per user |

### 2.7 Versioning and deprecation

- Major version in the path (`/v1`). Additive changes (new optional fields, new endpoints) ship without a version bump — **clients must ignore unknown response fields**.
- Breaking changes create `/v2`; `/v1` stays for at least 6 months and responds with `Deprecation: true` and `Sunset: <date>` headers.

### 2.8 CORS

Allowed origins are explicit per product (`https://app.lnk.example`, `https://www.picshare.example`, `https://www.shopstack.example`); methods `GET, POST, PUT, PATCH, DELETE`; headers `Authorization, Content-Type, Idempotency-Key, X-Guest-Session, X-Request-Id, traceparent`; credentials not allowed; preflight cached for 600 s.

---

## 3. Errors

Every error — on every product — uses one envelope:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "long_url must be an absolute http or https URL.",
    "request_id": "req_01JEXC3V4B5N6M7Q8W9E0R1T2Y",
    "details": [ { "field": "long_url", "issue": "invalid_format" } ]
  }
}
```

| Code | HTTP | Meaning | Client action |
|---|---|---|---|
| `VALIDATION_FAILED` | 400 | Body or query failed validation; see `details` | Fix the request |
| `INVALID_URL` | 400 | LinkLite `long_url` not a valid http/https URL | Fix the URL |
| `INVALID_CURSOR` | 400 | Cursor tampered with or expired | Restart from the first page |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | `POST /v1/orders` without the header | Add the header |
| `UNAUTHENTICATED` | 401 | Missing, expired or invalid token | Refresh token / sign in |
| `INVALID_SIGNATURE` | 401 | Webhook signature check failed | Provider must re-send correctly |
| `FORBIDDEN` | 403 | Authenticated but not allowed (not the owner) | Don't retry |
| `NOT_FOUND` | 404 | Resource does not exist (or is not visible to you) | Don't retry |
| `ALIAS_TAKEN` | 409 | Custom alias already in use | Choose another alias |
| `REQUEST_IN_PROGRESS` | 409 | Same idempotency key still processing | Retry after `Retry-After` |
| `UPLOAD_NOT_COMPLETE` | 409 | PicShare post created before the S3 upload finished | Retry shortly |
| `OUT_OF_STOCK` | 409 | Not enough stock for a SKU | Reduce quantity / remove item |
| `PRICE_CHANGED` | 409 | Price differs from the cart snapshot | Show new price, ask to confirm |
| `ORDER_NOT_CANCELLABLE` | 409 | Order already shipped or delivered | Start a return instead |
| `LINK_EXPIRED` | 410 | Link expired or disabled | — |
| `PAYLOAD_TOO_LARGE` | 413 | Body or declared file too large | Reduce size |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | Content type not allowed | Use an allowed type |
| `IDEMPOTENCY_KEY_REUSED` | 422 | Same key sent with a different body | Generate a new key |
| `URL_BLOCKED` | 422 | Destination flagged as malicious / disallowed | Don't retry |
| `CANNOT_FOLLOW_SELF` | 422 | PicShare follow of yourself | — |
| `RATE_LIMITED` | 429 | Too many requests | Wait `Retry-After` seconds, back off |
| `INTERNAL` | 500 | Unexpected server error | Retry with exponential backoff |
| `DEPENDENCY_UNAVAILABLE` | 503 | A downstream dependency is down (circuit open) | Retry with backoff |
| `UPSTREAM_TIMEOUT` | 504 | A dependency timed out | Retry with backoff (safe for idempotent calls) |

---

## 4. Request lifecycle, authentication and idempotency

### 4.1 How a request travels

```mermaid
flowchart LR
    Client["Client<br/>browser or mobile app"] --> R53["Route 53<br/>DNS"]
    R53 --> CF["CloudFront<br/>TLS, edge cache"]
    CF --> WAF["AWS WAF<br/>rate rules, bad bots"]
    WAF --> APIGW["API Gateway<br/>JWT authorizer, throttling,<br/>schema validation"]
    WAF --> ALB["Application Load Balancer<br/>path routing"]
    APIGW --> Lambda["Lambda handlers<br/>LinkLite, ChatPulse"]
    ALB --> ECS["ECS Fargate services<br/>PicShare, ShopStack<br/>JWT middleware"]
    Lambda --> Data[("DynamoDB / RDS<br/>Redis")]
    ECS --> Data
    Lambda -.->|"traces"| XRay["X-Ray and CloudWatch"]
    ECS -.->|"traces"| XRay

    class Client client
    class R53,CF,WAF,APIGW edge
    class ALB network
    class Lambda,ECS compute
    class Data data
    class XRay observe
    style Client stroke-width:3px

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

### 4.2 Sign-in and authenticated call

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant App as Mobile or web app
    end
    box rgb(237,233,254) Edge and identity
        participant Cog as Amazon Cognito
        participant GW as API Gateway or ALB
    end
    box rgb(255,237,213) Compute
        participant Svc as Service handler
    end

    rect rgb(237,233,254)
        App->>Cog: Sign in with username and password (SRP) or social login
        Cog-->>App: access token (60 min), id token, refresh token (30 days)
    end
    rect rgb(255,237,213)
        App->>GW: GET /v1/feed with Authorization Bearer access token
        GW->>GW: Verify signature with cached JWKS, check exp, aud, scope
        GW->>Svc: Forward request plus claims (sub, scope)
        Svc-->>GW: 200 OK with JSON body
        GW-->>App: 200 OK plus X-Request-Id and rate-limit headers
    end
    rect rgb(254,243,199)
        App->>GW: Later call with an expired token
        GW-->>App: 401 UNAUTHENTICATED
        App->>Cog: Refresh using the refresh token
        Cog-->>App: New access token
        App->>GW: Retry the original call
    end
```

### 4.3 Idempotency decision flow

```mermaid
flowchart TB
    Req["POST with Idempotency-Key"] --> Look{"Key seen<br/>before?"}
    Look -->|"No"| Claim["Claim key<br/>status IN_PROGRESS<br/>store request hash"]
    Claim --> Work["Process the request"]
    Work --> Save["Save status code and body<br/>status COMPLETED"]
    Save --> Resp["Return response"]
    Look -->|"Yes, IN_PROGRESS"| Busy["409 REQUEST_IN_PROGRESS<br/>with Retry-After"]
    Look -->|"Yes, COMPLETED"| Hash{"Same request<br/>hash?"}
    Hash -->|"Yes"| Replay["Replay stored response<br/>Idempotent-Replayed true"]
    Hash -->|"No"| Reuse["422 IDEMPOTENCY_KEY_REUSED"]

    class Req client
    class Look,Hash compute
    class Claim,Save data
    class Work compute
    class Resp,Replay good
    class Busy,Reuse bad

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

Key store: ShopStack uses the `orders.idempotency_key` unique column plus `request_hash`; the other products use Redis keys `idem:{user_id}:{key}` with a 24-hour TTL.

---

## 5. LinkLite API

### 5.1 `POST /v1/links` — create a short link

| Auth | Idempotency | Rate limit |
|---|---|---|
| Bearer, scope `linklite/write` | Optional `Idempotency-Key` | 100/min per user |

| Field | Type | Required | Rules |
|---|---|---|---|
| `long_url` | string | Yes | Absolute `http`/`https` URL, ≤ 2,048 chars, host not private/loopback, not on the block list |
| `custom_alias` | string | No | `^[A-Za-z0-9_-]{4,30}$`, not a reserved word (`api`, `app`, `admin`, …) |
| `expires_at` | string (ISO-8601) | No | In the future, ≤ 5 years ahead |
| `redirect_type` | integer | No | `302` (default) or `301` |

```http
POST /v1/links HTTP/1.1
Host: api.lnk.example
Authorization: Bearer eyJraWQiOi...
Content-Type: application/json
Idempotency-Key: 9b2f6a1c-0d3e-4f5a-8b7c-1e2d3f4a5b6c

{ "long_url": "https://www.example.com/blog/2026/12/a-very-long-article-title", "expires_at": "2027-12-31T00:00:00Z" }
```

```json
HTTP/1.1 201 Created
Location: https://api.lnk.example/v1/links/aZ3kQ9x

{
  "short_code": "aZ3kQ9x",
  "short_url": "https://lnk.example/aZ3kQ9x",
  "long_url": "https://www.example.com/blog/2026/12/a-very-long-article-title",
  "redirect_type": 302,
  "expires_at": "2027-12-31T00:00:00Z",
  "created_at": "2026-12-10T09:30:00Z"
}
```

Status codes: `201` created · `400 VALIDATION_FAILED` / `INVALID_URL` · `401` · `409 ALIAS_TAKEN` · `422 URL_BLOCKED` · `429`.

### 5.2 `GET /{short_code}` — redirect

Public; served from `https://lnk.example`. Responses are for **browsers**, so errors are small HTML pages rather than JSON.

| Outcome | Status | Headers |
|---|---|---|
| Active, temporary | `302 Found` | `Location: <long_url>`, `Cache-Control: private, max-age=0` |
| Active, permanent | `301 Moved Permanently` | `Location: <long_url>`, `Cache-Control: public, max-age=86400` (cached by CloudFront and browsers) |
| Unknown code | `404 Not Found` | HTML "link not found" page |
| Expired or disabled | `410 Gone` | HTML "link no longer available" page |

```http
GET /aZ3kQ9x HTTP/1.1
Host: lnk.example

HTTP/1.1 302 Found
Location: https://www.example.com/blog/2026/12/a-very-long-article-title
Cache-Control: private, max-age=0
```

### 5.3 `GET /v1/links/{short_code}` — link metadata

Auth: Bearer `linklite/read`, owner only (`403 FORBIDDEN` otherwise). Response `200`:

```json
{ "short_code": "aZ3kQ9x", "short_url": "https://lnk.example/aZ3kQ9x",
  "long_url": "https://www.example.com/blog/2026/12/a-very-long-article-title",
  "redirect_type": 302, "is_active": true, "custom_alias": false,
  "created_at": "2026-12-10T09:30:00Z", "expires_at": "2027-12-31T00:00:00Z" }
```

### 5.4 `GET /v1/links?cursor=&limit=` — list my links

Auth: Bearer `linklite/read`. Newest first (GSI `owner_id-created_at-index`). Response `200 { "items": [Link…], "next_cursor": "…" | null }`.

### 5.5 `DELETE /v1/links/{short_code}` — disable a link

Auth: Bearer `linklite/write`, owner only. Soft delete (`is_active = false`); the Redis entry is invalidated immediately and a CloudFront invalidation is issued for 301 links. Responses: `204` · `403` · `404`. Repeating the call returns `204` (idempotent).

### 5.6 `GET /v1/links/{short_code}/stats?from=&to=` — click statistics

Auth: Bearer `linklite/read`, owner only. `from`/`to` are `YYYY-MM-DD`, range ≤ 90 days (default: last 30 days). Stats are eventually consistent (typically < 1 minute behind).

```json
{
  "short_code": "aZ3kQ9x", "from": "2026-12-08", "to": "2026-12-10", "total_clicks": 40211,
  "days": [
    { "date": "2026-12-08", "clicks": 9120,  "countries": { "IN": 7001, "US": 2119 }, "referrers": { "direct": 5120, "t.example": 4000 } },
    { "date": "2026-12-09", "clicks": 12749, "countries": { "IN": 9001, "US": 3748 }, "referrers": { "direct": 6749, "t.example": 6000 } },
    { "date": "2026-12-10", "clicks": 18342, "countries": { "IN": 12001, "US": 4210, "SG": 2131 }, "referrers": { "direct": 6012, "t.example": 9120 } }
  ]
}
```

---

## 6. PicShare API

All endpoints: Bearer token with `picshare/read` (GET) or `picshare/write` (others). Image URLs in responses point at CloudFront (`https://img.picshare.example/...`).

### 6.1 `POST /v1/uploads` — get a pre-signed upload URL

| Field | Type | Required | Rules |
|---|---|---|---|
| `content_type` | string | Yes | `image/jpeg`, `image/png`, `image/webp` |
| `size_bytes` | integer | Yes | 1 – 20,971,520 (20 MB) |

The response is an **S3 pre-signed POST**: the policy pins the key, content type and maximum size, so the client cannot upload anything else.

```json
HTTP/1.1 201 Created
{
  "upload_id": "01JEX8K2W3Q4R5T6Y7U8I9O0P1",
  "upload_url": "https://picshare-prod-media-originals.s3.ap-south-1.amazonaws.com/",
  "method": "POST",
  "fields": {
    "key": "originals/0b6f2d1e-8c55-4f0e-a3c1-6e2f9b7d0a91/01JEX8K2W3Q4R5T6Y7U8I9O0P1",
    "Content-Type": "image/jpeg",
    "x-amz-server-side-encryption": "aws:kms",
    "Policy": "eyJleHBpcmF0aW9uIjoi...",
    "X-Amz-Signature": "4f2c..."
  },
  "expires_in": 900
}
```

Errors: `400` · `413 PAYLOAD_TOO_LARGE` · `415 UNSUPPORTED_MEDIA_TYPE` · `429` (30 uploads/hour).

### 6.2 `POST /v1/posts` — create a post

| Field | Type | Required | Rules |
|---|---|---|---|
| `upload_id` | string | Yes | Belongs to caller, status `UPLOADED`, not used before |
| `caption` | string | No | ≤ 2,200 chars |

```json
HTTP/1.1 202 Accepted
Location: https://api.picshare.example/v1/posts/01JEX8M0A1B2C3D4E5F6G7H8J9
{ "post_id": "01JEX8M0A1B2C3D4E5F6G7H8J9", "status": "PROCESSING" }
```

`202` because resizing happens asynchronously; the post appears in followers' feeds once `READY` (SLO: p95 ≤ 10 s). Errors: `404` upload unknown · `409 UPLOAD_NOT_COMPLETE` · `409 CONFLICT` (upload already used).

### 6.3 `GET /v1/posts/{post_id}` — get a post

```json
{
  "post_id": "01JEX8M0A1B2C3D4E5F6G7H8J9",
  "author": { "user_id": "0b6f2d1e-8c55-4f0e-a3c1-6e2f9b7d0a91", "username": "meera.clicks",
              "avatar_url": "https://img.picshare.example/avatars/0b6f2d1e/thumb.webp" },
  "caption": "Sunrise over the Western Ghats",
  "media": { "thumb_url": "https://img.picshare.example/derived/01JEX8K2/thumb.webp",
             "medium_url": "https://img.picshare.example/derived/01JEX8K2/medium.webp",
             "large_url": "https://img.picshare.example/derived/01JEX8K2/large.webp" },
  "status": "READY", "like_count": 142, "comment_count": 9, "viewer_has_liked": false,
  "created_at": "2026-12-10T06:12:44Z"
}
```

Errors: `404` (also returned for `DELETED` posts).

### 6.4 `DELETE /v1/posts/{post_id}` — delete own post

`204` · `403 FORBIDDEN` (not the author) · `404`. Sets `status = DELETED`, publishes `post.deleted`; feeds filter the post out at read time and a cleanup worker removes media after 30 days.

### 6.5 `GET /v1/feed?cursor=&limit=` — home feed

Returns posts from people you follow, newest first: pushed `feed_items` merged with recent posts of followed celebrities (ADR-009). Response `200 { "items": [Post…], "next_cursor": "…" }`. Header `Cache-Control: private, max-age=0`; the server caches assembled pages in Redis for 60 s.

### 6.6 `GET /v1/users/{user_id}` — profile

```json
{ "user_id": "5c2e9f41-6a7b-4c8d-9e0f-1a2b3c4d507d", "username": "travel.with.kabir", "display_name": "Kabir S",
  "bio": "Mountains, rivers, roads.", "avatar_url": "https://img.picshare.example/avatars/5c2e9f41/thumb.webp",
  "follower_count": 2450118, "following_count": 92, "viewer_follows": true }
```

### 6.7 `GET /v1/users/{user_id}/posts?cursor=` — a user's posts

`200 { "items": [Post…], "next_cursor": "…" }` (GSI `author_id-created_at-index`).

### 6.8 `PUT` / `DELETE /v1/users/{user_id}/follow` — follow / unfollow

No body. Both return `204` and are idempotent (following twice is still one follow). Errors: `404` · `422 CANNOT_FOLLOW_SELF`. Following updates `follower_count`/`following_count` in the same transaction and may flip `is_celebrity`.

### 6.9 `PUT` / `DELETE /v1/posts/{post_id}/like` — like / unlike

No body, `204`, idempotent (conditional writes on `likes`). Errors: `404`.

### 6.10 `POST` / `GET /v1/posts/{post_id}/comments` — add / list comments

`POST` body `{ "text": "Stunning colours!" }` (1–1,000 chars) → `201`:

```json
{ "comment_id": "01JEX8R7Z9", "post_id": "01JEX8M0A1B2C3D4E5F6G7H8J9",
  "author": { "user_id": "9a1d…f02", "username": "arjun.k" }, "text": "Stunning colours!",
  "created_at": "2026-12-10T06:25:10Z" }
```

`GET` → `200 { "items": [Comment…], "next_cursor": "…" }`, newest first.

---

## 7. ChatPulse API and WebSocket protocol

### 7.1 REST endpoints

All require Bearer scope `chatpulse/chat`.

**`GET /v1/conversations?cursor=`** — my inbox, most recent activity first.

```json
{ "items": [ { "conversation_id": "01JEXA0C1D2E3F4G5H6J7K8L9M", "type": "GROUP", "title": "Weekend trek",
               "member_ids": ["u_4f9c", "u_88ab", "u_d01e"], "last_message_at": "2026-12-10T09:05:31Z",
               "unread_count": 3, "muted": false } ],
  "next_cursor": null }
```

**`POST /v1/conversations`** — create a conversation. Body `{ "type": "DIRECT" | "GROUP", "member_ids": [...], "title"?: "..." }`. `DIRECT` with an existing pair returns `200` with the existing conversation (idempotent); new ones return `201`. Errors: `400` (group > 1,024 members), `404` unknown member.

**`GET /v1/conversations/{id}/messages?before=&limit=`** — history, newest first; `before` is a `message_id` (ULID). Default `limit` 50. `403` if not a member.

```json
{ "items": [ { "message_id": "01JEXBA1S2D3F4G5H6J7K8L9Z0", "conversation_id": "01JEXA0C1D2E3F4G5H6J7K8L9M",
               "sender_id": "u_4f9c", "client_msg_id": "c6f1d0a4-3b8e-4e6a-9d2f-71a0b5c4e9f2",
               "body": "Leaving at 6 sharp tomorrow", "media_url": null,
               "created_at": "2026-12-10T09:05:31Z", "status": "DELIVERED" } ],
  "next_before": "01JEXB9Q8W7E6R5T4Y3U2I1O0P" }
```

**`GET /v1/sync?since=`** — after reconnecting, fetch everything that was not delivered. `since` is the last `message_id` the device stored. Response `{ "messages": [Message…], "next_since": "…", "has_more": false }`; the client then sends `ack` frames, which clear `pending_deliveries`.

**`POST /v1/media/uploads`** — body `{ "conversation_id", "content_type", "size_bytes" }` (≤ 100 MB; images, video, PDF). Response `201 { "media_key", "upload_url", "fields", "expires_in": 900 }` (pre-signed POST). In messages, media is delivered as a short-lived (15 min) signed `media_url`.

### 7.2 WebSocket connection

```text
wss://ws.chatpulse.example?token=<access JWT>&device=android
```

| Item | Value |
|---|---|
| Authentication | `$connect` Lambda authorizer validates the JWT passed in `token` (browsers cannot set headers on WebSocket upgrades); access logs exclude the query string |
| Handshake result | `101 Switching Protocols`, or `401` (bad token) / `429` (connect storm) |
| Frames | UTF-8 JSON text frames, ≤ 32 KB; route chosen by the `action` field |
| Idle timeout | 10 min — clients send `{"action":"ping"}` every 5 min (answered by the `$default` route) |
| Maximum connection age | 2 h — clients reconnect with exponential backoff + jitter, then call `GET /v1/sync` |

### 7.3 Client → server frames

| `action` | Frame | Notes |
|---|---|---|
| `sendMessage` | `{"action":"sendMessage","data":{"conversation_id":"01JEXA0C…","client_msg_id":"c6f1d0a4-…","body":"Leaving at 6 sharp tomorrow"}}` | One of `body` / `media_key` required; body ≤ 4,096 chars |
| `ack` | `{"action":"ack","data":{"message_id":"01JEXBA1…","status":"DELIVERED"}}` | `status` = `DELIVERED` (received) or `READ` (displayed) |
| `typing` | `{"action":"typing","data":{"conversation_id":"01JEXA0C…","state":"start"}}` | Ephemeral; never stored; throttled to 1 per 3 s |
| `ping` | `{"action":"ping"}` | Keep-alive, handled by `$default` |

### 7.4 Server → client frames

| `type` | Frame | When |
|---|---|---|
| `message.ack` | `{"type":"message.ack","client_msg_id":"c6f1d0a4-…","message_id":"01JEXBA1…","status":"SENT","created_at":"2026-12-10T09:05:31Z"}` | The message is **durably stored** (sender may now show one tick) |
| `message.new` | `{"type":"message.new","message":{…Message…}}` | A new message for this user |
| `message.status` | `{"type":"message.status","message_id":"01JEXBA1…","user_id":"u_88ab","status":"READ"}` | A recipient delivered/read your message |
| `typing` | `{"type":"typing","conversation_id":"01JEXA0C…","user_id":"u_88ab","state":"start"}` | Someone is typing |
| `error` | `{"type":"error","code":"RATE_LIMITED","message":"Slow down","client_msg_id":"c6f1d0a4-…"}` | A frame was rejected (same codes as §3) |
| `pong` | `{"type":"pong"}` | Reply to `ping` |

### 7.5 Delivery and acknowledgement semantics

| Rule | Behaviour |
|---|---|
| Durability first | `message.ack` is sent **only after** the message is written to DynamoDB — an acknowledged message is never lost (SLO: 0) |
| At-least-once | The server may deliver a `message.new` more than once (retries, reconnects); clients de-duplicate on `message_id` |
| Client retries | If no `message.ack` arrives within 5 s, the client resends with the **same** `client_msg_id`; the server returns the original `message_id` instead of storing a duplicate |
| Ordering | Within a conversation, order is the ULID `message_id` order assigned by the server; clients sort by it, not by arrival time |
| Status | `SENT` (stored) → `DELIVERED` (recipient device received) → `READ` (recipient opened the chat) |
| Offline recipients | Stored in `pending_deliveries`, push notification sent, fetched by `GET /v1/sync` on reconnect |

---

## 8. ShopStack API

Auth: Bearer `shopstack/shop` for customer endpoints. Guest shoppers send `X-Guest-Session: gst_<uuid>` (issued by the web app) for cart calls; the cart is merged into the customer's cart at sign-in.

### 8.1 `GET /v1/products/search` — search

Public. Query parameters: `q` (text), `category`, `brand`, `min_price`, `max_price` (minor units), `in_stock` (bool), `sort` (`relevance` default, `price_asc`, `price_desc`, `rating`), `cursor`, `limit`.

```http
GET /v1/products/search?q=red+running+shoes&min_price=200000&max_price=800000&in_stock=true&limit=2
```

```json
{
  "items": [
    { "product_id": "3f0a9b8c-7d6e-4f5a-8b9c-0d1e2f3a4c21", "title": "Trail Runner 2", "brand": "Northpeak",
      "price": { "amount_cents": 499900, "currency": "INR" }, "rating": 4.4, "in_stock": true,
      "image_url": "https://img.shopstack.example/p/3f0a9b8c/0.webp" },
    { "product_id": "8e7d6c5b-4a39-4281-9706-5f4e3d2c1b0a", "title": "Road Sprint Pro", "brand": "Velo",
      "price": { "amount_cents": 649900, "currency": "INR" }, "rating": 4.6, "in_stock": true,
      "image_url": "https://img.shopstack.example/p/8e7d6c5b/0.webp" }
  ],
  "facets": { "brand": [ { "value": "Northpeak", "count": 18 }, { "value": "Velo", "count": 11 } ],
              "category": [ { "value": "footwear/running", "count": 29 } ] },
  "total_estimate": 29,
  "next_cursor": "eyJvIjoyfQ.Zk1x"
}
```

SLO p95 ≤ 500 ms. If OpenSearch is unavailable: `503 DEPENDENCY_UNAVAILABLE`.

### 8.2 `GET /v1/products/{product_id}` — product detail

Public, cached in Redis (5 min) and at CloudFront (`Cache-Control: public, max-age=60`, `ETag`).

```json
{
  "product_id": "3f0a9b8c-7d6e-4f5a-8b9c-0d1e2f3a4c21", "title": "Trail Runner 2", "brand": "Northpeak",
  "description": "Lightweight trail shoe with a grippy outsole.", "category": "footwear/running", "rating": 4.4,
  "images": [ { "url": "https://img.shopstack.example/p/3f0a9b8c/0.webp", "alt": "Side view" } ],
  "skus": [
    { "sku": "SHOE-RUN-RED-42", "attributes": { "size": "42", "colour": "red" }, "price_cents": 499900, "currency": "INR", "in_stock": true },
    { "sku": "SHOE-RUN-RED-43", "attributes": { "size": "43", "colour": "red" }, "price_cents": 499900, "currency": "INR", "in_stock": false }
  ]
}
```

### 8.3 `GET /v1/cart` — view cart

```json
{
  "cart_owner_id": "cus_7d1c6b2e-4f3a-4c11-9a77-2b8f0e5c9d10",
  "items": [ { "sku": "SHOE-RUN-RED-42", "title": "Trail Runner 2", "qty": 1,
               "price_cents_snapshot": 499900, "current_price_cents": 499900, "currency": "INR" } ],
  "subtotal_cents": 499900, "currency": "INR"
}
```

### 8.4 `POST /v1/cart/items` — add item

Body `{ "sku": "SHOE-RUN-RED-42", "qty": 1 }` (qty 1–10; adding an existing SKU increases its quantity). Returns `200` with the full cart. Errors: `404` unknown SKU · `409 OUT_OF_STOCK` (soft check; the real guarantee happens at order time) · `400` qty out of range.

### 8.5 `PATCH` / `DELETE /v1/cart/items/{sku}` — change quantity / remove

`PATCH` body `{ "qty": 2 }`; `DELETE` has no body. Both return `200` with the full cart; `404` if the SKU is not in the cart.

### 8.6 `POST /v1/orders` — place an order

| Auth | Idempotency | Rate limit |
|---|---|---|
| Bearer `shopstack/shop` | **Required** `Idempotency-Key` | 10/min per user |

| Field | Type | Required | Rules |
|---|---|---|---|
| `shipping_address_id` | uuid | Yes | Belongs to the caller |
| `payment_method_token` | string | Yes | Token from the payment provider's client SDK — card details never reach ShopStack |
| `items` | array of `{sku, qty}` | No | Defaults to the current cart |
| `expected_total_cents` | integer | Yes | Guards against silent price changes (`409 PRICE_CHANGED`) |

```http
POST /v1/orders HTTP/1.1
Host: api.shopstack.example
Authorization: Bearer eyJraWQiOi...
Idempotency-Key: ck_7f3a9e2c41b84d0e
Content-Type: application/json

{ "shipping_address_id": "c0ffee00-1111-4222-8333-444455556666",
  "payment_method_token": "pm_tok_9Qx2", "expected_total_cents": 499900 }
```

```json
HTTP/1.1 202 Accepted
Location: https://api.shopstack.example/v1/orders/5b3d7e2a-9c41-4f6b-8d2e-0a1b2c3d4e5f
{ "order_id": "5b3d7e2a-9c41-4f6b-8d2e-0a1b2c3d4e5f", "status": "PENDING", "total_cents": 499900, "currency": "INR" }
```

`202` means *accepted, not yet paid*. The order becomes `CONFIRMED` only after a **verified** payment (webhook). Clients poll `GET /v1/orders/{order_id}` (or receive a push/email). Errors: `400 IDEMPOTENCY_KEY_REQUIRED` · `409 REQUEST_IN_PROGRESS` · `422 IDEMPOTENCY_KEY_REUSED` · `409 PRICE_CHANGED` · `409 OUT_OF_STOCK` · `422 VALIDATION_FAILED` (empty cart).

### 8.7 `GET /v1/orders/{order_id}` — order status

```json
{
  "order_id": "5b3d7e2a-9c41-4f6b-8d2e-0a1b2c3d4e5f", "status": "CONFIRMED",
  "items": [ { "sku": "SHOE-RUN-RED-42", "qty": 1, "unit_price_cents": 499900 } ],
  "total_cents": 499900, "currency": "INR",
  "payment": { "status": "SUCCEEDED", "attempts": 1 },
  "status_history": [
    { "to_status": "PENDING", "changed_at": "2026-12-10T09:30:00Z" },
    { "to_status": "PAYMENT_PROCESSING", "changed_at": "2026-12-10T09:30:01Z" },
    { "to_status": "CONFIRMED", "changed_at": "2026-12-10T09:30:04Z" }
  ],
  "created_at": "2026-12-10T09:30:00Z"
}
```

`403` if the order belongs to someone else; `404` if unknown.

### 8.8 `POST /v1/orders/{order_id}/cancel` — cancel

Body `{ "reason": "changed_mind" }`. Allowed from `PENDING`, `PAYMENT_PROCESSING`, `PAYMENT_FAILED` and `CONFIRMED` (before shipping). Returns `200 { "order_id": "…", "status": "CANCELLED" }`; reservations are released and a refund is started if payment had succeeded. Repeating the call returns `200` (idempotent). Errors: `409 ORDER_NOT_CANCELLABLE` (already `SHIPPED`/`DELIVERED`).

### 8.9 `GET /v1/recommendations?context=&product_id=` — recommendations

`context` = `home` or `product` (`product_id` required for `product`). Served by `recommendation-service` from a SageMaker endpoint; if the model is slow (> 150 ms) or down, the service **degrades gracefully** to cached best-sellers and sets `X-Recommendation-Source: fallback`.

```json
{ "items": [ { "product_id": "8e7d6c5b-4a39-4281-9706-5f4e3d2c1b0a", "title": "Road Sprint Pro",
               "price": { "amount_cents": 649900, "currency": "INR" },
               "image_url": "https://img.shopstack.example/p/8e7d6c5b/0.webp", "reason": "bought_together" } ],
  "model_version": "recs-2026-12-01" }
```

### 8.10 `POST /v1/payments/webhook` — payment provider callback

Called by the external payment provider — **not** by customers. Authenticated by an HMAC signature, not a JWT.

```http
POST /v1/payments/webhook HTTP/1.1
Host: api.shopstack.example
Content-Type: application/json
X-Provider-Signature: t=1765359004,v1=5f8a0c3e9b2d47a1c6e0f9b8a7d6c5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8

{ "id": "evt_01JEXD5F", "type": "payment.succeeded",
  "data": { "provider_ref": "pay_8XkR9", "idempotency_key": "ck_7f3a9e2c41b84d0e-a2",
            "amount_cents": 499900, "currency": "INR", "status": "succeeded" } }
```

Verification steps (in this order):

1. Read the **raw** body bytes (before any JSON parsing).
2. Parse `t` (timestamp) and `v1` (signature) from `X-Provider-Signature`; reject if `|now − t| > 300 s` (replay protection).
3. Compute `HMAC-SHA256(secret, t + "." + raw_body)` with the webhook secret from Secrets Manager (`shopstack/prod/payment-webhook-secret`); compare with `v1` in **constant time**.
4. De-duplicate on `id` (providers retry webhooks) — a repeat returns `200` without re-processing.
5. Check `amount_cents` and `currency` match the `payments` row found by `idempotency_key`.
6. Enqueue for processing and return `200 { "received": true }` within 2 s; the order is moved to `CONFIRMED` (or `PAYMENT_FAILED`) by `payment-service` asynchronously.

Responses: `200` · `400 VALIDATION_FAILED` (malformed) · `401 INVALID_SIGNATURE`. Any non-2xx makes the provider retry with backoff.

---

## 9. OpenAPI 3.1 snippet (LinkLite)

```yaml
openapi: 3.1.0
info:
  title: LinkLite API
  version: 1.0.0
  description: Create and manage short links. Redirects are served from https://lnk.example/{short_code}.
servers:
  - url: https://api.lnk.example/v1
security:
  - cognito: []
paths:
  /links:
    post:
      operationId: createLink
      summary: Create a short link
      parameters:
        - in: header
          name: Idempotency-Key
          required: false
          schema: { type: string, minLength: 16, maxLength: 64 }
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/CreateLinkRequest' }
      responses:
        '201':
          description: Created
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Link' }
        '400': { $ref: '#/components/responses/Error' }
        '409': { $ref: '#/components/responses/Error' }
        '422': { $ref: '#/components/responses/Error' }
        '429': { $ref: '#/components/responses/Error' }
    get:
      operationId: listLinks
      summary: List my links, newest first
      parameters:
        - { in: query, name: cursor, schema: { type: string } }
        - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 100, default: 20 } }
      responses:
        '200':
          description: A page of links
          content:
            application/json:
              schema:
                type: object
                required: [items, next_cursor]
                properties:
                  items: { type: array, items: { $ref: '#/components/schemas/Link' } }
                  next_cursor: { type: [string, 'null'] }
  /links/{short_code}:
    parameters:
      - { in: path, name: short_code, required: true, schema: { type: string, pattern: '^[A-Za-z0-9_-]{4,30}$' } }
    get:
      operationId: getLink
      responses:
        '200': { description: Link, content: { application/json: { schema: { $ref: '#/components/schemas/Link' } } } }
        '404': { $ref: '#/components/responses/Error' }
    delete:
      operationId: disableLink
      responses:
        '204': { description: Disabled }
        '403': { $ref: '#/components/responses/Error' }
components:
  securitySchemes:
    cognito:
      type: http
      scheme: bearer
      bearerFormat: JWT
  schemas:
    CreateLinkRequest:
      type: object
      additionalProperties: false
      required: [long_url]
      properties:
        long_url: { type: string, format: uri, maxLength: 2048 }
        custom_alias: { type: string, pattern: '^[A-Za-z0-9_-]{4,30}$' }
        expires_at: { type: string, format: date-time }
        redirect_type: { type: integer, enum: [301, 302], default: 302 }
    Link:
      type: object
      required: [short_code, short_url, long_url, redirect_type, created_at]
      properties:
        short_code: { type: string, examples: [aZ3kQ9x] }
        short_url: { type: string, format: uri }
        long_url: { type: string, format: uri }
        redirect_type: { type: integer, enum: [301, 302] }
        is_active: { type: boolean }
        created_at: { type: string, format: date-time }
        expires_at: { type: [string, 'null'], format: date-time }
    Error:
      type: object
      required: [error]
      properties:
        error:
          type: object
          required: [code, message, request_id]
          properties:
            code: { type: string, examples: [ALIAS_TAKEN] }
            message: { type: string }
            request_id: { type: string }
            details: { type: array, items: { type: object } }
  responses:
    Error:
      description: Error envelope
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Error' }
```

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md) — the endpoint list this specification expands
- [04-data-architecture-and-erd.md](04-data-architecture-and-erd.md) and [05-database-schema-dictionary.md](05-database-schema-dictionary.md) — where request fields are stored
- [08-sequence-diagrams.md](08-sequence-diagrams.md) — the calls in this document, step by step
- [10-event-driven-and-messaging.md](10-event-driven-and-messaging.md) — what happens after a `202 Accepted`
- [11-security-architecture.md](11-security-architecture.md) — Cognito, WAF and webhook-secret handling
