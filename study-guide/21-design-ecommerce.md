# Chapter 21 · Design 4 — ShopStack, an E-commerce Platform

**Part 3 — Designing Real Systems** · ⏱️ ~18 min read

> [!NOTE]
> **In one line:** ShopStack splits a big online store into focused services — catalog, search, cart, orders, payments, inventory, notifications, recommendations — and connects the money-critical steps with idempotent, event-driven workflows so that nobody is charged twice and nothing is ever oversold.

> [!TIP]
> **Real-life analogy:** Think of a **large department store**. The shop floor (catalog) is busy all day with browsers; the information desk (search) helps people find things; shopping baskets (carts) are cheap and temporary; the checkout counter (orders and payments) is slower and very careful; the stockroom (inventory) must never promise the last item to two customers; and the loudspeaker (notifications) announces "your order is ready". Each counter has its own staff and its own records, and they pass slips of paper (events) to each other.

## 1. Requirements

### Functional

1. Browse and **search** products (full text, filters, sorting).
2. Product detail pages with images, price, stock status and recommendations.
3. **Cart**: add, change quantity, remove; guest carts that survive a login.
4. **Checkout**: place an order, pay through an external payment provider, receive confirmation.
5. **Order tracking** through a clear life cycle; cancel before shipping.
6. Email/SMS notifications at key steps.

### Non-functional

| Quality | Target (from the canonical reference) |
|---|---|
| Order-placement API availability | **99.95 %** |
| Product page latency | p95 ≤ **400 ms** |
| Search latency | p95 ≤ **500 ms** |
| Oversold units | **0** |
| Double charges | **0** (idempotent payments) |
| Disaster recovery | Warm standby, RTO ≤ 30 min, RPO ≤ 5 min |

## 2. Back-of-envelope estimates

| What | Calculation | Result |
|---|---|---|
| Product views per second | 100,000,000 ÷ 86,400 | **≈ 1,160 /s** (sale peak ≈ 12,000 /s) |
| Searches per second | 20,000,000 ÷ 86,400 | **≈ 230 /s** (peak ≈ 2,300 /s) |
| Orders per second | 200,000 ÷ 86,400 | **≈ 2.3 /s** (sale peak **100 /s**) |
| Look-to-buy ratio | 100 M views ÷ 200 k orders | **500 : 1** |
| Catalog size | 10 M products × ~5 KB | **≈ 50 GB** |
| Product images | 10 M × 5 images × ~200 KB | **≈ 10 TB** |
| Order data | 200 k/day × ~2 KB × 365 | **≈ 150 GB/year** |
| Hot product cache | top 1 % = 100 k products × 5 KB | **≈ 500 MB** in Redis |

**What the numbers tell us:** two very different worlds live in one product. **Browsing** is huge, read-heavy and tolerant of slightly stale data → cache it hard. **Ordering** is tiny in volume but must be **correct every single time** → transactions, idempotency and careful state management. We design each world differently.

## 3. High-level architecture

```mermaid
flowchart LR
    Shopper["🛒 Shopper<br/>web and mobile"]
    subgraph Edge["Edge"]
        R53["Route 53"]
        CF["CloudFront<br/>+ WAF + Shield"]
    end
    subgraph Vpc["VPC — private app subnets (ECS Fargate)"]
        Alb["ALB"]
        Catalog["catalog-service"]
        Search["search-service"]
        Cart["cart-service"]
        Order["order-service"]
        Pay["payment-service"]
        Inv["inventory-service"]
        Notify["notification-service"]
        Reco["recommendation-service"]
    end
    subgraph Data["Isolated data subnets and managed stores"]
        Rds[("RDS PostgreSQL Multi-AZ<br/>catalog, orders,<br/>payments, inventory schemas")]
        Os[("OpenSearch<br/>products index")]
        Carts[("DynamoDB<br/>carts")]
        Redis[("ElastiCache Redis<br/>hot products, rate limits")]
    end
    Images["S3 product images<br/>via CloudFront"]
    Sns["SNS<br/>shopstack-order-events"]
    Queues["SQS queues<br/>inventory, payment,<br/>notification, analytics<br/>(each with a DLQ)"]
    Bus["EventBridge<br/>shopstack-bus"]
    Sage["SageMaker<br/>endpoint"]
    Provider["Payment provider<br/>(external)"]
    Mail["Email / SMS<br/>provider"]
    Shopper --> R53 --> CF --> Alb
    CF --> Images
    Alb --> Catalog
    Alb --> Search
    Alb --> Cart
    Alb --> Order
    Alb --> Reco
    Catalog --> Rds
    Catalog --> Redis
    Search --> Os
    Cart --> Carts
    Order --> Rds
    Order -->|"outbox relay"| Sns --> Queues
    Queues --> Inv
    Queues --> Pay
    Queues --> Notify
    Inv --> Rds
    Pay --> Rds
    Pay <-->|"charge + signed webhook"| Provider
    Notify --> Mail
    Catalog --> Bus --> Search
    Reco --> Sage
    class Shopper client
    class R53,CF edge
    class Alb network
    class Catalog,Search,Cart,Order,Pay,Inv,Notify,Reco compute
    class Rds,Os,Carts data
    class Redis cache
    class Images storage
    class Sns,Queues,Bus messaging
    class Sage compute
    class Provider,Mail external
    style Edge fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style Vpc fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Data fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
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

| Service | Owns | Store |
|---|---|---|
| `catalog-service` | Products, SKUs, categories, images | RDS (catalog schema) + Redis cache |
| `search-service` | Full-text search and filters | OpenSearch `products` index |
| `cart-service` | Shopping carts | DynamoDB `carts` |
| `order-service` | Orders, items, status history, outbox | RDS (orders schema) |
| `payment-service` | Payments, provider calls, webhooks | RDS (payments schema) |
| `inventory-service` | Stock levels and reservations | RDS (inventory schema) |
| `notification-service` | Emails and SMS | — (calls external providers) |
| `recommendation-service` | "Customers also bought…" | SageMaker endpoint |

Each service **owns its own data** — no service reads another's tables. They talk through APIs and events.

## 4. Deep dive A — browsing: catalog, search and cart

```mermaid
flowchart TB
    Shopper["Shopper types 'red running shoes'"]
    SearchSvc["search-service"]
    Os[("OpenSearch<br/>full-text + filters<br/>+ relevance ranking")]
    Detail["Opens a product"]
    CatalogSvc["catalog-service"]
    Redis[("Redis<br/>product page cache<br/>TTL 5 min + jitter")]
    Rds[("RDS catalog<br/>source of truth")]
    Bus["EventBridge<br/>catalog.product_updated"]
    Indexer["search indexer"]
    Shopper --> SearchSvc --> Os
    Detail --> CatalogSvc --> Redis
    CatalogSvc -->|"cache miss"| Rds
    Rds -.->|"price or stock changed"| Bus --> Indexer --> Os
    Bus -.->|"evict key"| Redis
    class Shopper,Detail client
    class SearchSvc,CatalogSvc,Indexer compute
    class Os,Rds data
    class Redis cache
    class Bus messaging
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

- **Search (ADR-016).** A SQL query like `WHERE title LIKE '%red shoes%'` cannot use an index, ignores spelling mistakes and cannot rank by relevance. **Amazon OpenSearch Service** is a search engine built for exactly this: typo tolerance, filters (brand, price range, size), facets ("Nike (120)") and sorting.
- **Keeping search fresh.** The catalog database is the **source of truth**. When a product changes, an `catalog.product_updated` event on **EventBridge** triggers the indexer to update OpenSearch and evict the Redis key. Search may lag by a second or two — fine for browsing.
- **Product pages** use **cache-aside** on Redis with a short TTL plus jitter (ADR-011). The price shown at checkout is always re-read from the database.
- **Carts** live in **DynamoDB** `carts` (`PK cart_owner_id`, `SK sku`): fast, scales during sales, and guest carts expire after 7 days via TTL. When a guest logs in, their guest cart is merged into their customer cart.

## 5. Deep dive B — placing an order, safely

Payment is the most sensitive step. Three ideas keep it safe:

1. **Idempotency key.** The app generates a unique `Idempotency-Key` per checkout attempt. If the shopper double-taps "Pay" or the network retries, the server sees the same key and returns the **same order** instead of creating a second one. The same key is passed to the payment provider, so the card is never charged twice.
2. **Transactional outbox (ADR-015).** The order row and an `outbox` row describing `order.placed` are written in **one database transaction**. A relay then publishes outbox rows to SNS. Either both happen or neither — we never save an order but "forget" to announce it.
3. **Only a verified result confirms an order.** Dropping a message on a queue does *not* mean the customer has paid. The order becomes `CONFIRMED` only after the provider's **signed webhook** has been verified.

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Shopper
        participant A as ShopStack app
    end
    box rgb(255,237,213) Services
        participant O as order-service
        participant I as inventory-service
        participant P as payment-service
    end
    box rgb(220,252,231) Data
        participant DB as RDS
    end
    box rgb(252,231,243) Messaging
        participant E as SNS order events and SQS
    end
    box rgb(243,244,246) External
        participant X as Payment provider
    end
    A->>O: POST /v1/orders with Idempotency-Key K1
    O->>DB: One transaction - insert order PENDING, items, outbox row
    O-->>A: 202 Accepted, order_id, PENDING
    O-)E: Outbox relay publishes order.placed
    E-)I: order.placed
    rect rgb(220,252,231)
        I->>DB: Conditional update - reserve stock if available
        DB-->>I: 1 row updated, reservation HELD for 15 min
    end
    I-)E: inventory.reserved
    E-)P: inventory.reserved
    P->>DB: Insert payment INITIATED with key K1
    P-)E: Order moves to PAYMENT_PROCESSING
    P->>X: Create charge with idempotency key K1
    X-->>P: Accepted, provider_ref
    X->>P: Signed webhook - payment succeeded
    P->>P: Verify signature and amount
    P->>DB: Payment SUCCEEDED
    P-)E: payment.succeeded
    E-)O: payment.succeeded
    O->>DB: Order CONFIRMED, history row
    E-)I: Commit reservation
    Note over A,X: App polls GET /v1/orders/order_id or receives a push - Order confirmed
```

Every arrow into a service from SNS/SQS can be **delivered more than once**, so each consumer is **idempotent**: reserving stock for an order that already holds a reservation does nothing; marking an already-`SUCCEEDED` payment as succeeded does nothing. Failed messages retry with backoff and land in a **DLQ** (`maxReceiveCount = 5`) with an alarm, so nothing silently disappears.

## 6. Deep dive C — never selling the last item twice

Two shoppers press "Buy" for the **last** pair of shoes at the same moment. A naive design reads "1 in stock" for both, then both subtract — and we have sold two shoes we do not have.

ShopStack makes the check and the change a **single atomic statement** (ADR-014):

```sql
UPDATE inventory
   SET available_qty = available_qty - :qty,
       reserved_qty  = reserved_qty  + :qty
 WHERE sku = :sku
   AND available_qty >= :qty;
-- 1 row updated  → reserved
-- 0 rows updated → out of stock
```

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Shoppers
        participant S1 as Shopper 1
        participant S2 as Shopper 2
    end
    box rgb(255,237,213) Service
        participant I as inventory-service
    end
    box rgb(220,252,231) Data
        participant DB as RDS inventory
    end
    Note over DB: SKU SHOE-42 available_qty = 1
    S1->>I: Reserve 1
    S2->>I: Reserve 1
    I->>DB: UPDATE where available_qty at least 1 (for shopper 1)
    I->>DB: UPDATE where available_qty at least 1 (for shopper 2)
    rect rgb(220,252,231)
        DB-->>I: Shopper 1 - 1 row updated, available now 0
    end
    rect rgb(255,228,230)
        DB-->>I: Shopper 2 - 0 rows updated, condition failed
    end
    I-->>S1: Reserved, continue to payment
    I-->>S2: Sorry, just sold out
```

The database serialises the two updates on that row, so exactly one wins. Reservations are **held for 15 minutes**; if payment does not complete, a sweeper releases them (`inventory.released`) and the stock goes back on sale.

## 7. Deep dive D — the order life cycle

```mermaid
stateDiagram-v2
    [*] --> PENDING : order placed
    PENDING --> PAYMENT_PROCESSING : stock reserved
    PENDING --> CANCELLED : out of stock or customer cancels
    PAYMENT_PROCESSING --> CONFIRMED : verified payment succeeded
    PAYMENT_PROCESSING --> PAYMENT_FAILED : payment declined or timed out
    PAYMENT_PROCESSING --> CANCELLED : customer cancels
    PAYMENT_FAILED --> PAYMENT_PROCESSING : customer retries
    PAYMENT_FAILED --> CANCELLED : no retry in 15 min
    CONFIRMED --> SHIPPED : handed to courier
    CONFIRMED --> CANCELLED : cancelled before shipping, refund
    SHIPPED --> DELIVERED : courier confirms
    DELIVERED --> [*]
    CANCELLED --> [*]
    classDef wait fill:#FCD34D,stroke:#B45309,color:#451A03
    classDef ok fill:#BEF264,stroke:#4D7C0F,color:#1A2E05
    classDef fail fill:#FDA4AF,stroke:#BE123C,color:#4C0519
    classDef move fill:#93C5FD,stroke:#1D4ED8,color:#172554
    class PENDING wait
    class PAYMENT_PROCESSING wait
    class CONFIRMED ok
    class DELIVERED ok
    class SHIPPED move
    class PAYMENT_FAILED fail
    class CANCELLED fail
```

A **state machine** lists every allowed move. Anything else — say, `DELIVERED → PENDING` — is rejected. Each change is written to `order_status_history` with a reason, which makes support questions ("why was my order cancelled?") easy to answer.

## 8. Deep dive E — recommendations

`recommendation-service` calls an **Amazon SageMaker** endpoint whose model is trained on order history and browsing events (fed through EventBridge into a training pipeline). If the endpoint is slow or down, the service **degrades gracefully** to a cached "bestsellers in this category" list — the page still loads (see [Chapter 25](25-resilience-and-rate-limiting.md)).

## 9. Data model (core tables)

```mermaid
erDiagram
    CUSTOMERS ||--o{ ORDERS : "places"
    ORDERS ||--|{ ORDER_ITEMS : "contains"
    ORDERS ||--o{ PAYMENTS : "paid by"
    ORDERS ||--o{ ORDER_STATUS_HISTORY : "moves through"
    ORDERS ||--o{ INVENTORY_RESERVATIONS : "holds"
    PRODUCTS ||--|{ SKUS : "has variants"
    SKUS ||--|| INVENTORY : "stocked as"
    CUSTOMERS {
        uuid customer_id PK
        string email UK
        string full_name
    }
    ORDERS {
        uuid order_id PK
        uuid customer_id FK
        string status
        bigint total_cents
        string currency
        string idempotency_key UK
    }
    ORDER_ITEMS {
        uuid order_id PK
        string sku PK
        int qty
        bigint unit_price_cents
    }
    PAYMENTS {
        uuid payment_id PK
        uuid order_id FK
        string provider_ref
        bigint amount_cents
        string status
        string idempotency_key UK
    }
    ORDER_STATUS_HISTORY {
        uuid history_id PK
        uuid order_id FK
        string from_status
        string to_status
        string reason
    }
    INVENTORY_RESERVATIONS {
        uuid reservation_id PK
        uuid order_id FK
        string sku
        int qty
        string status
        timestamp expires_at
    }
    PRODUCTS {
        uuid product_id PK
        string title
        string brand
        string status
    }
    SKUS {
        string sku PK
        uuid product_id FK
        bigint price_cents
    }
    INVENTORY {
        string sku PK
        int available_qty
        int reserved_qty
    }
```

Money is stored as **integer minor units** (`amount_cents`) plus a currency code — never floating-point numbers, which cannot represent values like 0.1 exactly.

## 10. Scaling and failure scenarios

| What happens if… | Effect | How the design copes |
|---|---|---|
| Flash sale: 10× traffic | Browsing load spikes | CloudFront + Redis absorb reads; ECS services auto-scale; SQS buffers orders so payment workers process at a steady pace |
| Shopper double-taps "Pay" | Two identical requests | Same `Idempotency-Key` → one order, one charge |
| Payment provider times out | Unknown result | Payment stays `INITIATED`; retry with the **same** key (safe); webhook or status poll settles it; never assume success |
| Payment declined | — | `PAYMENT_FAILED`; customer may retry; reservation released after 15 min |
| Inventory service is down | Orders queue up | Messages wait in SQS; nothing is lost; orders show `PENDING` a little longer |
| A poison message keeps failing | Could block processing | After 5 attempts it moves to the DLQ; alarm fires; engineers inspect and replay |
| SageMaker endpoint down | No personalised picks | Fallback to cached bestsellers |
| RDS primary fails | ~1–2 min of write errors | Multi-AZ automatic failover; app reconnects with retry |
| Region down | Store offline briefly | **Warm standby** in Singapore: promote RDS cross-region replica, scale up the smaller stack, Route 53 failover; RTO ≤ 30 min, RPO ≤ 5 min |

## 11. Trade-offs we accepted

- **Microservices** add operational complexity (more deployments, tracing, eventual consistency) but let teams scale and release independently — justified for a large store; a small shop should start as a monolith (see [Chapter 22](22-stateless-and-microservices.md)).
- **Asynchronous checkout** means the shopper briefly sees "processing" rather than an instant answer — the price of resilience to slow providers.
- **Eventual consistency in search** — a price change may take a second to show up in results; checkout always uses the database price.
- **One RDS engine, separate schemas** keeps operations simple while preserving data ownership; any service can later move to its own instance.

## 🎯 Interview tip

Do not try to design all eight services in equal depth. Sketch the whole map in two minutes, then say: *"The two places where correctness really matters are payments and inventory — let me go deep on those."* Explain **idempotency keys**, the **conditional update** for stock and the **order state machine**. That focus is exactly what interviewers look for.

## Key takeaways

> [!IMPORTANT]
> - Browsing (500 views per order) is read-heavy → **CloudFront, Redis, OpenSearch**; ordering is low-volume but must be **exactly right**.
> - **Idempotency keys** stop duplicate orders and double charges; every queue consumer is idempotent.
> - **Transactional outbox + SNS → SQS** reliably drives the asynchronous workflow; DLQs catch failures.
> - A **conditional atomic update** guarantees no overselling; reservations expire after 15 minutes.
> - Only a **verified** payment confirms an order; the **state machine** forbids illegal transitions.

## Quick check

1. Why is placing a "payment request" message in SQS not enough to mark an order as paid?
2. Two customers try to buy the last item at the same instant. What stops both from succeeding?
3. Why does ShopStack use OpenSearch for search instead of SQL `LIKE` queries?

<details><summary>Answer</summary>

1. A queued message only means work is *scheduled*. The charge could still be declined, time out or fail. The order is confirmed only after a **verified** success from the payment provider (signed webhook).
2. The reservation is one **atomic conditional update** (`… WHERE available_qty >= :qty`). The database applies the updates one at a time; the second finds `available_qty = 0`, updates 0 rows and is told the item is sold out.
3. `LIKE '%…%'` cannot use normal indexes (full scans), has no typo tolerance and no relevance ranking or facets. OpenSearch is purpose-built for fast full-text search with filters and ranking.

</details>

---
[← Previous: Design 3 — ChatPulse, a Real-Time Chat App](20-design-chat-app.md) · [Contents](README.md) · [Next: Stateless Servers and Microservices →](22-stateless-and-microservices.md)
