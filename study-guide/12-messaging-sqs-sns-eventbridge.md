# Chapter 12 · Messaging: SQS, SNS and EventBridge

**Part 2 — The AWS Toolbox** · ⏱️ ~10 min read

> [!NOTE]
> **In one line:** Messaging lets parts of a system hand work to each other without waiting — **SQS** queues work for background workers, **SNS** broadcasts one event to many subscribers, and **EventBridge** routes events to the right targets using rules.

## The big idea

When a ShopStack customer clicks **Place order**, a lot has to happen: validate the order, reserve stock, take the payment, update the order status and send a confirmation email.

If the website does all of this **synchronously** — one step after another while the customer stares at a spinner — two problems appear:

1. **It is slow.** The customer waits for the slowest step (often the payment provider or the email service).
2. **It is fragile.** If the email service is down, the whole order fails, even though email has nothing to do with whether the order is valid.

The fix is **asynchronous processing**. The website records the order as `PENDING`, drops a **message** describing the work into a **queue**, and immediately tells the customer "Order received". Background **workers** pick up the message and do the rest at their own pace. If a worker fails, the message waits and is retried.

This is called **decoupling**: the parts of the system no longer need to be up, fast and available at the same moment.

```mermaid
flowchart TB
    subgraph Sync["Synchronous: everything inside one request"]
        direction LR
        S1["Place order"] --> S2["Reserve stock"] --> S3["Charge card<br/>slow"] --> S4["Send email<br/>DOWN"] --> S5["Customer sees error"]
    end
    subgraph Async["Asynchronous: respond fast, work in background"]
        direction LR
        A1["Place order"] --> A2["Save order PENDING"] --> A3["Put message on queue"] --> A4["Customer sees<br/>Order received"]
        A3 --> A5["Workers: stock, payment, email<br/>retry if something fails"]
    end
    class S1,A1 client
    class S2,S3,A2 compute
    class S4,S5 bad
    class A3 messaging
    class A4,A5 good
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

## Real-life analogy

> [!TIP]
> - **SQS is the order-ticket rail in a restaurant kitchen.** Waiters clip tickets on the rail and go back to customers; cooks take the next ticket whenever they are free. If a cook drops a dish, the ticket goes back on the rail. Tickets that fail again and again go to the manager's **"problem orders" tray** — the dead-letter queue.
> - **SNS is a group announcement.** One message, delivered to everyone subscribed to the group.
> - **EventBridge is the post office sorting room.** Every envelope is read, and rules decide which department it goes to.

## How it works

### Amazon SQS — the queue

**SQS (Simple Queue Service)** is a fully managed message queue. A **producer** sends a message; a **consumer** (worker) polls the queue, processes the message, and **deletes** it when done.

While a consumer is working on a message, SQS hides it from other consumers for a **visibility timeout** (for example 60 seconds). If the consumer finishes, it deletes the message. If it crashes or times out, the message becomes visible again and is retried. After a set number of failed attempts (`maxReceiveCount`, 5 in our designs), SQS moves it to a **dead-letter queue (DLQ)** so a human can investigate without blocking everything else.

```mermaid
sequenceDiagram
    autonumber
    box rgb(255,237,213) Producer
        participant P as order-service
    end
    box rgb(252,231,243) Messaging
        participant Q as shopstack-payment-queue
        participant DLQ as payment-queue-dlq
    end
    box rgb(255,237,213) Consumer
        participant W as payment worker
    end
    P->>Q: SendMessage order.placed for O-778
    W->>Q: ReceiveMessage
    Q-->>W: Message hidden for visibility timeout
    rect rgb(220,252,231)
        W->>W: Process payment successfully
        W->>Q: DeleteMessage
    end
    Note over Q,W: Failure path
    rect rgb(254,226,226)
        W->>Q: ReceiveMessage
        W->>W: Crash before delete
        Q-->>W: Message visible again and retried
        Q->>DLQ: After 5 failed receives move to DLQ
    end
    Note over DLQ: CloudWatch alarm when DLQ is not empty
```

**Standard vs FIFO queues**

| | **Standard queue** | **FIFO queue** |
|---|---|---|
| Delivery | **At-least-once** — a message can occasionally arrive twice | Exactly-once processing within a 5-minute de-duplication window |
| Order | Best-effort (mostly in order, not guaranteed) | Strict first-in-first-out per **message group** |
| Throughput | Nearly unlimited | Lower (high-throughput mode raises it) |
| Use when | Most background work | Order truly matters, e.g. a sequence of updates to one account |

### Idempotency — surviving duplicates

Because standard queues are at-least-once, **the same message may be processed twice**. Your consumer must be **idempotent**: processing the same request multiple times must not create duplicate business effects.

Imagine the payment worker charges the card, then crashes before deleting the message. The message comes back and the worker would charge the card **again**. The fix: every payment carries a unique **idempotency key** (for example the order ID). Before charging, the worker checks "have I already processed this key?" and the payment provider also rejects a second charge with the same key. Processing twice now has the same effect as processing once.

### Amazon SNS — publish/subscribe

**SNS (Simple Notification Service)** is a managed **pub/sub** service. A publisher sends one message to a **topic**, and SNS delivers a copy to **every subscriber**: SQS queues, Lambda functions, HTTPS endpoints, email, SMS or mobile push.

Instead of the order service calling the email, analytics and inventory services one by one (and knowing all their addresses), it publishes a single `order.placed` event. Each team subscribes its own queue. Adding a new consumer later requires **no change** to the order service. This **SNS → SQS fan-out** is one of the most useful patterns in AWS.

```mermaid
flowchart LR
    Order["order-service"] -->|"publish order.placed"| Topic["SNS topic<br/>shopstack-order-events"]
    Topic --> Q1["SQS inventory-queue"]
    Topic --> Q2["SQS payment-queue"]
    Topic --> Q3["SQS notification-queue"]
    Topic --> Q4["SQS analytics-queue"]
    Q1 --> W1["inventory-service<br/>reserve stock"]
    Q2 --> W2["payment-service<br/>charge with idempotency key"]
    Q3 --> W3["notification-service<br/>email and SMS"]
    Q4 --> W4["analytics pipeline"]
    Q2 -.->|"5 failures"| Dlq["payment-queue-dlq"]
    class Order,W1,W2,W3,W4 compute
    class Topic,Q1,Q2,Q3,Q4 messaging
    class Dlq bad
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

Why put a queue between SNS and each worker instead of subscribing workers directly? The queue **buffers** messages if a worker is slow or down, and gives each consumer its own retries and DLQ.

### Amazon EventBridge — the event router

**EventBridge** is a serverless **event bus**. Applications, AWS services and even SaaS products publish events to a bus. **Rules** match events by their content (for example, "source is S3 and the object key ends in `.csv`") and send them to **targets** such as Lambda, SQS, Step Functions or another bus. EventBridge also runs **schedules** ("every day at 02:00").

```mermaid
flowchart LR
    S3["S3: file uploaded"] --> Bus["EventBridge bus<br/>shopstack-bus"]
    Cat["catalog-service:<br/>product_updated"] --> Bus
    Saas["SaaS partner events"] --> Bus
    Sched["Schedule: nightly 02:00"] --> Bus
    Bus -->|"rule: key ends with .csv"| Fn1["Lambda: import price list"]
    Bus -->|"rule: product_updated"| Fn2["Search indexer"]
    Bus -->|"rule: product_updated"| Ml["Recommendation training pipeline"]
    Bus -->|"rule: nightly"| Fn3["Lambda: daily sales report"]
    class S3 storage
    class Cat compute
    class Saas external
    class Sched observe
    class Bus messaging
    class Fn1,Fn2,Fn3,Ml compute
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

## On AWS

| | **SQS** | **SNS** | **EventBridge** |
|---|---|---|---|
| Pattern | Queue (point-to-point) | Publish/subscribe (fan-out) | Event bus with rules (routing) |
| Who receives | One consumer processes each message | Every subscriber gets a copy | Targets whose rules match |
| Delivery | Consumers **pull** (poll) | SNS **pushes** | EventBridge **pushes** |
| Keeps messages? | Yes — retained for up to 14 days (default 4) | No — delivers and forgets | No (optional archive and replay) |
| Filtering | — | Subscription filter policies | Rich content-based patterns |
| Primary use | **Queuing and decoupling** work, buffering bursts | **Fan-out** of one event to many systems | **Event routing** and event-driven architecture, AWS/SaaS events, schedules |

Remember the three-word summary: **SQS queues, SNS broadcasts, EventBridge routes.**

## Worked example

**ShopStack order flow** (full design in [Chapter 21](21-design-ecommerce.md)):

1. `POST /v1/orders` with an `Idempotency-Key` header. The order service saves the order as `PENDING` and returns **202 Accepted** in milliseconds.
2. The `order.placed` event goes to SNS `shopstack-order-events`, which fans out to four SQS queues.
3. The inventory worker reserves stock; the payment worker calls the payment provider using the order's idempotency key.
4. Only when a **verified** payment result arrives does the order move to `CONFIRMED`. Putting a message on a queue does **not** mean the payment succeeded.
5. A bug causes some payment messages to fail five times. They land in `shopstack-payment-queue-dlq`, a CloudWatch alarm fires, an engineer fixes the bug and **redrives** the messages back to the main queue. No order was lost.

During a flash sale, orders arrive 40× faster than normal. The queues simply grow for a few minutes while the worker fleet auto-scales on queue depth — the website itself stays fast.

## Common mistakes

> [!WARNING]
> - **Non-idempotent consumers.** At-least-once delivery means duplicates *will* happen; double charges and double emails follow.
> - **No dead-letter queue.** One "poison" message is retried forever and blocks or wastes workers.
> - **A DLQ nobody watches.** Always alarm on DLQ depth.
> - **Visibility timeout shorter than processing time.** The message reappears while still being worked on and gets processed twice.
> - **Assuming order in a standard queue.** Use FIFO (with message groups) if sequence matters.
> - **Telling the customer "paid" when the payment message was merely queued.**

## 🎯 Interview tip

Whenever a request triggers slow or unreliable work, say: "I'll respond with **202 Accepted**, publish an event to **SNS**, fan out to **SQS** queues per consumer, make every consumer **idempotent**, and give each queue a **DLQ** with an alarm." That one sentence covers decoupling, fan-out, retries and safety.

## Key takeaways

> [!IMPORTANT]
> - Asynchronous messaging makes systems faster to respond and more resilient to partial failures.
> - **SQS** = queue for background work: visibility timeout, retries, DLQs; standard (at-least-once) or FIFO (ordered).
> - **Idempotency** is mandatory with at-least-once delivery — especially for payments.
> - **SNS** = pub/sub fan-out to many subscribers; **SNS → SQS** gives each consumer its own buffer.
> - **EventBridge** = rule-based event routing and schedules.

## Quick check

**1. A worker processes the same SQS message twice and sends two confirmation emails. What concept was missing?**

<details><summary>Answer</summary>

Idempotency. SQS standard queues deliver at least once, so the worker must detect that it has already handled that message (for example by recording a processed message ID or idempotency key) and skip the duplicate.

</details>

**2. One event must trigger four independent services. Which pattern fits best?**

<details><summary>Answer</summary>

SNS fan-out: publish once to an SNS topic and subscribe an SQS queue per service. Each service consumes from its own queue with its own retries and DLQ.

</details>

**3. What is a dead-letter queue for?**

<details><summary>Answer</summary>

It collects messages that failed processing too many times (for example after 5 receives), so they stop blocking the main queue and can be inspected, fixed and replayed later.

</details>

---
[← Previous: Caching with ElastiCache](11-caching-elasticache.md) · [Contents](README.md) · [Next: Content Delivery with CloudFront →](13-cdn-cloudfront.md)
