# Chapter 17 · Monitoring and Observability

**Part 2 — The AWS Toolbox** · ⏱️ ~9 min read

> [!NOTE]
> **In one line:** Monitoring tells you *that* something is wrong; observability — metrics, logs and traces — lets you work out *why*, and SLOs tell you *how much* "wrong" you can afford.

## The big idea

Imagine building the fastest, most scalable system in the world — and then running it blindfolded. When customers complain that "the app is slow", you would have no idea where to look. You need **eyes and ears** inside your system.

- **Monitoring** is watching a set of known signals and raising an alarm when one crosses a line. *"CPU above 80 % for 5 minutes — page the on-call engineer."*
- **Observability** is the wider ability to ask *new* questions about your system from the data it already produces, without shipping new code. *"Why are only Android users in Pune seeing slow checkouts since 3 pm?"*

Observability rests on **three pillars**:

| Pillar | Answers the question | Example |
|---|---|---|
| **Metrics** | *What* is happening, in numbers, over time? | Requests per second, error rate, p99 latency |
| **Logs** | *What exactly happened* at a moment? | `2026-12-10T09:30:01Z ERROR payment timeout order_id=…` |
| **Traces** | *Where* did one request travel, and how long did each hop take? | API 12 ms → cart 8 ms → database **2,400 ms** |

## Real-life analogy

> [!TIP]
> **Think of a hospital patient.**
> - The bedside monitor showing heart rate and blood pressure is **metrics** — numbers over time, with an alarm if they go out of range.
> - The nurse's notes ("10:05 — patient complained of chest pain") are **logs** — detailed events with timestamps.
> - Following the patient's journey from reception → X-ray → lab → doctor, noting how long each step took, is a **trace**.
> - The hospital's promise "emergency patients are seen within 15 minutes, 99 % of the time" is an **SLO**.

## How it works

### From signal to action

```mermaid
flowchart LR
    subgraph Apps["Your services"]
        Svc1["order-service<br/>OpenTelemetry SDK"]
        Svc2["Lambda functions"]
        Infra["ALB, RDS, DynamoDB,<br/>SQS (built-in metrics)"]
    end
    Col["ADOT collector<br/>(AWS Distro for OpenTelemetry)"]
    subgraph Backends["Where telemetry lands"]
        Cw["CloudWatch<br/>Metrics + Logs"]
        Xr["AWS X-Ray<br/>Traces"]
        Prom["Managed Prometheus<br/>(optional)"]
    end
    Dash["Dashboards<br/>CloudWatch / Grafana"]
    Alarm["CloudWatch alarm<br/>SLO burn-rate rule"]
    Sns["SNS topic"]
    Oncall["On-call engineer<br/>(email, chat, pager)"]
    Svc1 --> Col
    Svc2 --> Col
    Col --> Cw
    Col --> Xr
    Col --> Prom
    Infra --> Cw
    Cw --> Dash
    Prom --> Dash
    Cw --> Alarm --> Sns --> Oncall
    class Svc1,Svc2 compute
    class Infra network
    class Col,Cw,Xr,Prom,Dash,Alarm observe
    class Sns messaging
    class Oncall client
    style Apps fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
    style Backends fill:#ECFEFF,stroke:#0E7490,stroke-width:2px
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

**OpenTelemetry** (often shortened to OTel) is an open standard for producing metrics, logs and traces. You instrument your code once with the OTel SDK, and a **collector** forwards the data to whichever back-end you like — CloudWatch and X-Ray on AWS, or Prometheus (metrics) and Grafana (dashboards) in the open-source world. That keeps you from being locked into one vendor's agent.

### Finding the bottleneck with a trace

A customer says checkout is slow. Metrics say overall latency is up. A **distributed trace** shows exactly which hop is guilty:

```mermaid
flowchart LR
    Client["📱 Checkout tap<br/>total 2,530 ms"]
    Api["API Gateway / ALB<br/>15 ms"]
    Order["order-service<br/>40 ms own work"]
    Cart["cart-service<br/>25 ms"]
    Inv["inventory-service<br/>30 ms"]
    Db["RDS query<br/>2,400 ms 🔥<br/>missing index"]
    Client --> Api --> Order
    Order --> Cart
    Order --> Inv --> Db
    class Client client
    class Api edge
    class Order,Cart,Inv good
    class Db bad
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

Without the trace, teams argue ("it's the network!", "it's the API!"). With it, the answer is obvious in seconds: one database query is missing an index (see [Chapter 23](23-indexing-sharding-cap.md)).

### SLI → SLO → SLA, the reliability ladder

```mermaid
flowchart TB
    Sli["SLI — Service Level Indicator<br/>What we measure<br/>e.g. % of redirects that succeed"]
    Slo["SLO — Service Level Objective<br/>Our internal target<br/>e.g. 99.95 % over 30 days"]
    Sla["SLA — Service Level Agreement<br/>Promise to customers, with penalties<br/>e.g. 99.9 % or service credits"]
    Budget["Error budget<br/>100 % minus SLO<br/>= how much failure we can 'spend'"]
    Sli --> Slo --> Sla
    Slo --> Budget
    class Sli observe
    class Slo good
    class Sla client
    class Budget bad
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

- **SLI** — a measurement, always a ratio or a percentile: "successful requests ÷ total requests", "p99 latency".
- **SLO** — the target you hold yourself to. Internal. Usually *stricter* than the SLA so you get warned before you break a promise.
- **SLA** — a contract with customers. Breaking it costs money (refunds, credits).
- **Error budget** — the failure you are *allowed*. If you have budget left, ship features faster. If it is used up, slow down and fix reliability.

## On AWS

| Need | Service | Notes |
|---|---|---|
| Metrics | **CloudWatch Metrics** | Built-in for EC2, ALB, Lambda, RDS, DynamoDB, SQS…; custom metrics via the SDK or Embedded Metric Format |
| Logs | **CloudWatch Logs** + Logs Insights | Search and graph logs with a query language; set retention to control cost |
| Alarms | **CloudWatch Alarms** | Threshold or anomaly-detection alarms → SNS → email, chat, pager |
| Dashboards | **CloudWatch Dashboards** / **Amazon Managed Grafana** | One screen per product: traffic, errors, latency, saturation |
| Traces | **AWS X-Ray** | Service map and per-request timelines |
| Open standard | **ADOT** (AWS Distro for OpenTelemetry) | One instrumentation, many back-ends |
| Prometheus | **Amazon Managed Service for Prometheus** | Popular with EKS teams |
| Audit | **CloudTrail** | Who called which AWS API (security, not performance) |

A handy checklist for *what* to graph is the **four golden signals**: **latency**, **traffic**, **errors** and **saturation** (how "full" a resource is — CPU, memory, queue depth, connection count).

## Worked example

LinkLite's redirect SLO is **99.95 %** success over a rolling 30 days (from the canonical reference).

- 30 days × 24 h × 60 min = **43,200 minutes**.
- Error budget = 0.05 % of 43,200 = **21.6 minutes** of total outage per month — or the equivalent in partial failures.
- In requests: 100 M redirects/day × 30 = 3 billion redirects/month. 0.05 % of 3 billion = **1.5 million** failed redirects allowed per month.

Alarm design: rather than alarming on "one error", alarm on the **burn rate** — how fast the budget is being consumed. If the last hour's error rate would empty the whole monthly budget in under two days, page someone now. If it would take two weeks, open a ticket for working hours.

| Product | SLO (from the canonical reference) | Monthly budget (time) |
|---|---|---|
| LinkLite redirects | 99.95 % | 21.6 min |
| PicShare API | 99.9 % | 43.2 min |
| ShopStack order placement | 99.95 % | 21.6 min |

## Common mistakes

> [!WARNING]
> - **Alerting on everything.** Hundreds of noisy alarms train people to ignore them. Alert on symptoms users feel (errors, latency), not on every CPU blip.
> - **Logs without structure.** Plain sentences are hard to search. Log JSON with fields like `order_id`, `user_id`, `trace_id`.
> - **No trace ID in logs.** Put the trace ID into every log line so you can jump from a slow trace to its exact logs.
> - **Infinite log retention.** Logs cost money. Keep hot logs 14–30 days, archive the rest to S3.
> - **Averages instead of percentiles.** An average of 100 ms can hide 1 % of users waiting 5 seconds. Track p95 and p99.
> - **Setting SLO = 100 %.** Nothing is perfect; a 100 % target leaves no room to ever deploy.

## 🎯 Interview tip

After presenting a design, say: *"For observability I'd instrument every service with OpenTelemetry, send metrics and logs to CloudWatch and traces to X-Ray, build a dashboard on the four golden signals, and alert on SLO burn rate — for example, a 99.95 % redirect success SLO."* Then name **one concrete metric per component** — queue depth for SQS, `ReplicaLag` for read replicas, cache hit ratio for Redis. Specific metrics show real operational experience.

## Key takeaways

> [!IMPORTANT]
> - **Metrics** say *what*, **logs** say *what exactly*, **traces** say *where*.
> - CloudWatch (metrics, logs, alarms, dashboards) + X-Ray (traces) + OpenTelemetry (portable instrumentation) is the standard AWS kit.
> - **SLI** is the measurement, **SLO** the internal target, **SLA** the customer contract; the gap to 100 % is your **error budget**.
> - Graph the four golden signals: latency, traffic, errors, saturation — using percentiles, not averages.
> - Alert on user-visible symptoms and burn rate, not on noise.

## Quick check

1. Users say "search is slow sometimes". Which pillar helps you find the exact slow component?
2. What is the monthly error budget, in minutes, for a 99.9 % availability SLO?
3. Why should an SLO usually be stricter than the SLA?

<details><summary>Answer</summary>

1. **Traces** (X-Ray / OpenTelemetry) — they show each hop's duration for a single request.
2. 0.1 % of 43,200 minutes = **43.2 minutes**.
3. So the team gets warned and can react **before** breaking a promise that carries financial penalties.

</details>

---
[← Previous: Security on AWS](16-security.md) · [Contents](README.md) · [Next: Design 1 — LinkLite, a URL Shortener →](18-design-url-shortener.md)
