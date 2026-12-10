# Data Flow Diagrams

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

A data flow diagram (DFD) answers one question: **"Where does the data go?"** It deliberately ignores servers, networks and timing, and shows only *who* sends data, *which process* transforms it, and *where* it is stored. That makes DFDs the best tool for spotting missing validation, unprotected stores and privacy risks before any code is written.

---

## Table of contents

1. [How to read these diagrams](#1-how-to-read-these-diagrams)
2. [Level 0 — context diagram](#2-level-0--context-diagram)
3. [Level 1 — LinkLite](#3-level-1--linklite)
4. [Level 1 — PicShare](#4-level-1--picshare)
5. [Level 1 — ChatPulse](#5-level-1--chatpulse)
6. [Level 1 — ShopStack](#6-level-1--shopstack)
7. [Level 2 — LinkLite redirect and click analytics](#7-level-2--linklite-redirect-and-click-analytics)
8. [Level 2 — PicShare upload and image processing](#8-level-2--picshare-upload-and-image-processing)
9. [Level 2 — ChatPulse message delivery](#9-level-2--chatpulse-message-delivery)
10. [Level 2 — ShopStack order placement and payment](#10-level-2--shopstack-order-placement-and-payment)
11. [Trust boundaries and data classification](#11-trust-boundaries-and-data-classification)
12. [Related documents](#related-documents)

---

## 1. How to read these diagrams

| Symbol | Shape in the diagrams | Colour | Meaning |
|---|---|---|---|
| External entity | Rectangle | 🟨 amber (people) / ⬛ grey dashed (third parties) | Someone or something outside our system that sends or receives data |
| Process | Rounded box, numbered (`1.2`, `4.4.3`) | 🟧 orange | Something that transforms data |
| Data store | Cylinder, labelled `D1`, `D2` … | 🟩 green (database), 🟥 red (cache), 🩵 teal (S3) | Where data rests |
| Queue / topic | Cylinder labelled `Q1` … | 🩷 pink | Data at rest *in transit* — waiting to be processed |
| Data flow | Labelled arrow | — | The data that moves, named as a noun ("long URL", "click event") |

**Levels:** Level 0 shows the whole platform as one bubble. Level 1 opens each product into its main processes. Level 2 opens the most complex process into individual steps. Process numbers carry down the levels, so `1.2.3` is step 3 inside process `1.2`.

---

## 2. Level 0 — context diagram

The entire platform is one process; everything around it is outside our control.

```mermaid
flowchart LR
    Creator["Link creator"]
    Visitor["Link visitor"]
    Member["PicShare member"]
    Chatter["ChatPulse user"]
    Shopper["Shopper"]
    Pay["Payment provider"]
    Mail["Email service"]
    Push["Mobile push service<br/>APNs and FCM"]
    Ops["Operations team"]

    Platform(("0<br/>Reference platform<br/>LinkLite, PicShare,<br/>ChatPulse, ShopStack"))

    Creator -->|"long URL, alias"| Platform
    Platform -->|"short URL, click stats"| Creator
    Visitor -->|"short code"| Platform
    Platform -->|"redirect"| Visitor
    Member -->|"photos, captions, follows, likes"| Platform
    Platform -->|"feed, images, profiles"| Member
    Chatter -->|"messages, media, acks"| Platform
    Platform -->|"messages, receipts, presence"| Chatter
    Shopper -->|"search, cart, order, payment token"| Platform
    Platform -->|"results, order status"| Shopper
    Platform -->|"charge request"| Pay
    Pay -->|"signed payment result"| Platform
    Platform -->|"order emails"| Mail
    Platform -->|"push notifications"| Push
    Platform -->|"metrics, logs, alarms"| Ops

    class Creator,Visitor,Member,Chatter,Shopper client
    class Pay,Mail,Push external
    class Ops observe
    class Platform compute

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

**In plain English:** five kinds of people use the platform, three outside companies help it (payments, email, push notifications), and the operations team watches it. The only data that leaves our boundary is a charge request, an email, a push message and telemetry — which tells security reviewers exactly where to look.

---

## 3. Level 1 — LinkLite

```mermaid
flowchart LR
    Creator["Link creator"]
    Visitor["Link visitor"]

    P11("1.1<br/>Create link")
    P12("1.2<br/>Resolve and redirect")
    P13("1.3<br/>Aggregate clicks")
    P14("1.4<br/>Report stats")
    P15("1.5<br/>Manage links")

    D1[("D1 links<br/>DynamoDB")]
    D2[("D2 id_ranges<br/>DynamoDB")]
    D3[("D3 link_daily_stats<br/>DynamoDB")]
    D4[("D4 link cache<br/>Redis")]
    Q1[("Q1 linklite-click-events<br/>SQS")]

    Creator -->|"long URL, alias, expiry"| P11
    P11 <-->|"reserve block of 1000 ids"| D2
    P11 -->|"new mapping"| D1
    P11 -->|"short URL"| Creator

    Visitor -->|"short code"| P12
    P12 <-->|"cached mapping"| D4
    D1 -->|"mapping on cache miss"| P12
    P12 -->|"302 or 301 redirect"| Visitor
    P12 -->|"click event"| Q1
    Q1 -->|"batch of click events"| P13
    P13 -->|"daily counters"| D3

    Creator -->|"stats request"| P14
    D3 -->|"daily rows"| P14
    P14 -->|"click report"| Creator

    Creator -->|"list or disable"| P15
    P15 <-->|"link records"| D1
    P15 -->|"invalidate"| D4

    class Creator,Visitor client
    class P11,P12,P13,P14,P15 compute
    class D1,D2,D3 data
    class D4 cache
    class Q1 messaging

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

**In plain English:** creating a link (1.1) and following a link (1.2) touch completely different amounts of traffic — roughly 1 create for every 100 redirects — so they are separate processes that can scale separately. Notice that the redirect never *waits* for analytics: it drops a click event into a queue (Q1) and moves on; process 1.3 counts clicks in the background.

---

## 4. Level 1 — PicShare

```mermaid
flowchart LR
    Member["PicShare member"]

    P21("2.1<br/>Issue upload ticket")
    P22("2.2<br/>Process image")
    P23("2.3<br/>Publish post")
    P24("2.4<br/>Fan out post")
    P25("2.5<br/>Build feed")
    P26("2.6<br/>Manage social graph")
    P27("2.7<br/>Like and comment")

    D1[("D1 uploads")]
    D2[("D2 posts")]
    D3[("D3 feed_items")]
    D4[("D4 likes and comments")]
    D5[("D5 users and follows<br/>RDS")]
    S1[("S1 originals bucket")]
    S2[("S2 derived bucket")]
    C1[("C1 feed cache<br/>Redis")]
    Q1[("Q1 post events<br/>SNS to SQS")]

    Member -->|"type and size"| P21
    P21 -->|"upload ticket"| D1
    P21 -->|"pre-signed URL"| Member
    Member -->|"photo bytes, direct"| S1
    S1 -->|"object-created event"| P22
    P22 -->|"thumb, medium, large"| S2
    P22 -->|"processed media keys"| D1
    Member -->|"upload id, caption"| P23
    D1 -->|"upload status, media"| P23
    P23 -->|"post record"| D2
    P23 -->|"post.ready"| Q1
    Q1 -->|"post.ready"| P24
    D5 -->|"follower list"| P24
    P24 -->|"feed entries"| D3
    Member -->|"feed request"| P25
    D3 -->|"pushed entries"| P25
    D2 -->|"posts and celebrity posts"| P25
    P25 <-->|"feed page"| C1
    P25 -->|"feed page"| Member
    S2 -->|"images via CloudFront"| Member
    Member -->|"follow, unfollow"| P26
    P26 <-->|"follow edges, counters"| D5
    Member -->|"like, comment"| P27
    P27 -->|"likes, comments, counters"| D4

    class Member client
    class P21,P22,P23,P24,P25,P26,P27 compute
    class D1,D2,D3,D4,D5 data
    class S1,S2 storage
    class C1 cache
    class Q1 messaging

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

**In plain English:** the photo itself never passes through our servers — the member's phone sends it **straight to S3** using a one-time pre-signed URL. Our servers only handle small JSON messages, which is why the API tier stays small even with millions of uploads a day. The heavy lifting (resizing, fan-out) happens in background processes 2.2 and 2.4.

---

## 5. Level 1 — ChatPulse

```mermaid
flowchart LR
    Sender["Sender"]
    Recipient["Recipient"]
    Push["Mobile push service"]

    P31("3.1<br/>Authenticate and connect")
    P32("3.2<br/>Accept message")
    P33("3.3<br/>Deliver to online devices")
    P34("3.4<br/>Queue offline and notify")
    P35("3.5<br/>Sync on reconnect")
    P36("3.6<br/>Presence and typing")
    P37("3.7<br/>Media upload")

    D1[("D1 connections")]
    D2[("D2 messages")]
    D3[("D3 conversations<br/>and members")]
    D4[("D4 pending_deliveries")]
    C1[("C1 presence<br/>Redis")]
    S1[("S1 chat media<br/>S3")]
    Q1[("Q1 chatpulse-offline-push<br/>SQS")]

    Sender -->|"token"| P31
    Recipient -->|"token"| P31
    P31 -->|"connection record"| D1
    Sender -->|"message frame"| P32
    D3 -->|"membership"| P32
    P32 -->|"stored message"| D2
    P32 -->|"ack SENT"| Sender
    P32 -->|"message to deliver"| P33
    D1 -->|"live connections"| P33
    P33 -->|"message.new"| Recipient
    P33 -->|"recipient offline"| P34
    P34 -->|"pending item"| D4
    P34 -->|"push job"| Q1
    Q1 -->|"push job"| Push
    Push -->|"notification"| Recipient
    Recipient -->|"sync request"| P35
    D4 -->|"undelivered ids"| P35
    D2 -->|"message bodies"| P35
    P35 -->|"missed messages"| Recipient
    Sender -->|"typing, heartbeat"| P36
    P36 <-->|"presence keys"| C1
    P36 -->|"typing indicator"| Recipient
    Sender -->|"file request"| P37
    P37 -->|"pre-signed URL"| Sender
    Sender -->|"file bytes, direct"| S1

    class Sender,Recipient client
    class Push external
    class P31,P32,P33,P34,P35,P36,P37 compute
    class D1,D2,D3,D4 data
    class C1 cache
    class S1 storage
    class Q1 messaging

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

**In plain English:** a message is always **saved first** (D2) and only then delivered. If the recipient is online it goes straight down their open WebSocket (3.3); if not, it waits in D4 and a push notification nudges them (3.4). When they reconnect, process 3.5 hands over everything they missed. Typing indicators (3.6) are deliberately *not* stored anywhere permanent.

---

## 6. Level 1 — ShopStack

```mermaid
flowchart LR
    Shopper["Shopper"]
    Pay["Payment provider"]
    Mail["Email service"]

    P41("4.1<br/>Search products")
    P42("4.2<br/>Browse catalog")
    P43("4.3<br/>Manage cart")
    P44("4.4<br/>Place order")
    P45("4.5<br/>Reserve inventory")
    P46("4.6<br/>Process payment")
    P47("4.7<br/>Notify customer")
    P48("4.8<br/>Recommend")
    P49("4.9<br/>Index catalog")

    D1[("D1 products index<br/>OpenSearch")]
    D2[("D2 catalog<br/>RDS")]
    D3[("D3 carts<br/>DynamoDB")]
    D4[("D4 orders and outbox<br/>RDS")]
    D5[("D5 inventory<br/>RDS")]
    D6[("D6 payments<br/>RDS")]
    C1[("C1 product cache<br/>Redis")]
    M1[("M1 recommendation model<br/>SageMaker")]
    Q1[("Q1 order events<br/>SNS to SQS")]

    Shopper -->|"query, filters"| P41
    D1 -->|"matches, facets"| P41
    P41 -->|"results"| Shopper
    Shopper -->|"product id"| P42
    P42 <-->|"product page"| C1
    D2 -->|"product, skus, images"| P42
    P42 -->|"product details"| Shopper
    Shopper -->|"sku, qty"| P43
    P43 <-->|"cart lines"| D3
    Shopper -->|"address, payment token, idempotency key"| P44
    D3 -->|"cart lines"| P44
    P44 -->|"order PENDING plus outbox row"| D4
    D4 -->|"order.placed via relay"| Q1
    Q1 -->|"order.placed"| P45
    P45 <-->|"atomic reservation"| D5
    P45 -->|"inventory.reserved"| Q1
    Q1 -->|"order.placed, inventory.reserved"| P46
    P46 -->|"charge request"| Pay
    Pay -->|"signed webhook"| P46
    P46 -->|"payment attempt"| D6
    P46 -->|"payment.succeeded"| Q1
    Q1 -->|"payment result"| P44
    P44 -->|"order CONFIRMED"| D4
    Q1 -->|"order.confirmed"| P47
    P47 -->|"confirmation email"| Mail
    D2 -->|"catalog.product_updated"| P49
    D5 -->|"stock changes"| P49
    P49 -->|"search documents"| D1
    Shopper -->|"context"| P48
    M1 -->|"scores"| P48
    P48 -->|"recommended products"| Shopper

    class Shopper client
    class Pay,Mail external
    class P41,P42,P43,P44,P45,P46,P47,P48,P49 compute
    class D1,D2,D3,D4,D5,D6,M1 data
    class C1 cache
    class Q1 messaging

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

**In plain English:** reading (search, browse) and buying (order, inventory, payment) are separate worlds. Reading is served from fast copies — the OpenSearch index and the Redis cache. Buying goes through the "source of truth" databases and talks to other processes **only through events** on Q1, so a slow payment provider can never freeze the product pages.

---

## 7. Level 2 — LinkLite redirect and click analytics

Opens processes **1.2** and **1.3**.

```mermaid
flowchart LR
    Visitor["Link visitor"]

    P121("1.2.1<br/>Parse and validate code")
    P122("1.2.2<br/>Read cache")
    P123("1.2.3<br/>Read links table")
    P124("1.2.4<br/>Check active and expiry")
    P125("1.2.5<br/>Build redirect")
    P126("1.2.6<br/>Emit click event")
    P131("1.3.1<br/>Receive batch")
    P132("1.3.2<br/>Sum by code, day,<br/>country, referrer")
    P133("1.3.3<br/>Upsert counters")

    D1[("D1 links")]
    D3[("D3 link_daily_stats")]
    D4[("D4 link cache")]
    Q1[("Q1 click events")]
    Q2[("Q2 click events DLQ")]

    Visitor -->|"GET short code"| P121
    P121 -->|"invalid format: 404"| Visitor
    P121 -->|"valid code"| P122
    D4 -->|"hit: long URL, type"| P122
    P122 -->|"hit"| P125
    P122 -->|"miss"| P123
    D1 -->|"link item"| P123
    P123 -->|"item or not found"| P124
    P124 -->|"mapping with TTL and jitter,<br/>or 5 min negative entry"| D4
    P124 -->|"active link"| P125
    P124 -->|"unknown 404, expired 410"| Visitor
    P125 -->|"Location header"| Visitor
    P125 -->|"code, time, country, referrer"| P126
    P126 -->|"link.clicked"| Q1
    Q1 -->|"up to 10 messages"| P131
    P131 --> P132
    P132 -->|"ADD clicks n"| P133
    P133 -->|"counters"| D3
    Q1 -->|"after 5 failed receives"| Q2

    class Visitor client
    class P121,P122,P123,P124,P125,P126,P131,P132,P133 compute
    class D1,D3 data
    class D4 cache
    class Q1,Q2 messaging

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

| Step | What happens | Why |
|---|---|---|
| 1.2.1 | Reject codes that do not match `^[A-Za-z0-9_-]{4,30}$` | Bots scanning random paths never reach the database |
| 1.2.2 | `GET link:{code}` in Redis | ~95 % of redirects end here in under a millisecond |
| 1.2.3 | `GetItem` on `links` | Only on a cache miss |
| 1.2.4 | Check `is_active` and `expires_at`; write the result back to the cache with TTL 24 h ± 10 % jitter, or a 5-minute **negative** entry for unknown codes | Jitter avoids thousands of keys expiring at the same moment; negative caching stops repeated misses for bogus codes |
| 1.2.5 | Build `302`/`301` with `Location` | Response returned immediately |
| 1.2.6 | Send `link.clicked` to SQS (fire-and-forget, batched by the SDK) | Analytics never slows the redirect |
| 1.3.1–1.3.3 | Aggregate a batch, then one `ADD clicks :n` per code per day | Turns 10,000 single writes into a handful — protects against hot partitions |

---

## 8. Level 2 — PicShare upload and image processing

Opens processes **2.1**, **2.2** and **2.3**.

```mermaid
flowchart LR
    Member["PicShare member"]

    P211("2.1.1<br/>Validate type and size")
    P212("2.1.2<br/>Create upload ticket")
    P213("2.1.3<br/>Sign POST policy")
    P221("2.2.1<br/>Receive object event")
    P222("2.2.2<br/>Verify real file type,<br/>strip GPS metadata")
    P223("2.2.3<br/>Resize to 150, 640,<br/>1080 px WebP")
    P224("2.2.4<br/>Record media keys")
    P231("2.3.1<br/>Claim upload,<br/>create post")
    P232("2.3.2<br/>Mark READY and publish")

    D1[("D1 uploads")]
    D2[("D2 posts")]
    S1[("S1 originals")]
    S2[("S2 derived")]
    Q1[("Q1 picshare-post-events")]
    Q2[("Q2 resize DLQ")]

    Member -->|"content type, size"| P211
    P211 -->|"413 or 415"| Member
    P211 --> P212
    P212 -->|"ticket PENDING, 24 h TTL"| D1
    P212 --> P213
    P213 -->|"URL plus signed fields"| Member
    Member -->|"photo bytes"| S1
    S1 -->|"ObjectCreated"| P221
    P221 --> P222
    P222 -->|"bad file: upload rejected"| D1
    P222 --> P223
    P223 -->|"three sizes"| S2
    P223 --> P224
    P224 -->|"status UPLOADED, media map"| D1
    P221 -->|"after 3 failed attempts"| Q2
    Member -->|"upload id, caption"| P231
    D1 -->|"ticket and media"| P231
    P231 -->|"post PROCESSING"| D2
    P224 -->|"post already claimed"| P232
    P231 -->|"media already ready"| P232
    P232 -->|"status READY, media"| D2
    P232 -->|"post.ready"| Q1

    class Member client
    class P211,P212,P213,P221,P222,P223,P224,P231,P232 compute
    class D1,D2 data
    class S1,S2 storage
    class Q1,Q2 messaging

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

**The "rendezvous" problem in plain English:** two things must both be true before a post is shown — the member has *created the post* and the resizer has *finished the images* — and they can finish in either order. Both processes write to the same `uploads` item (`post_id` from 2.3.1, `media` from 2.2.4). DynamoDB serialises writes to one item, so whichever process writes **second** sees the other's work and performs 2.3.2. The "mark READY" update is conditional on `status = PROCESSING`, so even if both try, the post is published exactly once.

---

## 9. Level 2 — ChatPulse message delivery

Opens processes **3.2**, **3.3** and **3.4**.

```mermaid
flowchart LR
    Sender["Sender device"]
    Recipient["Recipient device"]
    Push["Mobile push service"]

    P321("3.2.1<br/>Validate frame<br/>and membership")
    P322("3.2.2<br/>Store exactly once")
    P323("3.2.3<br/>Ack sender")
    P331("3.3.1<br/>Resolve recipients")
    P332("3.3.2<br/>Look up connections")
    P333("3.3.3<br/>Post to connection")
    P334("3.3.4<br/>Record receipt")
    P341("3.4.1<br/>Record pending delivery")
    P342("3.4.2<br/>Send push")

    D1[("D1 connections")]
    D2[("D2 messages")]
    D3[("D3 conversation_members")]
    D4[("D4 pending_deliveries")]
    Q1[("Q1 offline push queue")]

    Sender -->|"sendMessage frame"| P321
    D3 -->|"is member"| P321
    P321 -->|"error frame"| Sender
    P321 --> P322
    P322 -->|"message plus de-dupe marker"| D2
    P322 --> P323
    P323 -->|"message.ack SENT"| Sender
    P322 --> P331
    P331 --> P332
    D1 -->|"connection ids per user"| P332
    P332 -->|"online"| P333
    P333 -->|"message.new"| Recipient
    P333 -->|"stale connection deleted"| D1
    P332 -->|"offline or stale"| P341
    P341 -->|"pending item"| D4
    P341 -->|"push job"| Q1
    Q1 --> P342
    D3 -->|"muted flag"| P342
    P342 -->|"notification"| Push
    Push --> Recipient
    Recipient -->|"ack DELIVERED or READ"| P334
    P334 -->|"status"| D2
    P334 -->|"clear pending"| D4
    P334 -->|"message.status"| Sender

    class Sender,Recipient client
    class Push external
    class P321,P322,P323,P331,P332,P333,P334,P341,P342 compute
    class D1,D2,D3,D4 data
    class Q1 messaging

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

| Step | Key rule |
|---|---|
| 3.2.2 | `TransactWriteItems` writes the message **and** a `CMSG#{client_msg_id}` marker; a retried frame hits the marker and gets the original `message_id` back — no duplicates |
| 3.2.3 | The sender's single tick (`SENT`) means "safely stored", never "delivered" |
| 3.3.3 | `PostToConnection` returning `410 Gone` means the connection died without `$disconnect`; it is deleted and the recipient treated as offline |
| 3.4.2 | Push is skipped for muted conversations; the message still waits in D4 |
| 3.3.4 | `DELIVERED` clears D4; `READ` also moves `last_read_message_id` |

---

## 10. Level 2 — ShopStack order placement and payment

Opens processes **4.4**, **4.5** and **4.6**.

```mermaid
flowchart LR
    Shopper["Shopper"]
    Pay["Payment provider"]

    P441("4.4.1<br/>Check idempotency key")
    P442("4.4.2<br/>Price and validate items")
    P443("4.4.3<br/>Write order and outbox<br/>in one transaction")
    P444("4.4.4<br/>Relay outbox to SNS")
    P445("4.4.5<br/>Advance order state")
    P451("4.5.1<br/>Reserve stock atomically")
    P452("4.5.2<br/>Release expired holds")
    P461("4.6.1<br/>Create payment intent")
    P462("4.6.2<br/>Charge with idempotency key")
    P463("4.6.3<br/>Verify webhook signature")

    D2[("D2 catalog")]
    D3[("D3 carts")]
    D4[("D4 orders and outbox")]
    D5[("D5 inventory and<br/>reservations")]
    D6[("D6 payments")]
    Q1[("Q1 shopstack-order-events")]

    Shopper -->|"POST order plus key"| P441
    D4 -->|"existing key"| P441
    P441 -->|"replayed 202"| Shopper
    P441 --> P442
    D3 -->|"cart lines"| P442
    D2 -->|"current prices"| P442
    P442 -->|"409 PRICE_CHANGED"| Shopper
    P442 --> P443
    P443 -->|"order PENDING, outbox row"| D4
    P443 -->|"202 Accepted"| Shopper
    D4 -->|"unpublished rows"| P444
    P444 -->|"order.placed"| Q1
    Q1 -->|"order.placed"| P451
    P451 <-->|"conditional UPDATE, HELD row"| D5
    P451 -->|"inventory.reserved"| Q1
    Q1 -->|"order.placed"| P461
    P461 -->|"payment INITIATED"| D6
    Q1 -->|"inventory.reserved"| P462
    P462 -->|"charge request"| Pay
    Pay -->|"signed result"| P463
    P463 -->|"SUCCEEDED or FAILED"| D6
    P463 -->|"payment.succeeded or failed"| Q1
    Q1 -->|"inventory and payment events"| P445
    P445 -->|"PAYMENT_PROCESSING, CONFIRMED,<br/>PAYMENT_FAILED, CANCELLED"| D4
    P452 <-->|"HELD rows past expiry"| D5
    P452 -->|"inventory.released"| Q1

    class Shopper client
    class Pay external
    class P441,P442,P443,P444,P445,P451,P452,P461,P462,P463 compute
    class D2,D3,D4,D5,D6 data
    class Q1 messaging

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

**In plain English — "hold, then charge":** `order.placed` reaches both inventory and payment. Payment only *prepares* an intent (no money moves). The actual charge (4.6.2) waits for `inventory.reserved`, so we never take money for stock we could not hold. The order turns `CONFIRMED` only when a **signed** payment result arrives (4.6.3). If nothing succeeds within 15 minutes, 4.5.2 releases the stock and the order is cancelled.

Queue subscriptions behind Q1 (SNS filter policies on `shopstack-order-events`):

| SQS queue | Receives | Consumer |
|---|---|---|
| `shopstack-inventory-queue` | `order.placed`, `order.confirmed`, `order.cancelled`, `payment.failed` | `inventory-service` (reserve, commit, release) |
| `shopstack-payment-queue` | `order.placed`, `inventory.reserved`, `order.cancelled` | `payment-service` (intent, charge, refund/void) |
| `shopstack-order-updates-queue` | `inventory.reserved`, `inventory.released`, `payment.succeeded`, `payment.failed` | `order-service` (state transitions) |
| `shopstack-notification-queue` | `order.placed`, `order.confirmed`, `order.cancelled`, `payment.failed` | `notification-service` |
| `shopstack-analytics-queue` | all events | analytics loader |

---

## 11. Trust boundaries and data classification

| Data | Classification | Where it crosses a boundary | Protection |
|---|---|---|---|
| Passwords | Secret | Client → Cognito only | Never reaches our services (SRP / hosted UI) |
| Access tokens (JWT) | Secret | Client → edge → services | TLS, short lifetime, never logged |
| Card details | Restricted | Client → payment provider directly | Tokenised by the provider; we see only a token |
| Payment webhook | Integrity-critical | Provider → ShopStack | HMAC signature + timestamp + event de-duplication |
| Email, address | Personal (PII) | ShopStack and Cognito only | KMS encryption, masked in logs |
| Photos, chat media | Personal content | Client → S3 direct | Pre-signed, size/type-pinned policies; SSE-KMS; GPS stripped |
| Chat messages | Personal content | Client ↔ API Gateway ↔ DynamoDB | TLS, KMS at rest, member-only access |
| Click events | Low (pseudonymous) | Lambda → SQS | No IP addresses stored — only country |
| Telemetry | Internal | Services → CloudWatch / X-Ray | PII scrubbed by logging middleware |

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md) — processes, stores and events named here
- [04-data-architecture-and-erd.md](04-data-architecture-and-erd.md) — the stores (D1, D2 …) in detail
- [08-sequence-diagrams.md](08-sequence-diagrams.md) — the same flows with timing and actors
- [10-event-driven-and-messaging.md](10-event-driven-and-messaging.md) — queues, topics and DLQs
- [11-security-architecture.md](11-security-architecture.md) — threat model built on these trust boundaries
