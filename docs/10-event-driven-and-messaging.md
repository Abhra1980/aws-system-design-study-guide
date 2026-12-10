# 10 · Event-Driven Architecture and Messaging

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

This document describes how the four products pass work and news between components **without making anyone wait**. It covers Amazon SQS, Amazon SNS and Amazon EventBridge, when to choose each one, the standard event envelope, the complete event catalogue, and the reliability patterns (idempotent consumers, the transactional outbox, retries, dead-letter queues) that let a system built on "at-least-once" delivery still behave as if every event happened exactly once.

## Table of contents

1. [Why asynchronous?](#1-why-asynchronous)
2. [The three messaging services at a glance](#2-the-three-messaging-services-at-a-glance)
3. [Amazon SQS: queues](#3-amazon-sqs-queues)
4. [Amazon SNS: publish/subscribe fan-out](#4-amazon-sns-publishsubscribe-fan-out)
5. [Amazon EventBridge: event routing](#5-amazon-eventbridge-event-routing)
6. [Choosing between SQS, SNS and EventBridge](#6-choosing-between-sqs-sns-and-eventbridge)
7. [Event catalogue](#7-event-catalogue)
8. [The message envelope](#8-the-message-envelope)
9. [Idempotent consumers](#9-idempotent-consumers)
10. [Transactional outbox](#10-transactional-outbox)
11. [Ordering](#11-ordering)
12. [Retries, back-off and poison messages](#12-retries-back-off-and-poison-messages)
13. [Monitoring queues and events](#13-monitoring-queues-and-events)
14. [Related documents](#related-documents)

---

## 1. Why asynchronous?

Think of a busy restaurant. The waiter does not stand in the kitchen until your meal is cooked. They write the order on a ticket, clip it to the rail, and go back to serving other tables. The cooks take tickets off the rail at their own pace. If one cook is slow, the tickets wait on the rail and nothing is lost. **The ticket rail is a queue.**

When a ShopStack customer clicks **Place order**, at least five things must happen: validate the order, reserve stock, take payment, update the order status and send a confirmation. If the API did all of them one after another before replying:

* the customer waits for the **sum** of every step, and
* if any one step is down (say, the email provider), the **whole order fails**.

With messaging, the API does the minimum (it saves the order as `PENDING`) and replies straight away. The remaining steps run in the background, each at its own pace, each retried independently.

```mermaid
flowchart LR
    subgraph Sync["Synchronous: the customer waits for every step"]
        SyncUser["Customer"]:::client --> SyncOrder["order-service"]:::compute
        SyncOrder --> SyncInv["Reserve stock"]:::compute
        SyncInv --> SyncPay["Charge payment"]:::compute
        SyncPay --> SyncMail["Send email"]:::compute
        SyncMail --> SyncReply["Reply after about 4 s<br/>fails if any step fails"]:::bad
    end
    subgraph Async["Asynchronous: the customer gets a fast receipt"]
        AsyncUser["Customer"]:::client --> AsyncOrder["order-service<br/>saves PENDING order"]:::compute
        AsyncOrder --> AsyncReply["202 Accepted in about 150 ms"]:::good
        AsyncOrder -.->|"order.placed"| Topic["SNS<br/>shopstack-order-events"]:::messaging
        Topic -.-> QInv["inventory queue"]:::messaging
        Topic -.-> QPay["payment queue"]:::messaging
        Topic -.-> QNote["notification queue"]:::messaging
        QInv -.-> WInv["inventory-service"]:::compute
        QPay -.-> WPay["payment-service"]:::compute
        QNote -.-> WNote["notification-service"]:::compute
    end

    style Sync fill:#FFF1F2,stroke:#BE123C,stroke-width:2px,stroke-dasharray:6 4
    style Async fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px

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

**What asynchronous messaging buys us**

| Benefit | Example in this package |
|---|---|
| Faster responses | ShopStack returns `202 {order_id, status: PENDING}` immediately |
| **Loose coupling**: producers don't know or care who consumes | `post-service` publishes `post.ready` and doesn't know about notifications |
| Absorbs spikes (load levelling) | A sale burst of 100 orders/s queues up instead of overwhelming payment calls |
| Independent retries | If the email provider fails, only the notification step is retried |
| Independent scaling | PicShare fan-out workers scale on queue depth, separately from the API |

**What it costs:** eventual consistency (the order says `PENDING` for a moment), duplicate deliveries, more moving parts to monitor, and harder debugging. The rest of this document is about paying those costs safely.

---

## 2. The three messaging services at a glance

| | **SQS** (queue) | **SNS** (topic) | **EventBridge** (event bus) |
|---|---|---|---|
| Analogy | The ticket rail in a kitchen | A loudspeaker announcement | A mail-sorting office with rules |
| Pattern | Point-to-point: each message processed by **one** consumer | Publish/subscribe: each message copied to **every** subscriber | Rule-based routing: each event goes to the targets whose rules match |
| Consumer style | **Pull** (workers poll) | **Push** | **Push** |
| Keeps messages if consumer is down | ✅ up to 14 days | ❌ (subscribe a queue to get durability) | ❌ (retries for up to 24 h, then DLQ; archive and replay available) |
| Filtering | — | Filter policies on attributes or body | Rich event patterns on any field |
| Typical role here | Work queues, buffering | Fan-out of domain events into queues | Integration events, SaaS and AWS service events |

---

## 3. Amazon SQS: queues

### 3.1 Standard vs FIFO

| | **Standard queue** | **FIFO queue** |
|---|---|---|
| Delivery | **At-least-once**: a message may occasionally arrive twice | Exactly-once processing within a 5-minute de-duplication window |
| Ordering | Best-effort (may arrive out of order) | Strict, **per message group** (`MessageGroupId`) |
| Throughput | Nearly unlimited | 300 msg/s per API action (3,000 with batching). High-throughput mode goes much higher. |
| Use it when | Throughput matters and consumers are idempotent (almost always) | Order truly matters for a key, e.g. ledger entries for one account |

**Every queue in this package is a standard queue** (see §3.6). Ordering is handled in the data model instead (see §11), and duplicates are handled by idempotent consumers (see §9).

### 3.2 Message lifecycle

A message in SQS is never "handed over" outright. It is *lent* to a consumer, which must delete it to say "done".

```mermaid
stateDiagram-v2
    [*] --> Visible: SendMessage
    Visible --> InFlight: ReceiveMessage
    InFlight --> Deleted: DeleteMessage after success
    InFlight --> Visible: visibility timeout expires without delete
    Visible --> DeadLetter: receive count passes maxReceiveCount 5
    Deleted --> [*]
    DeadLetter --> Visible: redrive after the bug is fixed

    classDef messaging fill:#F9A8D4,stroke:#BE185D,stroke-width:2px,color:#500724
    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    classDef compute fill:#FDBA74,stroke:#C2410C,stroke-width:2px,color:#431407
    class Visible messaging
    class InFlight compute
    class Deleted good
    class DeadLetter bad
```

### 3.3 Visibility timeout

While a consumer works on a message, SQS hides it from everyone else for the **visibility timeout**. If the consumer crashes, the timer runs out, the message reappears, and another consumer tries again. That is how SQS survives worker failures.

| Consumer type | Rule | Example |
|---|---|---|
| Lambda (event source mapping) | Visibility timeout **≥ 6 × the function timeout** | `click-aggregator` timeout 30 s → visibility 180 s |
| ECS worker | 2–3 × p99 processing time, and the worker **extends** it with `ChangeMessageVisibility` while it is still working on a long message | Fan-out worker for a large author: heartbeat every 60 s |

A timeout that is too short makes healthy-but-slow work run twice. One that is too long delays the retry after a real crash.

### 3.4 Long polling

Consumers call `ReceiveMessage` with **`WaitTimeSeconds = 20`**. Instead of replying "empty" immediately, SQS holds the request open until a message arrives, for up to 20 seconds. This cuts empty responses, and with them cost and CPU, without adding latency. Set it on the queue (`ReceiveMessageWaitTimeSeconds = 20`) so every client gets it by default.

### 3.5 Dead-letter queues and redrive

A **dead-letter queue (DLQ)** is the "problem tray". Every source queue has a redrive policy:

```json
{
  "deadLetterTargetArn": "arn:aws:sqs:ap-south-1:111122223333:shopstack-payment-queue-dlq",
  "maxReceiveCount": 5
}
```

After **5** failed receives, the message moves to `<queue>-dlq` instead of blocking or looping forever. DLQs keep messages for **14 days** (the maximum), which gives the team time to investigate. Once the bug is fixed, an **SQS redrive** (`StartMessageMoveTask`, or the console's "Start DLQ redrive") moves the messages back to the source queue.

### 3.6 Queue configuration

| Queue | Producer | Consumer | Visibility timeout | Batch size | DLQ |
|---|---|---|---|---|---|
| `linklite-click-events` | Redirect Lambda | `click-aggregator` Lambda | 180 s | 100 (batch window 5 s) | `linklite-click-events-dlq` |
| `picshare-feed-fanout` | SNS `picshare-post-events` | ECS fan-out workers | 300 s (+ heartbeat) | 10 | `picshare-feed-fanout-dlq` |
| `picshare-notifications` | SNS `picshare-post-events` | notification worker | 60 s | 10 | `picshare-notifications-dlq` |
| `chatpulse-offline-push` | `sendMessage` Lambda | push-sender Lambda → SNS mobile push | 60 s | 25 | `chatpulse-offline-push-dlq` |
| `shopstack-inventory-queue` | SNS `shopstack-order-events` | `inventory-service` | 60 s | 10 | `shopstack-inventory-queue-dlq` |
| `shopstack-payment-queue` | SNS `shopstack-order-events` | `payment-service` | 120 s | 1 | `shopstack-payment-queue-dlq` |
| `shopstack-notification-queue` | SNS `shopstack-order-events` | `notification-service` | 60 s | 10 | `shopstack-notification-queue-dlq` |
| `shopstack-analytics-queue` | SNS `shopstack-order-events` | analytics loader | 300 s | 10 | `shopstack-analytics-queue-dlq` |

All queues: standard type, long polling 20 s, `maxReceiveCount = 5`, SSE-KMS with the product's KMS key, message retention 4 days (DLQs 14 days).

---

## 4. Amazon SNS: publish/subscribe fan-out

### 4.1 Fan-out to queues

SNS is a loudspeaker. A publisher announces an event **once**, and SNS delivers a copy to every subscriber. On its own, SNS does not store messages for a consumer that is down. So the standard pattern is **SNS → SQS fan-out**: each consumer gets its own queue subscribed to the topic. The topic provides fan-out, and each queue provides durability, buffering and retries for its consumer.

Subscriptions use **raw message delivery**, so the queue receives the original event envelope rather than an SNS wrapper.

### 4.2 Filter policies

Not every consumer cares about every event. A **filter policy** on a subscription delivers only matching messages. Our publishers set a message attribute `event_type` on every message:

```json
{
  "event_type": ["order.placed", "order.cancelled"]
}
```

| Topic → subscribed queue | Filter policy on `event_type` |
|---|---|
| `shopstack-order-events` → `shopstack-inventory-queue` | `order.placed`, `order.cancelled`, `payment.succeeded`, `payment.failed` |
| `shopstack-order-events` → `shopstack-payment-queue` | `order.placed`, `inventory.reserved`, `order.cancelled` ("hold, then charge": prepare on `order.placed`, charge on `inventory.reserved`) |
| `shopstack-order-events` → `shopstack-notification-queue` | `order.confirmed`, `order.cancelled`, `payment.failed` |
| `shopstack-order-events` → `shopstack-analytics-queue` | *(no filter: receives everything)* |
| `picshare-post-events` → `picshare-feed-fanout` | `post.ready`, `post.deleted` |
| `picshare-post-events` → `picshare-notifications` | `post.ready` |

`order-service` itself listens for the **results** (`inventory.reserved`, `inventory.released`, `payment.succeeded`, `payment.failed`) through its own subscription queue, `shopstack-order-updates-queue`. That is how it moves an order through its state machine. It confirms an order only when stock is held **and** a verified payment has succeeded.

```mermaid
flowchart LR
    Relay["Outbox relay<br/>order-service"]:::compute
    Inv["inventory-service"]:::compute
    Pay["payment-service"]:::compute
    Topic["SNS topic<br/>shopstack-order-events"]:::messaging
    Relay -->|"order.placed · order.confirmed · order.cancelled"| Topic
    Inv -->|"inventory.reserved · inventory.released"| Topic
    Pay -->|"payment.succeeded · payment.failed"| Topic
    Topic -->|"filter: order.placed, order.cancelled, payment.*"| QInv["shopstack-inventory-queue"]:::messaging
    Topic -->|"filter: order.placed, inventory.reserved, order.cancelled"| QPay["shopstack-payment-queue"]:::messaging
    Topic -->|"filter: order.confirmed, order.cancelled, payment.failed"| QNote["shopstack-notification-queue"]:::messaging
    Topic -->|"no filter"| QAna["shopstack-analytics-queue"]:::messaging
    Topic -->|"filter: inventory.*, payment.*"| QOrd["shopstack-order-updates-queue"]:::messaging
    QInv --> Inv
    QPay --> Pay
    QNote --> Note["notification-service"]:::compute
    QAna --> Ana["analytics loader"]:::compute
    QOrd --> OrderSvc["order-service<br/>state machine"]:::compute
    QInv -.->|"after 5 failures"| Dlq["Matching -dlq queues"]:::bad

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

SNS is also how ChatPulse reaches phones. The push-sender Lambda publishes to **SNS mobile push** platform endpoints (APNs and FCM) for users who are offline.

---

## 5. Amazon EventBridge: event routing

### 5.1 The `shopstack-bus`

Where SNS is a loudspeaker, EventBridge is a **sorting office**. Every event arrives at a bus, and **rules** inspect its content and forward it to the right targets. We use the custom bus **`shopstack-bus`** for *integration events*: things other systems want to know about, but which are not part of the order workflow's critical path.

| Event (`detail-type`) | Source | Rule → target |
|---|---|---|
| `catalog.product_updated` | `shopstack.catalog-service` | `reindex-product` → search indexer Lambda (updates the OpenSearch `products` index) |
| `catalog.product_updated` | `shopstack.catalog-service` | `invalidate-product-cache` → cache invalidator Lambda (Redis key + CloudFront path) |
| `order.confirmed` | `shopstack.order-service` | `recommendation-training` → SageMaker training pipeline (batched daily) |
| `order.shipped` | `shopstack.order-service` | `partner-webhook` → API destination for a logistics partner |
| AWS events, e.g. `ECS Task State Change` | `aws.ecs` | `ops-alerts` → SNS on-call topic |

### 5.2 Event pattern example

```json
{
  "source": ["shopstack.catalog-service"],
  "detail-type": ["catalog.product_updated"],
  "detail": {
    "data": { "changed_fields": ["title", "description", "price_cents", "in_stock"] }
  }
}
```

The rule matches only when search-relevant fields change, so a change to an internal note does not trigger a reindex.

### 5.3 Useful EventBridge features

* **Archive and replay.** `shopstack-bus` archives all events for 30 days. After a bug in the search indexer is fixed, the last day of `catalog.product_updated` events can be replayed to rebuild the index.
* **Schema registry.** Event schemas are discovered and versioned, and teams generate typed bindings from them.
* **Retries and DLQ.** Each target retries for up to 24 hours with back-off, then sends the event to a target DLQ (an SQS queue).

PicShare's upload pipeline uses a direct **S3 `ObjectCreated` notification → `image-resizer` Lambda**, because it has a single consumer and needs no routing logic.

---

## 6. Choosing between SQS, SNS and EventBridge

| Question | Choose |
|---|---|
| "One piece of work must be done once, by one worker, possibly later." | **SQS** |
| "Several independent parts of my system must each react to this event." | **SNS → SQS** fan-out |
| "Different events must go to different targets based on content, including other accounts, SaaS tools or AWS service events." | **EventBridge** |
| "Strict order per key matters more than throughput." | **SQS FIFO** with `MessageGroupId` |
| "I need to replay past events." | **EventBridge archive** (or store events yourself) |

```mermaid
flowchart TB
    Start["I have something to send<br/>to another component"]:::client
    Q1{"Is it a command<br/>for exactly one worker?"}:::edge
    Q2{"Do several consumers need<br/>their own copy?"}:::edge
    Q3{"Is routing based on content,<br/>cross-account or SaaS?"}:::edge
    Q4{"Must order be strict<br/>per key?"}:::edge
    Sqs["SQS standard queue<br/>+ idempotent consumer + DLQ"]:::messaging
    Fifo["SQS FIFO queue<br/>MessageGroupId = key"]:::messaging
    SnsSqs["SNS topic fanning out<br/>to one SQS queue per consumer"]:::messaging
    Eb["EventBridge bus<br/>rules + targets + archive"]:::messaging
    Start --> Q1
    Q1 -->|"yes"| Q4
    Q4 -->|"no"| Sqs
    Q4 -->|"yes"| Fifo
    Q1 -->|"no, it is an event"| Q2
    Q2 -->|"yes, same event for all"| Q3
    Q2 -->|"no, a single consumer"| Sqs
    Q3 -->|"no"| SnsSqs
    Q3 -->|"yes"| Eb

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

> **One-line memory aid:** SQS is for **queuing and decoupling work**, SNS is for **publish/subscribe fan-out**, and EventBridge is for **routing events by their content**.

---

## 7. Event catalogue

| Product | Event type | Producer | Transport | Consumers | Idempotency key | Ordering need |
|---|---|---|---|---|---|---|
| LinkLite | `link.clicked` | Redirect Lambda | SQS `linklite-click-events` | `click-aggregator` | `event_id` | None. Counts are commutative. |
| PicShare | *(S3 `ObjectCreated`)* | Amazon S3 | Direct Lambda trigger | `image-resizer` | S3 object key + `upload_id` | None |
| PicShare | `post.created` | `post-service` | SNS `picshare-post-events` | analytics (future) | `post_id` | None |
| PicShare | `post.ready` | `image-resizer` via `post-service` | SNS `picshare-post-events` | `picshare-feed-fanout`, `picshare-notifications` | `post_id` | None (the feed sorts by `created_at#post_id`) |
| PicShare | `post.deleted` | `post-service` | SNS `picshare-post-events` | `picshare-feed-fanout` (removes from feeds) | `post_id` | Must not be undone by a late `post.ready`. The worker checks `posts.status`. |
| ChatPulse | `message.undelivered` | `sendMessage` Lambda | SQS `chatpulse-offline-push` | push-sender Lambda | `message_id` + `recipient_id` | Per conversation, via ULID `message_id` |
| ShopStack | `order.placed` | outbox relay | SNS `shopstack-order-events` | inventory, payment, analytics queues | `order_id` | State machine rejects invalid transitions |
| ShopStack | `order.confirmed` | outbox relay | SNS `shopstack-order-events` + `shopstack-bus` | notification, analytics, SageMaker pipeline | `order_id` | as above |
| ShopStack | `order.cancelled` | outbox relay | SNS `shopstack-order-events` | inventory (release), payment (void/refund), notification, analytics | `order_id` | as above |
| ShopStack | `inventory.reserved` / `inventory.released` | `inventory-service` | SNS `shopstack-order-events` | `order-service`, analytics | `reservation_id` | as above |
| ShopStack | `payment.succeeded` / `payment.failed` | `payment-service` (after verifying the provider webhook) | SNS `shopstack-order-events` | `order-service`, inventory, notification, analytics | `payment_id` + provider event id | as above |
| ShopStack | `catalog.product_updated` | `catalog-service` | EventBridge `shopstack-bus` | search indexer, cache invalidator | `product_id` + `version` | Last-writer-wins on `version` |

---

## 8. The message envelope

Every event in every product uses one envelope. Consumers can then share libraries for parsing, de-duplication, tracing and logging.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "EventEnvelope",
  "type": "object",
  "required": ["event_id", "type", "source", "occurred_at", "version", "data"],
  "properties": {
    "event_id":       { "type": "string", "description": "ULID, unique per event, time-sortable", "pattern": "^[0-9A-HJKMNP-TV-Z]{26}$" },
    "type":           { "type": "string", "description": "Dotted name, e.g. order.placed", "pattern": "^[a-z]+\\.[a-z_]+$" },
    "source":         { "type": "string", "description": "Producing service, e.g. shopstack.order-service" },
    "occurred_at":    { "type": "string", "format": "date-time", "description": "UTC ISO-8601" },
    "version":        { "type": "integer", "minimum": 1, "description": "Schema version of data" },
    "correlation_id": { "type": "string", "description": "Ties all events of one business flow together, e.g. the order_id" },
    "trace_id":       { "type": "string", "description": "X-Ray / OpenTelemetry trace id for end-to-end tracing" },
    "data":           { "type": "object", "description": "Event-specific payload" }
  },
  "additionalProperties": false
}
```

Example: `order.placed`

```json
{
  "event_id": "01JEXAMPLE7Q3M9K2V8T4R6N0P",
  "type": "order.placed",
  "source": "shopstack.order-service",
  "occurred_at": "2026-12-10T09:30:00Z",
  "version": 1,
  "correlation_id": "6f1c2a9e-4b7d-4e21-9c3a-0d5e8f7a1b2c",
  "trace_id": "1-6758a1b2-3c4d5e6f7a8b9c0d1e2f3a4b",
  "data": {
    "order_id": "6f1c2a9e-4b7d-4e21-9c3a-0d5e8f7a1b2c",
    "customer_id": "c0ffee00-1111-4222-8333-444455556666",
    "items": [ { "sku": "SHOE-RED-42", "qty": 1, "unit_price_cents": 349900 } ],
    "total_cents": 349900,
    "currency": "INR"
  }
}
```

**Versioning rules:** only **add** optional fields within a version. Any breaking change gets a new `version`, and producers publish both versions until every consumer has migrated. The `type` value never changes meaning.

---

## 9. Idempotent consumers

### 9.1 Why duplicates happen

*Idempotent* means "doing it twice has the same effect as doing it once", like pressing a lift button again: the lift still comes only once. Duplicates are **normal**, not exceptional, in this architecture:

* SQS standard queues deliver **at least once**.
* A consumer may finish the work but crash **before** deleting the message, so it is redelivered.
* The outbox relay may publish an event and crash before marking it published, so it publishes again.
* Payment providers retry webhooks until they get a `2xx`.
* Users double-click buttons, and mobile apps retry on a flaky network.

### 9.2 The pattern: record what you have processed

Each consumer records the `event_id`s it has completed in a **processed-events store**, using a conditional write that fails if the ID is already there.

| Consumer data store | Processed-events design |
|---|---|
| DynamoDB-based consumer | Table `processed_events`: PK `consumer#event_id`, attribute `ttl` = now + 7 days, written with `attribute_not_exists(pk)` **in the same `TransactWriteItems` as the business change** |
| RDS-based consumer | Table `processed_events (consumer TEXT, event_id TEXT, processed_at TIMESTAMPTZ, PRIMARY KEY (consumer, event_id))`. Insert in the **same database transaction** as the business change, and on a unique-violation treat it as "already done". |

The key point is atomicity. Recording "processed" and making the change must succeed or fail **together**. Otherwise a crash between them either loses the change or blocks it forever.

```mermaid
flowchart TB
    Receive["Receive message<br/>from SQS"]:::messaging
    Parse["Parse envelope<br/>read event_id"]:::compute
    Begin["Begin transaction"]:::data
    Insert{"Insert event_id into<br/>processed_events"}:::data
    Dup["Duplicate: already processed<br/>roll back and skip"]:::good
    Work["Apply business change<br/>e.g. reserve stock"]:::compute
    Commit["Commit transaction"]:::data
    Delete["DeleteMessage<br/>from SQS"]:::messaging
    Fail["Error: do not delete<br/>message reappears after timeout"]:::bad
    Receive --> Parse --> Begin --> Insert
    Insert -->|"already exists"| Dup --> Delete
    Insert -->|"inserted"| Work
    Work -->|"success"| Commit --> Delete
    Work -->|"exception"| Fail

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

### 9.3 Business-level idempotency keys

Some duplicates come from *clients*, not from the queue. These are handled with natural keys or client-supplied keys:

| Product | Operation | Idempotency mechanism |
|---|---|---|
| ShopStack | `POST /v1/orders` | `Idempotency-Key` header stored in `orders.idempotency_key` (unique). A repeat returns the original `202` and `order_id`. |
| ShopStack | Charging a card | `payments.idempotency_key` (unique), and the **same key is sent to the payment provider**, so the provider never charges twice |
| ShopStack | Payment webhook | Provider event id recorded in `processed_events` before acting |
| ChatPulse | `sendMessage` | `client_msg_id` (ULID generated on the phone). A resend returns the existing `message_id`. |
| PicShare | Like / unlike | `PUT` / `DELETE /v1/posts/{id}/like`, and `likes` is keyed on (`post_id`, `user_id`), so a second like is a no-op |
| LinkLite | Custom alias | Conditional put `attribute_not_exists(short_code)` |

---

## 10. Transactional outbox

### 10.1 The dual-write problem

`order-service` must do two things when an order is placed: **save the order** in PostgreSQL and **publish `order.placed`** to SNS. These are two different systems, so they can't share one transaction:

* Save then publish: if the process crashes in between, the order exists but nobody hears about it, and it stays `PENDING` forever.
* Publish then save: if the save fails, inventory and payment act on an order that does not exist.

### 10.2 The outbox solution

Write the event into an **`outbox` table in the same database transaction** as the order. A separate **outbox relay** reads unpublished rows, publishes them, and marks them as sent. The database transaction guarantees that the order and its event either both exist or neither does.

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant C as Customer app
    end
    box rgb(255,237,213) Compute
        participant O as order-service
        participant R as Outbox relay
    end
    box rgb(220,252,231) Data
        participant DB as RDS PostgreSQL
    end
    box rgb(252,231,243) Messaging
        participant T as SNS shopstack-order-events
    end
    C->>O: POST /v1/orders with Idempotency-Key
    rect rgb(220,252,231)
        O->>DB: BEGIN
        O->>DB: INSERT INTO orders with status PENDING
        O->>DB: INSERT INTO outbox with event order.placed
        O->>DB: COMMIT
    end
    O-->>C: 202 Accepted with order_id and PENDING
    loop Every 500 ms
        R->>DB: SELECT unpublished outbox rows FOR UPDATE SKIP LOCKED LIMIT 100
        DB-->>R: Rows
        R->>T: Publish each event with event_type attribute
        T-->>R: MessageId
        R->>DB: UPDATE outbox SET published_at = now()
    end
    Note over R,T: A crash after publish but before UPDATE means the event is published again. Consumers are idempotent, so this is safe.
```

**Relay details**

* Several relay instances can run at once. `FOR UPDATE SKIP LOCKED` ensures they never grab the same rows.
* Published rows are deleted by a nightly job after 7 days. The `published_at` index keeps the polling query cheap.
* Lag (`now() - min(created_at) WHERE published_at IS NULL`) is published as a CloudWatch metric and alarmed above 30 s.
* The outbox gives **at-least-once** publishing. Together with idempotent consumers (§9), the end-to-end effect is **exactly once**.

---

## 11. Ordering

Queues are a poor place to rely on ordering. Where order matters, this package puts it **in the data**:

| Situation | How order is guaranteed |
|---|---|
| Chat messages in a conversation | `message_id` is a **ULID**, so `messages` is sorted by it within each `conversation_id`. Clients render by `message_id`, not by arrival time. |
| Order status changes | The **state machine** in `order-service` accepts only valid transitions. A late `payment.succeeded` for a `CANCELLED` order triggers a refund instead of a confirmation. |
| Product updates to the search index | Each event carries the product `version`. The indexer ignores events older than the version already indexed. |
| Feed fan-out vs delete | Fan-out workers re-check `posts.status` before writing `feed_items`, so a late `post.ready` can't resurrect a deleted post. |
| Truly sequential per key (if ever needed) | SQS **FIFO** with `MessageGroupId = <key>` (e.g. one account's ledger). Different keys still run in parallel. |

---

## 12. Retries, back-off and poison messages

### 12.1 Retry ladder

Failures fall into two groups. **Transient** failures (timeouts, throttling, a dependency restarting) are worth retrying. **Permanent** failures (a malformed message, a missing record, a bug) are not. The ladder below handles both:

```mermaid
flowchart LR
    Attempt["Process message"]:::compute
    InProc{"Transient error?"}:::edge
    Backoff["In-process retry<br/>up to 3 times<br/>exponential back-off + jitter"]:::compute
    Return["Give up for now<br/>leave message in queue"]:::messaging
    Again["Redelivered after<br/>visibility timeout"]:::messaging
    Count{"Receive count<br/>over 5?"}:::edge
    Dlq["Move to DLQ<br/>alarm fires"]:::bad
    Triage["On-call triage<br/>fix, then redrive"]:::observe
    Done["Success<br/>delete message"]:::good
    Attempt -->|"ok"| Done
    Attempt -->|"error"| InProc
    InProc -->|"yes"| Backoff
    Backoff -->|"ok"| Done
    Backoff -->|"still failing"| Return
    InProc -->|"no, permanent"| Return
    Return --> Again --> Count
    Count -->|"no"| Attempt
    Count -->|"yes"| Dlq --> Triage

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

### 12.2 Exponential back-off with jitter

Retry delay: `delay = random(0, min(cap, base × 2^attempt))`, with `base = 100 ms` and `cap = 5 s` for in-process retries. The **jitter** (randomness) matters. Without it, a thousand workers that failed at the same moment would all retry at the same moment and knock the recovering dependency over again.

### 12.3 Partial batch failures (Lambda)

Lambda consumers enable **`ReportBatchItemFailures`**. When 1 message in a batch of 100 fails, the function returns only that message's ID, and the other 99 are deleted. Without this setting, the whole batch would be retried and 99 messages processed twice.

### 12.4 Poison messages

A *poison message* fails every time, no matter how often it is retried. Usually it is malformed, or it hits a bug. The protections:

1. **`maxReceiveCount = 5`** moves it to the DLQ, so it can't block or loop.
2. **Validation first.** Consumers check the envelope against its JSON schema and send obviously invalid messages straight to the DLQ path, without wasting retries.
3. **DLQ alarm** (§13) pages the owning team.
4. **Runbook:** inspect a sample, then fix the bug or data, deploy, **redrive** the DLQ, and confirm it empties.

---

## 13. Monitoring queues and events

| Metric | Why it matters | Alarm |
|---|---|---|
| `ApproximateAgeOfOldestMessage` | **The best health signal.** It shows how far behind consumers are. | `linklite-click-events` > 300 s · `picshare-feed-fanout` > 10 s (feed SLO) · `chatpulse-offline-push` > 60 s · `shopstack-payment-queue` > 30 s |
| `ApproximateNumberOfMessagesVisible` (DLQs) | Any message in a DLQ means a failure that needs a human | **> 0 for 1 minute on every DLQ** (from the canonical reference) |
| `ApproximateNumberOfMessagesVisible` (source queues) | Backlog size. Also drives auto scaling. | Used for **backlog-per-task** scaling (see [13 · Deployment](13-deployment-and-infrastructure.md)) |
| `NumberOfMessagesSent` vs `NumberOfMessagesDeleted` | Inflow vs outflow. A widening gap means consumers can't keep up. | Anomaly detection band |
| SNS `NumberOfNotificationsFailed` | Subscriptions failing to deliver | > 0 for 5 minutes |
| EventBridge `FailedInvocations`, `InvocationsSentToDlq` | Rules whose targets are failing | > 0 for 5 minutes |
| Outbox lag (custom) | Events stuck before they reach SNS | > 30 s |

Each product's CloudWatch dashboard has a **Messaging** row with these metrics side by side. Every message carries `trace_id`, so a single X-Ray trace can follow an order from the API through SNS, SQS and every worker.

---

## Related documents

* [_canonical-reference.md](_canonical-reference.md): §7 Events and queues
* [07 · Data flow diagrams](07-data-flow-diagrams.md) and [08 · Sequence diagrams](08-sequence-diagrams.md): the flows these events drive
* [11 · Security architecture](11-security-architecture.md): encryption and IAM for queues and topics
* [13 · Deployment and infrastructure](13-deployment-and-infrastructure.md): scaling workers on queue backlog
* [16 · Architecture decision records](16-architecture-decision-records.md): ADR-013 (async order workflow), ADR-015 (transactional outbox)
* [17 · Resilience and scaling patterns](17-resilience-and-scaling-patterns.md): circuit breakers, bulkheads and back-off
