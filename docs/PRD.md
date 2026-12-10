# Product Requirements Document (PRD) — Four Reference Products on AWS

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

---

## Contents

1. [Document control](#1-document-control)
2. [Purpose](#2-purpose)
3. [Problem statement](#3-problem-statement)
4. [Goals and non-goals](#4-goals-and-non-goals)
5. [Target users and personas](#5-target-users-and-personas)
6. [Product scope at a glance](#6-product-scope-at-a-glance)
7. [LinkLite — URL shortener](#7-linklite--url-shortener)
8. [PicShare — photo sharing](#8-picshare--photo-sharing)
9. [ChatPulse — real-time chat](#9-chatpulse--real-time-chat)
10. [ShopStack — e-commerce](#10-shopstack--e-commerce)
11. [Cross-cutting requirements](#11-cross-cutting-requirements)
12. [MVP scope — LinkLite first](#12-mvp-scope--linklite-first)
13. [Release plan and phases](#13-release-plan-and-phases)
14. [Dependencies](#14-dependencies)
15. [Risks and mitigations](#15-risks-and-mitigations)
16. [Open questions](#16-open-questions)
17. [Sign-off](#17-sign-off)

---

## 1. Document control

| Field | Value |
|---|---|
| Document owner | Solution architect (author of this package) |
| Products covered | LinkLite (LL), PicShare (PS), ChatPulse (CP), ShopStack (SS) |
| Priority scheme | **MoSCoW**: **M**ust have · **S**hould have · **C**ould have · **W**on't have (this release) |
| Requirement IDs | `FR-<code>-NN` functional, `NFR-<code>-NN` non-functional |
| Related | [01 Vision and scope](01-vision-and-scope.md) · [02 HLD](02-hld-high-level-design.md) · [14 NFRs](14-non-functional-requirements.md) |

---

## 2. Purpose

This PRD says **what** the four reference products must do and **how we will know they are successful**. It deliberately leaves **how** they are built to the HLD and LLD. Each requirement is written so that an engineer can test it and a non-engineer can understand it.

> [!NOTE]
> **Plain English:** a PRD is the "shopping list" for a product. It lists who the product is for, what problems it solves, which features must be there on day one, and which can wait.

---

## 3. Problem statement

Most people learn cloud architecture by memorising a list of services ("EC2 is a server, S3 stores files…"). That knowledge falls apart when they face a real design question, such as *"What happens when ten million people open the same page?"* or *"How do we stop two people buying the last item?"*

Four everyday products expose four different families of hard problems:

| Product | The hard problem it forces us to solve |
|---|---|
| LinkLite | Serving **a huge number of reads** quickly and cheaply, and generating **unique short IDs** without collisions |
| PicShare | Storing and delivering **large media files** worldwide, and building a **home feed** when some users have millions of followers |
| ChatPulse | Keeping **millions of live connections** open and delivering messages **instantly**, or later if the recipient is offline, without losing or duplicating them |
| ShopStack | Taking **money** safely, **never overselling** stock, and coordinating many services that can each fail independently |

---

## 4. Goals and non-goals

### 4.1 Goals

| ID | Goal | Measured by |
|---|---|---|
| G-1 | Each product meets its SLOs from the canonical reference | SLO dashboards, 30-day rolling window |
| G-2 | Every product scales **horizontally** to its stated peak with no redesign | Load tests at 1.5 × stated peak |
| G-3 | No single Availability Zone failure causes an outage | Game-day: terminate one AZ's capacity |
| G-4 | Every product recovers from a full-region failure within its RTO/RPO | Quarterly DR drill results |
| G-5 | Security by default: least privilege, encryption everywhere, no long-lived keys | Security Hub score, IAM Access Analyzer findings = 0 critical |
| G-6 | Cost stays proportional to usage (pay for what is used) | Monthly cost per 1,000 active users tracked in AWS Budgets |
| G-7 | LinkLite ships first as a working **MVP** that proves the platform | MVP acceptance criteria in §12 |

### 4.2 Non-goals

- Building native mobile apps. Clients are assumed to exist and use the documented APIs.
- Machine-learning research. ShopStack recommendations use a managed SageMaker endpoint; model quality is out of scope.
- End-to-end encrypted chat, voice or video calls (ChatPulse future roadmap).
- A multi-seller marketplace, tax engines or warehouse management for ShopStack.
- Multi-cloud or on-premises deployment.

---

## 5. Target users and personas

| Persona | Product | Who they are | Primary goal | Main pain point today |
|---|---|---|---|---|
| **Meera — campaign marketer** | LinkLite | Runs social and SMS campaigns | Short, trustworthy links with click counts | Long links break in SMS; no idea which channel worked |
| **Arjun — everyday creator** | PicShare | Posts a few photos a week for friends | Upload fast and see friends' posts in a smooth feed | Uploads fail on weak mobile networks; feeds load slowly |
| **Zoya — influencer** | PicShare | 2 million followers | Posts reach followers quickly and reliably | Big audiences make posting slow on poorly designed apps |
| **Kabir — family chatter** | ChatPulse | Chats with family and work groups all day | Messages arrive instantly and never get lost | Missed messages when the phone was offline |
| **Ananya — online shopper** | ShopStack | Buys a few times a month, often during sales | Find products fast and check out without surprises | Item "sold out" after paying; double charges on retry |
| **Dev — on-call engineer** | All | Operates the platform | Clear alerts, fast diagnosis, safe deployments | Noisy alerts, no tracing, risky big-bang releases |

---

## 6. Product scope at a glance

```mermaid
mindmap
  root((Four reference products))
    LinkLite
      Create short links
      Custom aliases
      Fast redirects
      Expiry and disable
      Click statistics
      Abuse protection
    PicShare
      Direct photo upload
      Auto resizing
      Follow and unfollow
      Home feed
      Likes and comments
      Profiles
    ChatPulse
      Live connections
      One to one and groups
      Offline delivery
      Receipts and presence
      Media sharing
      History and sync
    ShopStack
      Search and filters
      Product pages
      Cart
      Checkout and payment
      Inventory holds
      Order tracking
      Recommendations
```

---

## 7. LinkLite — URL shortener

### 7.1 Overview

LinkLite turns a long URL into a short link such as `https://lnk.example/aZ3kQ9x`. Opening the short link sends the visitor to the original address and records a click. It is the most **read-heavy** product: about **100 redirects for every new link**.

### 7.2 User stories and acceptance criteria

| ID | User story | Acceptance criteria |
|---|---|---|
| US-LL-01 | As **Meera**, I want to paste a long URL and get a short link, so I can share it in an SMS. | **Given** a valid `https` URL **When** I submit it **Then** I receive a 7-character short link within 300 ms (p99) **And** opening it redirects to my URL. |
| US-LL-02 | As Meera, I want a memorable custom alias, so my campaign link is recognisable. | **Given** the alias `diwali-sale` is free **When** I request it **Then** `https://lnk.example/diwali-sale` is created. **Given** it is already taken **Then** I get `409 ALIAS_TAKEN` and nothing is overwritten. |
| US-LL-03 | As Meera, I want links to stop working after the campaign ends. | **Given** a link with `expires_at` in the past **When** anyone opens it **Then** they get `410 Gone` and no redirect happens. |
| US-LL-04 | As Meera, I want daily click counts, so I can compare channels. | **Given** my link was clicked 120 times today **When** I open its stats **Then** I see 120 for today's date (data may lag by up to 60 s). |
| US-LL-05 | As a visitor, I want a link to open instantly. | **Given** any active short link **When** I open it **Then** the server responds with a redirect in ≤ 100 ms (p99). |
| US-LL-06 | As **Dev**, I want abusive creators throttled, so the service stays healthy. | **Given** a client exceeds its creation limit **When** it sends another request **Then** it gets `429 RATE_LIMITED` with a `Retry-After` header. |
| US-LL-07 | As a visitor, I want protection from dangerous links. | **Given** a URL with a non-http(s) scheme or a private/loopback host **When** someone tries to shorten it **Then** the request is rejected with `422 INVALID_URL`. |

### 7.3 Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-LL-01 | Create a short link from a long URL (`POST /v1/links`), returning `201` with `short_code` and `short_url`. | **Must** |
| FR-LL-02 | Validate URLs: `http`/`https` only, ≤ 2,048 characters, reject private, loopback and link-local hosts, reject domains on the block list. | **Must** |
| FR-LL-03 | Redirect `GET /{short_code}` with HTTP **302** by default; `404` for unknown codes; `410` for expired or disabled links. | **Must** |
| FR-LL-04 | Generated codes are 7 Base62 characters, unique, and not sequential or guessable. | **Must** |
| FR-LL-05 | Custom alias of 4–30 characters `[A-Za-z0-9_-]`, created only if not already taken. | **Must** |
| FR-LL-06 | Optional expiry time per link; expired links return `410`. | **Must** |
| FR-LL-07 | Count every redirect asynchronously and expose daily stats (`GET /v1/links/{code}/stats`). | **Must** |
| FR-LL-08 | Rate-limit link creation per user and per IP. | **Must** |
| FR-LL-09 | Break stats down by country and referrer. | Should |
| FR-LL-10 | List my links with cursor pagination (`GET /v1/links`). | Should |
| FR-LL-11 | Disable (soft-delete) a link; it then returns `410`. | Should |
| FR-LL-12 | Accounts via Cognito; link ownership tied to `owner_id`. | Should |
| FR-LL-13 | Per-link choice of permanent **301** redirects (owner opt-in). | Could |
| FR-LL-14 | QR-code generation for a short link. | Won't |
| FR-LL-15 | Changing the destination of an existing link. | Won't |

### 7.4 Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-LL-01 | Redirect success rate **≥ 99.95 %** (30-day rolling). |
| NFR-LL-02 | Redirect latency (server-side) **p99 ≤ 100 ms**. |
| NFR-LL-03 | Create-link latency **p99 ≤ 300 ms**. |
| NFR-LL-04 | Sustain **12,000 redirects/s** peak and 100 M stored links. |
| NFR-LL-05 | Multi-site active-active across Mumbai and Singapore: **RTO ≤ 5 min, RPO ≤ 1 min**. |

### 7.5 Success metrics

| KPI | Target |
|---|---|
| Cache hit ratio on redirects | ≥ 90 % |
| Links created per day | 1 M within 6 months of launch |
| Abuse links caught before first click | ≥ 95 % of later-reported abuse |
| Weekly active link creators | Growth ≥ 5 % week over week in the first quarter |

---

## 8. PicShare — photo sharing

### 8.1 Overview

PicShare lets people upload photos, follow each other and scroll a home feed. Photos go **straight from the phone to S3** using a pre-signed URL. They are resized automatically and served worldwide through CloudFront. The feed uses a **hybrid** strategy: posts from normal accounts are pushed into followers' feeds, while posts from accounts with more than **100,000 followers** are pulled in when the feed is read.

### 8.2 User stories and acceptance criteria

| ID | User story | Acceptance criteria |
|---|---|---|
| US-PS-01 | As **Arjun**, I want to upload a photo even on a weak network. | **Given** a JPEG ≤ 20 MB **When** I upload it **Then** it goes directly to storage using a pre-signed URL valid for 15 minutes **And** my app never receives AWS credentials. |
| US-PS-02 | As Arjun, I want my post to appear in my friends' feeds quickly. | **Given** I publish a post **When** processing finishes **Then** it is visible in followers' feeds within **10 s (p95)**. |
| US-PS-03 | As Arjun, I want my feed to load fast and scroll smoothly. | **Given** I open the app **When** the feed loads **Then** the first 20 posts arrive in ≤ 300 ms (p95) **And** scrolling fetches the next page using a cursor. |
| US-PS-04 | As **Zoya**, I want my posts to reach millions of followers without delays. | **Given** I have 2 M followers **When** I post **Then** my followers see the post on their next feed load **And** posting does not trigger millions of writes. |
| US-PS-05 | As Arjun, I want to like a post once, even if I tap twice. | **Given** I already liked a post **When** I tap like again **Then** the like count does not change. |
| US-PS-06 | As Arjun, I want to delete a post. | **Given** I delete my post **When** anyone loads their feed after 60 s **Then** the post no longer appears. |

### 8.3 Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-PS-01 | Sign up and sign in (Cognito); JWT on every API call. | **Must** |
| FR-PS-02 | Request a pre-signed upload URL (`POST /v1/uploads`) for JPEG, PNG, HEIC or WebP up to 20 MB. | **Must** |
| FR-PS-03 | Automatically generate thumb (150 px), medium (640 px) and large (1080 px) versions. | **Must** |
| FR-PS-04 | Create a post with a caption up to 2,200 characters (`POST /v1/posts` → `202 PROCESSING`). | **Must** |
| FR-PS-05 | Follow and unfollow users (idempotent `PUT`/`DELETE`). | **Must** |
| FR-PS-06 | Home feed in reverse-chronological order, 20 items per page, cursor pagination. | **Must** |
| FR-PS-07 | Hybrid fan-out: push for authors with ≤ 100,000 followers, pull for larger authors; invisible to users. | **Must** |
| FR-PS-08 | Like and unlike (idempotent). | **Must** |
| FR-PS-09 | Profile page with the user's posts. | **Must** |
| FR-PS-10 | Comments: add and list. | Should |
| FR-PS-11 | Delete own post; it disappears from feeds within 60 s. | Should |
| FR-PS-12 | Notifications for new followers, likes and comments. | Could |
| FR-PS-13 | Ranked (algorithmic) feed. | Won't |
| FR-PS-14 | Video posts and stories. | Won't |

### 8.4 Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-PS-01 | Feed API latency **p95 ≤ 300 ms**. |
| NFR-PS-02 | Upload-to-visible **p95 ≤ 10 s**. |
| NFR-PS-03 | API availability **≥ 99.9 %**. |
| NFR-PS-04 | Sustain **10,000 feed requests/s** and **300 uploads/s** peak. |
| NFR-PS-05 | Pilot-light DR: **RTO ≤ 2 h, RPO ≤ 15 min**. |

### 8.5 Success metrics

| KPI | Target |
|---|---|
| Upload success rate | ≥ 99.5 % |
| Day-7 retention of new users | ≥ 35 % |
| Images served from CDN cache | ≥ 95 % of image requests |
| Median feed sessions per DAU | ≥ 3 per day |

---

## 9. ChatPulse — real-time chat

### 9.1 Overview

ChatPulse keeps a **WebSocket** connection open between the app and the server, so messages flow both ways instantly. Every message is **stored before it is acknowledged**. Online recipients get it immediately. Offline recipients get a push notification and collect the message when they reconnect.

### 9.2 User stories and acceptance criteria

| ID | User story | Acceptance criteria |
|---|---|---|
| US-CP-01 | As **Kabir**, I want my message to reach my sister instantly when she is online. | **Given** both of us are connected **When** I send a message **Then** she receives it within **500 ms (p95)**. |
| US-CP-02 | As Kabir, I want messages sent while I was offline to arrive when I come back. | **Given** I was offline **When** I reconnect **Then** the app fetches all undelivered messages via `GET /v1/sync` in order. |
| US-CP-03 | As Kabir, I never want to see the same message twice, even on a flaky network. | **Given** my app retries a send with the same `client_msg_id` **When** the server already stored it **Then** it returns the original `message_id` and stores nothing new. |
| US-CP-04 | As Kabir, I want to know when my message was delivered and read. | **Given** the recipient's app acknowledges **When** status changes **Then** I see `SENT → DELIVERED → READ`. |
| US-CP-05 | As Kabir, I want a push notification when I am offline. | **Given** my app is closed **When** a message arrives **Then** I receive a push notification within 5 s (p95). |
| US-CP-06 | As Kabir, I want to share photos in chat. | **Given** a file ≤ 100 MB **When** I attach it **Then** it uploads directly to S3 and the message carries a `media_key`. |

### 9.3 Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-CP-01 | Authenticated WebSocket connection (`$connect` validates the JWT). | **Must** |
| FR-CP-02 | One-to-one conversations. | **Must** |
| FR-CP-03 | Send text messages up to 4,096 characters with a server acknowledgement containing `message_id`. | **Must** |
| FR-CP-04 | Store every message durably **before** acknowledging it. | **Must** |
| FR-CP-05 | Real-time delivery to online recipients. | **Must** |
| FR-CP-06 | Store-and-forward for offline recipients plus a push notification. | **Must** |
| FR-CP-07 | Sync undelivered messages on reconnect (`GET /v1/sync`). | **Must** |
| FR-CP-08 | Duplicate suppression using `client_msg_id`. | **Must** |
| FR-CP-09 | Paginated message history. | **Must** |
| FR-CP-10 | Group conversations up to 256 members. | Should |
| FR-CP-11 | Delivery and read receipts. | Should |
| FR-CP-12 | Presence (online / last seen). | Should |
| FR-CP-13 | Media sharing via pre-signed S3 uploads (≤ 100 MB). | Should |
| FR-CP-14 | Typing indicators. | Could |
| FR-CP-15 | End-to-end encryption; voice and video calls. | Won't |

### 9.4 Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-CP-01 | Online delivery latency **p95 ≤ 500 ms**. |
| NFR-CP-02 | **Zero** acknowledged messages lost. |
| NFR-CP-03 | WebSocket connect success **≥ 99.95 %**. |
| NFR-CP-04 | **3 M concurrent connections** and **25,000 messages/s** peak. |
| NFR-CP-05 | Warm-standby DR: **RTO ≤ 15 min, RPO ≤ 1 min**. |

### 9.5 Success metrics

| KPI | Target |
|---|---|
| Messages delivered within 5 s (online recipients) | ≥ 99.9 % |
| Reconnect success on first attempt | ≥ 99 % |
| Duplicate messages shown to users | 0 reported per million messages |
| Messages per DAU per day | ≥ 50 |

---

## 10. ShopStack — e-commerce

### 10.1 Overview

ShopStack is an online store. Shoppers search, browse product pages, fill a cart and place orders. Behind one "Place order" button sit several independent services: orders, inventory, payment and notifications. They talk through **events**, so a slow email service can never block a sale. Two promises matter more than anything else: **never charge twice** and **never sell stock we do not have**.

### 10.2 User stories and acceptance criteria

| ID | User story | Acceptance criteria |
|---|---|---|
| US-SS-01 | As **Ananya**, I want to search "red running shoes" and filter by price. | **Given** matching products exist **When** I search **Then** results return in ≤ 500 ms (p95) with filters and sorting applied. |
| US-SS-02 | As Ananya, I want my cart to survive closing the browser. | **Given** I added items as a guest **When** I return within 7 days **Then** my cart is still there **And** it merges into my account when I sign in. |
| US-SS-03 | As Ananya, I never want to be charged twice. | **Given** I tap "Place order" twice or my network retries **When** both requests carry the same `Idempotency-Key` **Then** only one order and one payment exist. |
| US-SS-04 | As Ananya, I never want to pay for something that is out of stock. | **Given** one unit is left and two shoppers order at once **When** both orders are processed **Then** exactly one reservation succeeds **And** the other order is cancelled with reason `OUT_OF_STOCK` and is not charged (or is refunded automatically). |
| US-SS-05 | As Ananya, I want to see where my order is. | **Given** I placed an order **When** I open it **Then** I see its current status (`PENDING`, `PAYMENT_PROCESSING`, `CONFIRMED`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `PAYMENT_FAILED`). |
| US-SS-06 | As Ananya, I want a confirmation email when my order is confirmed. | **Given** payment is verified **When** the order becomes `CONFIRMED` **Then** I receive an email within 2 minutes. |
| US-SS-07 | As **Dev**, I want a failed message to be parked, not lost. | **Given** a consumer fails a message 5 times **When** the limit is reached **Then** it moves to the DLQ **And** an alarm fires. |

### 10.3 Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-SS-01 | Full-text product search with category, price filters and sorting. | **Must** |
| FR-SS-02 | Product detail page with images, price and stock status. | **Must** |
| FR-SS-03 | Cart: add, change quantity, remove; guest carts kept for 7 days. | **Must** |
| FR-SS-04 | Place order with an `Idempotency-Key` header → `202 {order_id, status: PENDING}`. | **Must** |
| FR-SS-05 | Reserve inventory with a conditional atomic update; hold for 15 minutes. | **Must** |
| FR-SS-06 | Take payment through an external provider; confirm only on a **verified** signed webhook. | **Must** |
| FR-SS-07 | Order state machine with full status history. | **Must** |
| FR-SS-08 | Order confirmation notification (email). | **Must** |
| FR-SS-09 | Every asynchronous consumer is idempotent; every queue has a DLQ. | **Must** |
| FR-SS-10 | Cancel an order before shipping; release stock and refund. | Should |
| FR-SS-11 | Merge guest cart into account cart at sign-in. | Should |
| FR-SS-12 | Address book. | Should |
| FR-SS-13 | Admin product management; changes flow to search via EventBridge. | Should |
| FR-SS-14 | Personalised recommendations on home and product pages. | Could |
| FR-SS-15 | Reviews and ratings; multi-seller marketplace. | Won't |

### 10.4 Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-SS-01 | Order-placement API availability **≥ 99.95 %**. |
| NFR-SS-02 | Product page latency **p95 ≤ 400 ms**. |
| NFR-SS-03 | Search latency **p95 ≤ 500 ms**. |
| NFR-SS-04 | **Zero** oversold units. |
| NFR-SS-05 | Sustain **100 orders/s** during sale peaks. |
| NFR-SS-06 | Warm-standby DR: **RTO ≤ 30 min, RPO ≤ 5 min**. |

### 10.5 Success metrics

| KPI | Target |
|---|---|
| Checkout success rate (orders confirmed ÷ orders placed, excluding customer cancellations) | ≥ 97 % |
| Search zero-result rate | ≤ 5 % |
| Duplicate charges | 0 |
| Cart-to-order conversion | ≥ 25 % |

---

## 11. Cross-cutting requirements

| ID | Area | Requirement | Priority |
|---|---|---|---|
| NFR-SEC-01 | Security | Least-privilege IAM roles for every workload; no long-lived access keys anywhere | **Must** |
| NFR-SEC-02 | Security | TLS 1.2+ in transit; KMS encryption at rest for every data store | **Must** |
| NFR-SEC-03 | Security | Secrets only in Secrets Manager or Parameter Store `SecureString`, never in code | **Must** |
| NFR-SEC-04 | Security | AWS WAF managed rules + rate-based rules on every public endpoint | **Must** |
| NFR-OBS-01 | Observability | Metrics, logs and traces for every request; correlation ID propagated end to end | **Must** |
| NFR-OBS-02 | Observability | SLO dashboards and burn-rate alerts per product | **Must** |
| NFR-OPS-01 | Operations | Zero-downtime deployments (blue/green, canary or rolling) | **Must** |
| NFR-OPS-02 | Operations | Infrastructure fully defined in Terraform; no manual console changes in `prod` | **Must** |
| NFR-PRV-01 | Privacy | Personal data minimised; user deletion requests completed within 30 days | Should |
| NFR-A11Y-01 | Accessibility | Web front-ends meet WCAG 2.1 AA | Should |
| NFR-COST-01 | Cost | Budgets and anomaly alerts per product and environment | **Must** |

---

## 12. MVP scope — LinkLite first

LinkLite is the **first MVP** because it is small and touches most of the platform (edge, compute, cache, database, queue, observability). It proves the platform end to end before the bigger products start. The working implementation lives in [`../mvp/linklite`](../mvp/linklite/README.md).

### 12.1 In the MVP

| Capability | Requirement |
|---|---|
| Create a short link | FR-LL-01, FR-LL-04 |
| Redirect with HTTP 302 | FR-LL-03 |
| Custom alias | FR-LL-05 |
| Link expiry | FR-LL-06 |
| Click statistics | FR-LL-07 |
| Rate limiting | FR-LL-08 |
| URL validation | FR-LL-02 |

**Not in the MVP:** accounts (anonymous creation with per-IP limits instead), country/referrer breakdown, 301 opt-in, multi-region active-active (single region first).

### 12.2 MVP user journey

```mermaid
flowchart LR
    Paste["Meera pastes<br/>a long URL"]
    Validate{"URL valid<br/>and allowed?"}
    Reject["422 INVALID_URL"]
    Limit{"Under the<br/>rate limit?"}
    Slow["429 RATE_LIMITED"]
    Code["Generate 7-char code<br/>or reserve alias"]
    Share["Share short link<br/>in SMS and social"]
    Click["Visitor clicks<br/>lnk.example/code"]
    Check{"Active and<br/>not expired?"}
    Gone["410 Gone"]
    Redirect["302 redirect<br/>to long URL"]
    Count["Click counted<br/>asynchronously"]
    Stats["Meera reads<br/>daily stats"]

    Paste --> Limit
    Limit -->|"no"| Slow
    Limit -->|"yes"| Validate
    Validate -->|"no"| Reject
    Validate -->|"yes"| Code --> Share --> Click --> Check
    Check -->|"no"| Gone
    Check -->|"yes"| Redirect --> Count --> Stats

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

    class Paste,Share,Click,Stats client
    class Validate,Limit,Check security
    class Code compute
    class Redirect good
    class Count messaging
    class Reject,Slow,Gone bad
```

### 12.3 MVP acceptance criteria

1. All seven MVP capabilities pass their user-story acceptance criteria (US-LL-01 to US-LL-07).
2. Automated tests cover Base62 encoding, code uniqueness, URL validation, expiry, alias conflicts and rate limiting.
3. A local run needs nothing beyond Node.js; an AWS deployment uses API Gateway, Lambda and DynamoDB as described in the HLD.
4. Load test: 1,000 redirects/s sustained locally against the cache path with p99 ≤ 100 ms.
5. The README documents how to run, test and deploy.

---

## 13. Release plan and phases

| Phase | Weeks | Deliverable | Exit criteria |
|---|---|---|---|
| **0 — Foundations** | 1–3 | AWS accounts, VPC, CI/CD with OIDC, observability baseline | `dev`/`staging`/`prod` provisioned by Terraform; pipeline deploys a "hello" service |
| **1 — LinkLite MVP → GA** | 3–6 | LinkLite (MVP, then accounts and 301 opt-in) | §12.3 met; SLO dashboards live |
| **2 — PicShare** | 6–14 | Upload pipeline, feed with hybrid fan-out | Upload-to-visible p95 ≤ 10 s at load |
| **3 — ChatPulse** | 10–18 | WebSocket messaging, offline delivery, receipts | 0 lost messages in chaos tests |
| **4 — ShopStack** | 14–28 | Search, cart, order workflow, payments, inventory | 0 oversold units in flash-sale load test |
| **5 — Hardening** | 26–30 | DR drills, game days, cost tuning | Every product meets RTO/RPO in a live drill |

```mermaid
gantt
    title Release plan 2027
    dateFormat YYYY-MM-DD
    axisFormat %d %b
    section Platform
    Phase 0 Foundations            :p0, 2027-01-04, 21d
    section Products
    Phase 1 LinkLite MVP and GA    :p1, 2027-01-18, 28d
    Phase 2 PicShare               :p2, 2027-02-08, 63d
    Phase 3 ChatPulse              :p3, 2027-03-08, 63d
    Phase 4 ShopStack              :p4, 2027-04-05, 105d
    section Hardening
    Phase 5 DR drills and tuning   :p5, 2027-06-28, 35d
    section Milestones
    LinkLite MVP demo              :milestone, m1, 2027-02-01, 0d
    LinkLite GA                    :milestone, m2, 2027-02-15, 0d
    ShopStack GA                   :milestone, m3, 2027-07-19, 0d
```

Detailed planning, dependencies and the parallel learning plan are in [15-implementation-roadmap.md](15-implementation-roadmap.md).

---

## 14. Dependencies

| ID | Dependency | Needed by | Owner |
|---|---|---|---|
| D-1 | AWS Organizations, accounts and SSO set up | All phases | Platform |
| D-2 | Domain names and ACM certificates (`*.example` placeholders replaced by real domains) | Phase 1 | Platform |
| D-3 | Service-quota increases: Lambda concurrency, API Gateway WebSocket new-connection rate, DynamoDB throughput | Phases 1 and 3 | Platform |
| D-4 | Payment provider sandbox and production accounts, webhook signing secret | Phase 4 | ShopStack team |
| D-5 | APNs/FCM credentials for SNS mobile push | Phase 3 | ChatPulse team |
| D-6 | Amazon SES production access (out of sandbox) | Phase 4 | ShopStack team |
| D-7 | URL block-list feed for abuse protection | Phase 1 | LinkLite team |

---

## 15. Risks and mitigations

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R-1 | **Hot partition**: one viral short link or celebrity post overloads a single DynamoDB partition | Medium | High | Redis cache-aside in front of hot keys; CloudFront caching where safe; adaptive capacity |
| R-2 | **Celebrity fan-out storm** writes millions of feed items | High | High | Hybrid fan-out with 100,000-follower threshold (ADR-009) |
| R-3 | **Cache stampede** when a hot key expires | Medium | Medium | TTL jitter, request coalescing, early refresh (ADR-011) |
| R-4 | **Double charge** from retries | Medium | Critical | `Idempotency-Key` end to end; provider idempotency; unique DB constraints |
| R-5 | **Overselling** during flash sales | High | High | Conditional atomic inventory update (ADR-014); load test with contention |
| R-6 | **Phishing or malware links** on LinkLite | High | High | URL validation, block lists, WAF, abuse reporting, link disable |
| R-7 | **WebSocket quota limits** (new connections per second) | Medium | High | Quota increase before launch; jittered reconnect back-off; ECS gateway scale-out path (ADR-012) |
| R-8 | **Lost events** between database and queue | Medium | High | Transactional outbox (ADR-015); DLQ alarms |
| R-9 | **Region outage** | Low | Critical | Per-product DR strategy (ADR-020); quarterly drills |
| R-10 | **Cost overrun** from idle or oversized resources | Medium | Medium | Budgets, anomaly detection, right-sizing reviews, autoscaling |

---

## 16. Open questions

| ID | Question | Product | Owner | Due |
|---|---|---|---|---|
| Q-1 | Should anonymous links expire by default (for example after 1 year)? | LinkLite | Product | Phase 1 |
| Q-2 | Do we need a ranked feed in year one, or is chronological enough? | PicShare | Product | Phase 2 |
| Q-3 | When do we introduce end-to-end encryption, and how does it affect server-side search? | ChatPulse | Security | Phase 3 |
| Q-4 | How long do we keep chat history in DynamoDB before archiving to S3? | ChatPulse | Architecture | Phase 3 |
| Q-5 | Which payment provider(s), and do we need multi-currency at launch? | ShopStack | Business | Phase 4 |
| Q-6 | Is guest checkout allowed, or must shoppers sign in to pay? | ShopStack | Product | Phase 4 |

---

## 17. Sign-off

| Role | Name | Decision | Date |
|---|---|---|---|
| Author / Solution architect | — | Approved | December 2026 |
| Product owner | _TBD_ | Pending | — |
| Engineering lead | _TBD_ | Pending | — |
| Security reviewer | _TBD_ | Pending | — |
| SRE / Operations | _TBD_ | Pending | — |

---

## Related documents

- [00-index.md](00-index.md): package index and reading order
- [_canonical-reference.md](_canonical-reference.md): names, numbers and decisions
- [01-vision-and-scope.md](01-vision-and-scope.md): vision, personas, glossary
- [02-hld-high-level-design.md](02-hld-high-level-design.md): architecture of every product
- [03-lld-low-level-design.md](03-lld-low-level-design.md): classes, algorithms, state machines
- [14-non-functional-requirements.md](14-non-functional-requirements.md): NFR detail
- [15-implementation-roadmap.md](15-implementation-roadmap.md): delivery plan
- [../mvp/linklite/README.md](../mvp/linklite/README.md): the LinkLite MVP
