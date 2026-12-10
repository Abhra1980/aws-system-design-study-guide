# Chapter 15 · Route 53 and API Gateway

**Part 2 — The AWS Toolbox** · ⏱️ ~9 min read

> [!NOTE]
> **In one line:** Route 53 turns names like `api.lnk.example` into addresses and can steer users to the nearest or healthiest copy of your app, while API Gateway is a managed front door for your APIs that handles authentication, throttling and routing to your backend.

## The big idea

Before any request reaches your load balancer or function, two things must happen:

1. The user's device must find **where** your application lives. Humans type names; computers need IP addresses. Translating one to the other is the job of **DNS (Domain Name System)**. **Amazon Route 53** is AWS's managed DNS service — and it can do much more than translate: it can choose between regions based on latency, health or location.
2. The request must pass through a **front door** that checks who is calling, limits abuse, validates the input and forwards it to the right code. For APIs, **Amazon API Gateway** is that managed front door.

## Real-life analogy

> [!TIP]
> - **Route 53 is a smart phone directory with a receptionist.** You ask for "Pizza Corner" and she gives you the number of the **nearest open branch** — and if one branch is closed today, she quietly gives you another.
> - **API Gateway is a hotel front desk.** It checks your ID (authentication), makes sure the lobby is not overcrowded (throttling), confirms your booking details are complete (validation), and sends you to the right room (integration). Guests never wander the corridors on their own.

## How it works

### DNS in four hops

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant B as Browser
        participant R as DNS resolver of ISP
    end
    box rgb(237,233,254) DNS
        participant Root as Root and TLD servers
        participant R53 as Route 53 hosted zone
    end
    B->>R: Where is api.lnk.example
    R->>Root: Who handles lnk.example
    Root-->>R: Route 53 name servers
    R->>R53: Record for api.lnk.example
    rect rgb(220,252,231)
        R53-->>R: Address of nearest healthy endpoint
    end
    R-->>B: Answer cached for its TTL
    B->>B: Connect to that address
```

The answer is **cached** for the record's **TTL** (time to live). A long TTL means fewer lookups; a short TTL (e.g. 60 seconds) means faster failover when you change where traffic goes.

**Record types to know:** `A` (name → IPv4), `AAAA` (name → IPv6), `CNAME` (name → another name), **alias** (AWS-specific: name → an AWS resource such as CloudFront, an ALB or API Gateway; works at the root of a domain and alias queries to AWS resources are free), `MX` (mail), `TXT` (verification and policies).

### Routing policies — Route 53's superpower

| Policy | What it does | Example |
|---|---|---|
| **Simple** | One answer for everyone | A small website |
| **Weighted** | Split traffic by percentage | Send 10 % to a new version, 90 % to the old |
| **Latency-based** | Send each user to the region with the lowest measured latency | Indian users → Mumbai, Southeast Asian users → Singapore |
| **Failover** | Primary/secondary with health checks | If Mumbai is unhealthy, answer with Singapore |
| **Geolocation** | Answer by the user's country or continent | EU users → EU region for data rules |
| **Geoproximity** | By distance, with an adjustable bias | Shift more traffic to a bigger region |
| **Multivalue answer** | Return several healthy IPs | Simple client-side load spreading |
| **IP-based** | Answer by the user's IP range | Route a partner network specially |

**Health checks** let Route 53 test your endpoints every 10 or 30 seconds and stop answering with unhealthy ones — DNS-level failover across regions.

```mermaid
flowchart LR
    In["User in India"] --> R53["Route 53<br/>latency-based routing<br/>+ health checks"]
    Sg["User in Singapore"] --> R53
    R53 -->|"lowest latency for India"| Mum["ap-south-1 Mumbai<br/>healthy"]
    R53 -->|"lowest latency for SE Asia"| Sin["ap-southeast-1 Singapore<br/>healthy"]
    Hc["Health checker"] -.->|"probe /health every 10 s"| Mum
    Hc -.->|"probe /health every 10 s"| Sin
    Mum -.->|"if unhealthy, all users go to Singapore"| Sin
    class In,Sg client
    class R53 edge
    class Mum,Sin compute
    class Hc observe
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

### API Gateway — the managed front door

Imagine a mobile app calling your backend. Instead of exposing servers directly, the request first reaches **API Gateway**, which runs a pipeline of checks before your code ever executes:

```mermaid
flowchart LR
    Mobile["Mobile app"] --> Waf["AWS WAF<br/>block malicious requests"]
    Waf --> Gw["API Gateway"]
    Gw --> Auth{"Authorizer<br/>valid JWT?"}
    Auth -->|"no"| Deny["401 Unauthorized"]
    Auth -->|"yes"| Thr{"Within rate limit?"}
    Thr -->|"no"| Slow["429 Too Many Requests"]
    Thr -->|"yes"| Val{"Request body valid?"}
    Val -->|"no"| Bad["400 Bad Request"]
    Val -->|"yes"| Int["Integration"]
    Int --> Fn["Lambda function"]
    Int --> Http["HTTP backend<br/>ALB or service"]
    Int --> Aws["AWS service<br/>e.g. SQS"]
    Cog["Amazon Cognito<br/>issues JWTs"] -.-> Auth
    class Mobile client
    class Waf,Cog security
    class Gw,Int edge
    class Auth,Thr,Val edge
    class Deny,Slow,Bad bad
    class Fn,Http compute
    class Aws messaging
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

Depending on the API type and configuration, API Gateway provides: **authentication** (Cognito/JWT authorizers, custom Lambda authorizers, IAM), **integrations** (Lambda, HTTP backends, other AWS services), **throttling** (requests per second with bursts), **usage plans and API keys** for partners, **request validation**, response **caching** (REST APIs), request/response transformation, custom domains and stages (`dev`, `prod`).

**Throttling is a safety valve, not a guarantee.** API Gateway throttling works on a best-effort basis and is applied per account and region, per stage or per client. It does not promise an exact hard ceiling at every instant. Your backend still needs its own protections — sensible timeouts, queue buffers, database connection limits and application-level rate limits ([Chapter 25](25-resilience-and-rate-limiting.md)). Add **AWS WAF** in front to block malicious patterns and abusive IPs.

## On AWS

| API Gateway type | Best for | Notes |
|---|---|---|
| **REST API** | Feature-rich public APIs | Usage plans, API keys, request validation, response caching, WAF integration |
| **HTTP API** | Simple, low-cost, low-latency APIs | Cheaper and faster; fewer features; JWT authorizers built in |
| **WebSocket API** | Real-time two-way connections | Chat, live dashboards; routes like `$connect`, `$disconnect`, custom routes |

Default account-level throttling is generous (thousands of requests per second per region, with a burst allowance) and can be raised on request. Route 53, for its part, is designed for extremely high availability and is the only AWS service with a **100 % availability SLA**.

## Worked example

**LinkLite** puts both services to work:

1. `api.lnk.example` and `lnk.example` are **alias records** in a Route 53 hosted zone.
2. LinkLite runs **active-active** in Mumbai and Singapore. Route 53 uses **latency-based routing** with **health checks**, so each user reaches the faster region, and if one region fails its records are withdrawn within about a minute (with a 60-second TTL).
3. In each region, the request flows through CloudFront and WAF into an **API Gateway REST API**:
   - `POST /v1/links` requires a **Cognito JWT**; the request body is validated (must contain `long_url`); a **usage plan** limits each API key to 100 requests per second.
   - `GET /{short_code}` is public and lightly throttled per client, with WAF rate-based rules catching scrapers.
4. API Gateway invokes the Lambda functions that talk to ElastiCache and DynamoDB ([Chapter 18](18-design-url-shortener.md)).

**ChatPulse** uses an **API Gateway WebSocket API**: `$connect` validates the user's JWT, `sendMessage` invokes a Lambda, and the backend pushes messages to connected users through API Gateway's connection management API ([Chapter 20](20-design-chat-app.md)).

## Common mistakes

> [!WARNING]
> - **Very long DNS TTLs** on records you may need to fail over — clients keep using the dead address for hours.
> - **Failover routing without health checks** — Route 53 cannot fail over if it does not know something is down.
> - **Treating API Gateway throttling as a hard security limit.** Add WAF rules and application-level protection.
> - **Doing authentication inside every Lambda** instead of using an authorizer once at the gateway.
> - **Choosing REST API by habit** when an HTTP API would be cheaper and faster for a simple proxy.

## 🎯 Interview tip

For any multi-region design, mention Route 53 explicitly: "**Latency-based routing with health checks** across two regions, 60-second TTLs, so users get the nearest region and we fail over automatically." For any public API, mention the front door: "API Gateway with a **Cognito JWT authorizer**, **request validation**, **throttling with usage plans** and **WAF** — plus application-level limits because gateway throttling is best-effort."

## Key takeaways

> [!IMPORTANT]
> - DNS translates names into addresses; Route 53 is AWS's managed, highly available DNS.
> - Routing policies: simple, weighted, latency, failover, geolocation, geoproximity, multivalue, IP-based.
> - Health checks + short TTLs enable automatic cross-region failover.
> - API Gateway is a managed front door: auth, validation, throttling, caching, integrations (REST, HTTP, WebSocket).
> - Throttling is best-effort — keep backend and WAF protections too.

## Quick check

**1. You want to send 5 % of users to a new version of your site. Which Route 53 policy?**

<details><summary>Answer</summary>

Weighted routing — for example weight 95 for the current version and 5 for the new one.

</details>

**2. Why use an alias record instead of a CNAME for `lnk.example` pointing at CloudFront?**

<details><summary>Answer</summary>

A CNAME is not allowed at the root (apex) of a domain, but an alias record is. Alias records also point directly at AWS resources and queries to them are free.

</details>

**3. Name three things API Gateway can do before your Lambda runs.**

<details><summary>Answer</summary>

Any three of: authenticate the caller (JWT/Cognito, Lambda or IAM authorizers), throttle requests, validate the request, apply usage plans and API keys, serve a cached response (REST APIs), transform the request, and be protected by AWS WAF.

</details>

---
[← Previous: Networking — VPC, Subnets and 3-Tier Architecture](14-networking-vpc.md) · [Contents](README.md) · [Next: Security →](16-security.md)
