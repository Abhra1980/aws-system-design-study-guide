# Chapter 22 · Stateless Servers and Microservices

**Part 4 — Advanced Concepts** · ⏱️ ~9 min read

> [!NOTE]
> **In one line:** Stateless servers remember nothing between requests, so you can add or remove them freely; microservices split an application into small independent services — powerful, but only worth it when the team and the problem are big enough.

## The big idea

Two architecture questions come up in almost every design discussion:

1. **Where does "memory" of the user live?** If a server keeps a user's login or cart in its own RAM or disk, it is **stateful**. If every request carries what is needed (or the server fetches it from a shared store), the server is **stateless**.
2. **How big is each deployable piece?** One large application (**monolith**) or many small ones (**microservices**)?

These choices shape how easily you can scale (Chapter 3), deploy (Chapter 28) and recover from failures (Chapter 25).

## Real-life analogy

> [!TIP]
> **Stateless vs stateful — a bank counter.** At a stateful bank, only "your" cashier knows your case; if they go on a break, you wait. At a stateless bank, every cashier looks you up in the shared system using your token number — any free cashier can serve you, and the bank can open more counters at rush hour.
>
> **Monolith vs microservices — a food court.** A monolith is one big restaurant with one kitchen: simple to run, but if the kitchen floods, nobody eats. Microservices are a food court of independent stalls: the pizza stall can hire more staff on Friday nights without touching the juice bar — but now you need shared seating, cleaning and a way for stalls to coordinate.

## How it works

### Stateful versus stateless servers

```mermaid
flowchart TB
    subgraph Stateful["❌ Stateful: session in server memory"]
        U1["User logs in"]
        Lb1["Load balancer<br/>sticky sessions"]
        S1["Server A<br/>holds the session"]
        S2["Server B<br/>does not know the user"]
        U1 --> Lb1 --> S1
        Lb1 -.->|"if A dies, user is logged out"| S2
    end
    subgraph Stateless["✅ Stateless: any server can answer"]
        U2["User sends JWT<br/>with every request"]
        Lb2["Load balancer<br/>round robin"]
        A1["Server 1"]
        A2["Server 2"]
        A3["Server 3"]
        Shared[("Shared Redis<br/>cart, session data")]
        U2 --> Lb2
        Lb2 --> A1
        Lb2 --> A2
        Lb2 --> A3
        A1 --> Shared
        A2 --> Shared
        A3 --> Shared
    end
    class U1,U2 client
    class Lb1,Lb2 network
    class S1,S2 bad
    class A1,A2,A3 good
    class Shared cache
    style Stateful fill:#FFF1F2,stroke:#BE123C,stroke-width:2px
    style Stateless fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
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

How to make a server stateless:
- **Signed tokens.** After login, the user receives a **JWT** (JSON Web Token) — a small, tamper-proof, signed card that says who they are and when it expires. Any server can verify the signature without asking anyone. All four reference products use Amazon Cognito JWTs (ADR-003).
- **Shared session store.** Anything that must be remembered (a guest cart, a multi-step form) goes into a shared store such as ElastiCache for Redis or DynamoDB — never into one server's memory.
- **Files go to S3**, not the local disk.

Stateful components are not "bad" — databases, caches and WebSocket gateways are stateful by nature. The rule is: **keep the application tier stateless and push state into services designed to hold it.**

### Monolith versus microservices

```mermaid
flowchart LR
    subgraph Mono["Monolith — one deployable unit"]
        direction TB
        MonoApp["ShopStack app<br/>products + cart + orders +<br/>payments + users"]
        MonoDb[("One database")]
        MonoApp --> MonoDb
    end
    subgraph Micro["Microservices — independent units"]
        direction TB
        Gw["ALB / API Gateway"]
        Cat["catalog-service"]
        Ord["order-service"]
        Pay["payment-service"]
        Inv["inventory-service"]
        CatDb[("catalog data")]
        OrdDb[("orders data")]
        PayDb[("payments data")]
        InvDb[("inventory data")]
        Events["SNS / SQS events"]
        Gw --> Cat --> CatDb
        Gw --> Ord --> OrdDb
        Pay --> PayDb
        Inv --> InvDb
        Ord --> Events
        Events --> Pay
        Events --> Inv
    end
    class MonoApp,Cat,Ord,Pay,Inv compute
    class MonoDb,CatDb,OrdDb,PayDb,InvDb data
    class Gw network
    class Events messaging
    style Mono fill:#FFF7ED,stroke:#EA580C,stroke-width:2px
    style Micro fill:#EFF6FF,stroke:#2563EB,stroke-width:2px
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

| | Monolith | Microservices |
|---|---|---|
| Deploy | One unit; a small change redeploys everything | Each service deploys on its own |
| Scale | Scale the whole app together | Scale only the busy service (e.g. search during a sale) |
| Failure | A bug can take down everything | Failures can be contained — *if* you design for it |
| Data | One shared database, easy joins and transactions | Each service owns its data; cross-service consistency is eventual |
| Complexity | Low at the start | High: networking, tracing, versioning, security between services |
| Best for | New products, small teams, unclear boundaries | Large teams, clear business domains, very different scaling needs |

A popular middle path is the **modular monolith**: one deployable app, but organised internally into strict modules (catalog, orders, payments) with clear interfaces. When a module truly needs to scale or deploy independently, you lift it out as a service.

### When are microservices worth it?

```mermaid
flowchart TB
    Q1{"More than 2–3 teams<br/>working on the same app?"}
    Q2{"Parts with very different<br/>scaling or release needs?"}
    Q3{"Clear business boundaries<br/>(catalog, orders, payments)?"}
    Q4{"Team ready for tracing, CI/CD,<br/>on-call per service?"}
    Mono["Start with a<br/>modular monolith"]
    Micro["Microservices<br/>are justified"]
    Q1 -->|"no"| Q2
    Q1 -->|"yes"| Q3
    Q2 -->|"no"| Mono
    Q2 -->|"yes"| Q3
    Q3 -->|"no"| Mono
    Q3 -->|"yes"| Q4
    Q4 -->|"no"| Mono
    Q4 -->|"yes"| Micro
    class Q1,Q2,Q3,Q4 client
    class Mono compute
    class Micro good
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

| Building block | Role |
|---|---|
| **ECS on Fargate / EKS** | Run each microservice as its own containerised service (PicShare, ShopStack) |
| **Lambda** | Fine-grained event-driven functions (LinkLite, ChatPulse) |
| **ALB path routing / API Gateway** | One front door, many services (`/v1/orders` → order-service) |
| **SNS, SQS, EventBridge** | Asynchronous communication between services (Chapter 12) |
| **Cognito** | Issues JWTs so services stay stateless |
| **ElastiCache / DynamoDB** | Shared session and state stores |
| **X-Ray / OpenTelemetry** | Tracing a request across many services (Chapter 17) |

## Worked example

ShopStack started life (in our story) as a monolith running **20 copies** on a normal day. During a festival sale, search traffic grew **10×** while checkout grew only **3×**.

- **Monolith:** search was the busiest part, so the *whole* app had to grow 10× → **200 full copies**, each carrying payment, admin and order code that was mostly idle.
- **After extracting `search-service`:** say a normal day needs 12 small search tasks and 8 tasks for everything else. At peak, search grows 10× → **120 tasks**; the rest grows 3× → **24 tasks**. That is 144 *smaller* tasks instead of 200 large ones — and payment deployments no longer wait for search releases.

But the split also added work: an `outbox` table, idempotent consumers, a DLQ per queue, distributed tracing and per-service dashboards. That is the real price of microservices.

## Common mistakes

> [!WARNING]
> - **Storing sessions in server memory** and relying on sticky sessions — one server restart logs users out and blocks smooth scaling.
> - **Microservices on day one** for a three-person team. You get all the complexity, none of the benefit.
> - **Shared database between services.** It quietly re-creates a monolith: one schema change breaks five services.
> - **Chatty synchronous chains** (A calls B calls C calls D). Latency adds up and one failure cascades. Prefer events for non-urgent work.
> - **Splitting by technical layer** ("database service", "UI service") instead of by **business capability** (orders, payments).

## 🎯 Interview tip

When asked "monolith or microservices?", never answer with a single word. Say: *"It depends on team size, domain boundaries and scaling needs. For an early product I'd start with a modular monolith with a stateless tier; I'd extract services like search or payments when they need independent scaling or release cycles."* Then name the costs: distributed tracing, eventual consistency, and failure handling.

## Key takeaways

> [!IMPORTANT]
> - **Stateless** app servers make horizontal scaling and failover easy — use **JWTs** and **shared stores** (Redis, DynamoDB, S3).
> - Keep state in components built for it (databases, caches); keep the **application tier stateless**.
> - **Microservices** = independent deploy and scale per business capability, at the cost of operational complexity.
> - Each microservice **owns its data**; services communicate through APIs and events.
> - Microservices are **not automatically better** — match the architecture to the team and the problem.

## Quick check

1. A user is logged out every time the load balancer sends them to a different server. What is wrong and how do you fix it?
2. Give two costs of moving from a monolith to microservices.
3. Why is a shared database between microservices a problem?

<details><summary>Answer</summary>

1. Sessions are stored in each server's memory (stateful). Use signed tokens (JWT) and/or a shared session store such as ElastiCache for Redis so any server can handle any request.
2. Any two of: network calls between services (latency, failures), distributed tracing and monitoring, eventual consistency across services, more deployments and pipelines, security between services, versioning of APIs and events.
3. Services become coupled through the schema: one team's change can break others, and services can no longer scale or deploy independently — it is a monolith in disguise.

</details>

---
[← Previous: Design 4 — ShopStack, an E-commerce Platform](21-design-ecommerce.md) · [Contents](README.md) · [Next: Indexing, Sharding and the CAP Theorem →](23-indexing-sharding-cap.md)
