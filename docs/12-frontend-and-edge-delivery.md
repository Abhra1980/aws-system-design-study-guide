# 12 · Frontend and Edge Delivery

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

This document covers what happens **closest to the user**: how each product's web and mobile clients are built and delivered, how files travel straight from a phone to S3, how images reach screens of every size, how the ChatPulse client keeps a WebSocket alive, how caching headers and cache invalidation work, and which security headers every page carries. It ends with the **visual design system** used by every diagram, the PDF and the slide deck in this package.

## Table of contents

1. [Client landscape](#1-client-landscape)
2. [Static web apps on S3 + CloudFront](#2-static-web-apps-on-s3--cloudfront)
3. [Direct-to-S3 uploads with pre-signed URLs](#3-direct-to-s3-uploads-with-pre-signed-urls)
4. [Image delivery and responsive sizes](#4-image-delivery-and-responsive-sizes)
5. [WebSocket client lifecycle (ChatPulse)](#5-websocket-client-lifecycle-chatpulse)
6. [Caching headers](#6-caching-headers)
7. [Cache invalidation and versioned assets](#7-cache-invalidation-and-versioned-assets)
8. [Performance budget](#8-performance-budget)
9. [Edge security headers](#9-edge-security-headers)
10. [Design system for this package](#10-design-system-for-this-package)
11. [Related documents](#related-documents)

---

## 1. Client landscape

| Product | Clients | Delivery | Talks to |
|---|---|---|---|
| **LinkLite** | Single-page web app `app.lnk.example` · public REST API for developers | S3 + CloudFront (OAC) | `api.lnk.example/v1` (REST). End users only ever see `lnk.example/{code}` redirects. |
| **PicShare** | iOS and Android apps · web app `www.picshare.example` | Apps from the app stores; web from S3 + CloudFront | `api.picshare.example/v1` · images from `img.picshare.example` · uploads straight to S3 |
| **ChatPulse** | iOS and Android apps · web app | Apps from the app stores; web from S3 + CloudFront | `wss://ws.chatpulse.example` (live) · `api.chatpulse.example/v1` (history, sync, uploads) |
| **ShopStack** | Web storefront `www.shopstack.example` · mobile apps | S3 + CloudFront (OAC) | `api.shopstack.example/v1` · images from `img.shopstack.example` · card entry in the payment provider's hosted fields |

All web clients are **static single-page applications**: HTML, JavaScript and CSS files that never change after a build. Static files are the cheapest, fastest and most scalable thing to serve, because a CDN can cache them indefinitely. All dynamic data comes from the APIs.

---

## 2. Static web apps on S3 + CloudFront

S3 is the **warehouse** where the built files are kept. CloudFront is the **chain of local shops** that hands them out. With **Origin Access Control (OAC)**, the warehouse door is locked to everyone except our own CloudFront distribution.

```mermaid
flowchart LR
    Browser["Browser"]:::client
    Dns["Route 53<br/>www.shopstack.example"]:::edge
    Edge["CloudFront edge<br/>TLS · WAF · cache"]:::edge
    Fn["CloudFront Function<br/>SPA route rewrite"]:::compute
    Headers["Response headers policy<br/>HSTS · CSP · nosniff"]:::security
    Bucket["S3 bucket<br/>shopstack-prod-web<br/>private · Block Public Access"]:::storage
    Oac["Origin Access Control<br/>bucket policy allows only<br/>this distribution"]:::security
    Ci["CI pipeline<br/>build and upload"]:::compute
    Direct["Direct request<br/>to the S3 URL"]:::bad
    Browser -->|"1 · resolve"| Dns
    Browser -->|"2 · HTTPS GET /orders/123"| Edge
    Edge --> Fn
    Fn -->|"rewrite to /index.html"| Edge
    Edge -->|"3 · cache miss only"| Oac
    Oac --> Bucket
    Edge --> Headers
    Ci -->|"hashed assets, then index.html"| Bucket
    Direct -.->|"403 Access Denied"| Bucket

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

**Configuration notes**

* **Bucket**: private, versioned, SSE-KMS, Block Public Access on. The bucket policy grants `s3:GetObject` only to the CloudFront service principal, with the condition `AWS:SourceArn` set to this distribution's ARN.
* **SPA routing**: a lightweight **CloudFront Function** (viewer request) rewrites paths without a file extension (e.g. `/orders/123`) to `/index.html`, and the app's router takes over. This is cleaner than mapping 403/404 errors to `index.html`, which would also hide genuine missing assets.
* **Compression**: Brotli and gzip enabled. **HTTP/2 and HTTP/3** enabled on the distribution.
* **CloudFront Functions vs Lambda@Edge**: CloudFront Functions (sub-millisecond, JavaScript) handle header and URL tweaks. Lambda@Edge is reserved for heavier logic that needs network calls, and none is currently required.

---

## 3. Direct-to-S3 uploads with pre-signed URLs

Uploading a 2 MB photo *through* our API servers would waste their CPU, memory and bandwidth. It is like routing every parcel through head office instead of sending it straight to the warehouse. Instead, the API hands the client a **pre-signed URL**: a one-time, time-limited permission slip to put **one specific file** in **one specific place** in S3.

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant App as PicShare app
    end
    box rgb(255,237,213) Compute
        participant API as post-service
        participant RZ as image-resizer Lambda
    end
    box rgb(220,252,231) Data and storage
        participant UP as DynamoDB uploads and posts
        participant S3O as S3 media-originals
        participant S3D as S3 media-derived
    end
    App->>API: POST /v1/uploads with content_type image/jpeg and size_bytes 2100000
    API->>API: Validate type, size limit and user quota
    API->>UP: Put upload record with status PENDING and TTL
    API-->>App: upload_id, upload_url, expires_in 300
    rect rgb(204,251,241)
        App->>S3O: HTTP PUT bytes directly to the pre-signed URL
        S3O-->>App: 200 OK
    end
    App->>API: POST /v1/posts with upload_id and caption
    API-->>App: 202 Accepted with post_id and status PROCESSING
    S3O->>RZ: ObjectCreated event
    RZ->>RZ: Malware scan result checked, magic bytes verified
    RZ->>S3D: Write thumb 150, medium 640, large 1080
    RZ->>UP: Mark post READY with media keys
    Note over App,API: The app shows a local preview at once and swaps in CDN images when the post is READY
```

**Client responsibilities**

| Concern | Client behaviour |
|---|---|
| Compression | Resize on the device to at most 2,048 px on the long edge and re-encode before upload. This saves the user's data and our storage. |
| Progress and cancel | Show upload progress. Cancelling simply abandons the URL, and the `uploads` row expires by TTL. |
| Expiry | If 300 s pass before the upload starts (slow network), request a fresh URL. Never cache pre-signed URLs. |
| Retries | Retry the `PUT` up to 3 times with back-off. `PUT` to the same key is naturally idempotent. |
| Headers | Send exactly the `Content-Type` that was signed, otherwise S3 rejects the signature |
| ChatPulse | Same flow through `POST /v1/media/uploads`. The resulting `media_key` is then sent in `sendMessage`. Media is never sent inline over the WebSocket. |

---

## 4. Image delivery and responsive sizes

The `image-resizer` produces three renditions of every PicShare photo (from the canonical reference):

| Rendition | Long edge | Used for | Typical size |
|---|---|---|---|
| `thumb` | 150 px | Profile grids, notifications, search results | ~8 KB |
| `medium` | 640 px | Home feed on phones | ~70 KB |
| `large` | 1080 px | Full-screen post view, tablets, desktop feed | ~180 KB |

Derived objects are written under `posts/{post_id}/thumb.jpg`, `…/medium.jpg`, `…/large.jpg` and served from `img.picshare.example`. **A post's images never change** (an edit creates a new post version), so they are cached as immutable for a year.

On the web, the browser picks the right file itself:

```html
<img
  src="https://img.picshare.example/posts/01JEXAMPLEPOST/medium.jpg"
  srcset="https://img.picshare.example/posts/01JEXAMPLEPOST/thumb.jpg 150w,
          https://img.picshare.example/posts/01JEXAMPLEPOST/medium.jpg 640w,
          https://img.picshare.example/posts/01JEXAMPLEPOST/large.jpg 1080w"
  sizes="(max-width: 700px) 100vw, 640px"
  width="640" height="640"
  loading="lazy" decoding="async"
  alt="Sunset over the harbour, posted by @asha">
```

* `width`/`height` reserve space, so the feed does not jump while images load.
* `loading="lazy"` downloads off-screen images only as the user scrolls.
* The mobile apps request `medium` on phones and `large` on tablets. They keep an on-device cache keyed by URL, which is safe because the URLs are immutable.
* **ShopStack** product images follow the same pattern from `img.shopstack.example`.

---

## 5. WebSocket client lifecycle (ChatPulse)

A WebSocket is like an **open phone line** between the app and the server: once connected, either side can speak at any moment. Phone lines drop, though. Users go into lifts, switch from Wi-Fi to mobile data, and lock their screens. So the client is built around **reconnecting gracefully** and **never losing or duplicating a message**.

```mermaid
stateDiagram-v2
    [*] --> Disconnected
    Disconnected --> Connecting: app opens or network returns
    Connecting --> Syncing: connect succeeded with valid JWT
    Connecting --> Backoff: connect failed
    Syncing --> Connected: GET /v1/sync done and outbox flushed
    Connected --> Connected: heartbeat every 5 min
    Connected --> Backoff: socket closed or heartbeat lost
    Connected --> Connecting: proactive reconnect before 2 h limit
    Backoff --> Connecting: wait with exponential back-off and jitter, max 30 s
    Connected --> Disconnected: user signs out
    Backoff --> RefreshToken: close reason is auth expired
    RefreshToken --> Connecting: new access token

    classDef client fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef compute fill:#FDBA74,stroke:#C2410C,stroke-width:2px,color:#431407
    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    classDef security fill:#CBD5E1,stroke:#334155,stroke-width:2px,color:#0F172A
    classDef messaging fill:#F9A8D4,stroke:#BE185D,stroke-width:2px,color:#500724
    class Disconnected client
    class Connecting compute
    class Syncing messaging
    class Connected good
    class Backoff bad
    class RefreshToken security
```

| Concern | Behaviour |
|---|---|
| **Connect** | `wss://ws.chatpulse.example?token=<access JWT>`. `$connect` validates the JWT and stores the `connection_id` → `user_id` mapping. |
| **Heartbeat** | API Gateway closes idle connections after **10 minutes**. Every **5 minutes** of silence, the client sends a tiny `{"action":"ping"}` frame. It is answered by API Gateway's catch-all `$default` route, which carries no business logic and so is not listed in the canonical route table. A missing reply within 10 s is treated as a dead connection. |
| **Maximum duration** | Connections last at most **2 hours**. The client reconnects proactively at about 1 h 55 min, during a quiet moment. |
| **Reconnect with back-off + jitter** | `delay = random(0, min(30 s, 1 s × 2^attempt))`. Jitter matters: after a regional blip, 3 M clients must **not** all reconnect in the same second. |
| **Catch-up sync** | After every (re)connect: `GET /v1/sync?since=<last_message_id>` to pull anything that arrived while offline (from `pending_deliveries`). |
| **Offline outbox** | Messages composed while offline are saved on the device with a client-generated **ULID `client_msg_id`** and shown as "sending". They are sent in order once connected. The server de-duplicates on `client_msg_id`, so a resend after a timeout is safe. |
| **De-duplication** | Incoming messages are stored locally keyed by **`message_id`**. A message delivered twice (live, then again in sync) is simply ignored the second time. |
| **Ordering** | The conversation view sorts by `message_id` (ULID, time-ordered), not by arrival time |
| **Acknowledgements** | The client sends `ack` with `DELIVERED` when a message is stored on the device, and `READ` when it is on screen. These drive the tick marks. |
| **Token expiry** | If the server closes with an authentication reason, the client refreshes the access token through Cognito and reconnects |
| **Background (mobile)** | The socket is closed when the app is backgrounded. Offline messages arrive as **push notifications** (SNS mobile push) and are synced on resume. |

---

## 6. Caching headers

`Cache-Control` tells browsers and CloudFront how long they may reuse a response. Getting it right is the difference between a fast, cheap site and one that is either slow or out of date.

| Asset / response | `Cache-Control` | Why |
|---|---|---|
| `index.html` (all web apps) | `no-cache` | Always revalidate. It points at the latest hashed assets, and an `ETag` makes revalidation cheap. |
| Hashed JS/CSS/fonts (`app.3f9c2a1b.js`) | `public, max-age=31536000, immutable` | The file name changes whenever the content does, so the cache can keep it forever |
| PicShare derived images, ShopStack product images | `public, max-age=31536000, immutable` | Keys are never reused |
| PicShare avatars `avatars/{user_id}/{version}.jpg` | `public, max-age=31536000, immutable` | The version in the key changes on update |
| LinkLite `302` redirect | `no-store` | Every click must reach the backend to be counted (ADR-006) |
| LinkLite `301` redirect (owner opt-in) | `public, max-age=86400` | Served from the edge and browser for a day, trading exact analytics for speed |
| ShopStack `GET /v1/products/{id}` | `public, max-age=60, stale-while-revalidate=30` | Public, popular and changes rarely. A minute of staleness is acceptable. |
| ShopStack `GET /v1/products/search` | `public, max-age=30` | Same query from many users. Short TTL keeps stock flags fresh. |
| Feed, cart, orders, chat history, any authenticated API | `private, no-store` | Personal data must never be stored in a shared cache |
| API errors (`4xx`/`5xx`) | `no-store` (CloudFront error caching TTL 5 s) | Don't let a temporary error stick |

---

## 7. Cache invalidation and versioned assets

> There are only a few hard problems in computing, and cache invalidation is one of them. The trick is to **design so that you rarely need to invalidate at all**.

**For static assets: version the file names.**

1. The build tool names each file after a hash of its content: `app.3f9c2a1b.js`.
2. Deploy order: **upload new hashed assets first**, then upload the new `index.html`. A user who loads the old `index.html` mid-deploy still finds the old assets, which have not been deleted.
3. Invalidate **only `/index.html`** after the upload. Avoid wildcard (`/*`) invalidations: they are slow, and beyond the monthly free allowance they cost money.
4. Old assets are deleted by an S3 lifecycle rule after 30 days.

**For data: short TTLs plus targeted purges.**

* When a product changes, `catalog-service` emits `catalog.product_updated` on `shopstack-bus`. The cache-invalidator Lambda deletes the Redis key and requests a CloudFront invalidation for `/v1/products/{product_id}`. Even if the purge fails, the 60-second TTL caps staleness.
* PicShare and ShopStack images never need invalidation, because their keys are immutable. Deleting a photo removes the object and its references, and the edge copy expires.

---

## 8. Performance budget

| Metric | Budget | How we stay within it |
|---|---|---|
| Largest Contentful Paint (LCP) | < 2.5 s at p75 on mid-range phones | CDN, preloaded hero image, responsive images |
| Interaction to Next Paint (INP) | < 200 ms at p75 | Small bundles, no long tasks on the main thread |
| Cumulative Layout Shift (CLS) | < 0.1 | Fixed `width`/`height` on images and skeleton placeholders |
| Initial JavaScript | < 200 KB compressed | Code splitting per route, tree shaking |
| Time to first feed item (PicShare app) | < 1 s on 4G | `medium` renditions, cached first feed page, API p95 ≤ 300 ms |

Real-user metrics are collected with **CloudWatch RUM** and shown next to the API SLOs on each product's dashboard.

---

## 9. Edge security headers

A CloudFront **response headers policy** adds these headers to every web response:

| Header | Value | Protects against |
|---|---|---|
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` | Downgrade to HTTP, cookie theft |
| `Content-Security-Policy` | `default-src 'self'; img-src 'self' https://img.picshare.example https://img.shopstack.example data:; connect-src 'self' https://api.*.example wss://ws.chatpulse.example; frame-ancestors 'none'; object-src 'none'; base-uri 'self'` *(per product; ShopStack adds the payment provider's script and frame origins)* | Cross-site scripting, data injection, clickjacking |
| `X-Content-Type-Options` | `nosniff` | MIME-type confusion |
| `X-Frame-Options` | `DENY` | Clickjacking (older browsers) |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Leaking full URLs to other sites |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` (PicShare web allows `camera=(self)`) | Unwanted access to device features |

**CORS** on each API allows only its own web origin (e.g. `https://www.shopstack.example`), the methods it actually uses, and the `Authorization` and `Idempotency-Key` headers. Credentials are sent as Bearer tokens, not cookies, which removes most CSRF risk.

---

## 10. Design system for this package

Every diagram in this repository, along with the PDF and the slide deck, uses one visual language. **A colour always means the same kind of component**, so a reader can understand a diagram's shape at a glance before reading a single label.

### 10.1 Component colour legend

```mermaid
flowchart LR
    subgraph Legend["Component colour legend"]
        direction LR
        LClient["client<br/>users · browsers · apps"]:::client
        LEdge["edge<br/>Route 53 · CloudFront<br/>WAF · API Gateway"]:::edge
        LNetwork["network<br/>ALB · NLB · NAT<br/>VPC endpoints"]:::network
        LCompute["compute<br/>EC2 · ECS · Fargate<br/>Lambda"]:::compute
        LData["data<br/>RDS · DynamoDB<br/>OpenSearch"]:::data
        LCache["cache<br/>ElastiCache<br/>Redis · Memcached"]:::cache
        LStorage["storage<br/>S3 · EBS · EFS"]:::storage
        LMessaging["messaging<br/>SQS · SNS<br/>EventBridge"]:::messaging
        LSecurity["security<br/>IAM · KMS · Cognito<br/>Secrets Manager · ACM"]:::security
        LObserve["observe<br/>CloudWatch · X-Ray<br/>OpenTelemetry"]:::observe
        LExternal["external<br/>payment provider<br/>email · push"]:::external
        LGood["good<br/>do this"]:::good
        LBad["bad<br/>avoid this"]:::bad
    end
    subgraph Arrows["Arrow conventions"]
        direction LR
        ASrc["Caller"]:::compute -->|"solid = synchronous request"| ADst["Callee"]:::compute
        BSrc["Producer"]:::compute -.->|"dashed = asynchronous or replication"| BDst["Consumer"]:::messaging
        CSrc["Entry"]:::edge ==>|"thick = hot path or primary route"| CDst["Service"]:::compute
    end

    style Legend fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style Arrows fill:#F8FAFC,stroke:#334155,stroke-width:2px,stroke-dasharray:6 4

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

| Class | Fill | Stroke | Text | Used for |
|---|---|---|---|---|
| `client` | `#FCD34D` | `#B45309` | `#451A03` | Users, browsers, mobile apps |
| `edge` | `#C4B5FD` | `#6D28D9` | `#2E1065` | Route 53, CloudFront, WAF, Shield, API Gateway |
| `network` | `#93C5FD` | `#1D4ED8` | `#172554` | ALB, NLB, GWLB, NAT gateway, VPC endpoints |
| `compute` | `#FDBA74` | `#C2410C` | `#431407` | EC2, ECS/EKS/Fargate services, Lambda |
| `data` | `#86EFAC` | `#15803D` | `#052E16` | RDS, DynamoDB, OpenSearch |
| `cache` | `#FCA5A5` | `#B91C1C` | `#450A0A` | ElastiCache (Redis / Memcached) |
| `storage` | `#5EEAD4` | `#0F766E` | `#042F2E` | S3, EBS, EFS |
| `messaging` | `#F9A8D4` | `#BE185D` | `#500724` | SQS, SNS, EventBridge |
| `security` | `#CBD5E1` | `#334155` | `#0F172A` | IAM, KMS, Secrets Manager, Cognito, ACM |
| `observe` | `#67E8F9` | `#0E7490` | `#083344` | CloudWatch, X-Ray, OpenTelemetry |
| `external` | `#E5E7EB` (dashed) | `#6B7280` | `#111827` | Third parties |
| `good` / `bad` | `#BEF264` / `#FDA4AF` | `#4D7C0F` / `#BE123C` | `#1A2E05` / `#4C0519` | "Do this" vs "avoid this" |

**Zones (subgraphs):** public subnets in a green dashed frame (`#ECFDF5`), private-app subnets in blue dashed (`#EFF6FF`), isolated-data subnets in orange dashed (`#FFF7ED`), and the AWS account or VPC boundary in solid violet (`#FAF5FF`).

**Sequence diagrams:** numbered steps (`autonumber`) and coloured participant groups: client `rgb(254,243,199)`, edge `rgb(237,233,254)`, compute `rgb(255,237,213)`, data `rgb(220,252,231)`, messaging `rgb(252,231,243)`, external `rgb(243,244,246)`. Shaded `rect` blocks highlight the critical phase.

### 10.2 Brand tokens (PDF and slide deck)

| Token | Hex | Role |
|---|---|---|
| `ink` | `#1E1B4B` | Dark backgrounds, headings |
| `violet` | `#7C3AED` | Primary accent |
| `teal` | `#0D9488` | Secondary accent |
| `amber` | `#F59E0B` | Highlights, call-outs |
| `coral` | `#F43F5E` | Warnings, "avoid" |
| `paper` | `#FFFFFF` | Content backgrounds |
| `mist` | `#F5F3FF` | Card tint |

**Usage rules:** `ink` dominates title and section pages. Content pages are `paper` with `mist` cards. `violet` marks the one thing on a page that matters most. `amber` is for tips, and `coral` only for warnings, so a warning never gets lost among decoration. Text on coloured fills always uses the matching dark text colour from the legend, so contrast stays readable in print and in dark mode.

---

## Related documents

* [_canonical-reference.md](_canonical-reference.md): §11 Diagram style guide and brand tokens
* [09 · Networking and traffic routing](09-networking-and-traffic-routing.md): CloudFront distributions and cache policies
* [11 · Security architecture](11-security-architecture.md): pre-signed URL constraints, WAF, data protection
* [08 · Sequence diagrams](08-sequence-diagrams.md): upload, chat and checkout flows end to end
* [14 · Non-functional requirements](14-non-functional-requirements.md): latency and availability targets
