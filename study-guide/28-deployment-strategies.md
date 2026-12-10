# Chapter 28 · Deployment Strategies — Rolling, Blue/Green, Canary

**Part 4 — Advanced Concepts** · ⏱️ ~9 min read

> [!NOTE]
> **In one line:** Deployment strategies let you release new versions without switching the lights off — replace servers a few at a time (rolling), flip between two full environments (blue/green), or let a small slice of users try the new version first (canary).

## The big idea

Shipping new code is one of the riskiest moments in a system's life — a large share of incidents start right after a change. A deployment strategy answers three questions:

1. **Will users notice downtime** while we deploy?
2. **How many users are exposed** if the new version is broken?
3. **How fast can we go back** to the old version?

## Real-life analogy

> [!TIP]
> Imagine updating the menu at a **restaurant chain**:
> - **Rolling:** change the menu at a few branches each day until all are done. The chain never closes, but for a while some branches have the old menu and some the new.
> - **Blue/green:** set up a complete second kitchen with the new menu, taste-test it, then send all diners there at once. If something tastes wrong, send everyone back to the old kitchen.
> - **Canary:** offer the new dish to 5 % of diners first and watch their faces. If they're happy, offer it to more; if not, quietly take it off the menu. (The name comes from miners who carried canaries as an early warning.)

## How it works

### Rolling deployment

```mermaid
flowchart LR
    subgraph Step1["Step 1"]
        A1["v1"]
        A2["v1"]
        A3["v1"]
        A4["v1"]
    end
    subgraph Step2["Step 2"]
        B1["v2 ✨"]
        B2["v2 ✨"]
        B3["v1"]
        B4["v1"]
    end
    subgraph Step3["Step 3"]
        C1["v2 ✨"]
        C2["v2 ✨"]
        C3["v2 ✨"]
        C4["v2 ✨"]
    end
    Step1 -->|"replace a batch,<br/>wait for health checks"| Step2 -->|"next batch"| Step3
    class A1,A2,A3,A4,B3,B4 compute
    class B1,B2,C1,C2,C3,C4 good
    style Step1 fill:#FFF7ED,stroke:#EA580C,stroke-width:2px
    style Step2 fill:#FEFCE8,stroke:#CA8A04,stroke-width:2px
    style Step3 fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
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

Old instances are replaced in **batches** while enough healthy capacity keeps serving traffic. No second environment is needed. Downsides: for a while **two versions run side by side** (they must be compatible), and rolling back means rolling forward again with the old version — not instant.

### Blue/green deployment

```mermaid
flowchart TB
    Users["👥 Users"]
    Alb["ALB listener"]
    subgraph Blue["🔵 BLUE — current version v1"]
        TgB["Target group blue<br/>v1 tasks"]
    end
    subgraph Green["🟢 GREEN — new version v2"]
        TgG["Target group green<br/>v2 tasks, tested via<br/>a test listener first"]
    end
    Users --> Alb
    Alb -->|"100 % today"| TgB
    Alb -.->|"switch: 100 % after tests pass"| TgG
    TgG -.->|"problem? switch back instantly"| TgB
    class Users client
    class Alb network
    class TgB edge
    class TgG good
    style Blue fill:#EFF6FF,stroke:#2563EB,stroke-width:2px
    style Green fill:#F0FDF4,stroke:#15803D,stroke-width:2px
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

The new version is deployed to a **complete, separate** environment (green), tested there, then traffic is switched in one move. Rollback = switch back, usually in seconds. The catch: you pay for **double capacity** during the release, and rollback is only safe if the old version still works with the **current data and configuration** — a database change that the old version cannot read breaks the escape hatch.

### Canary deployment

```mermaid
flowchart LR
    Deploy["Deploy v2"]
    Five["5 % of traffic → v2<br/>95 % stays on v1"]
    Watch{"10 minutes of metrics:<br/>errors, latency, business KPIs OK?"}
    Full["Shift 100 % → v2 ✅"]
    Roll["Automatic rollback<br/>100 % → v1 ❌"]
    Alarm["CloudWatch alarms"]
    Deploy --> Five --> Watch
    Alarm --> Watch
    Watch -->|"yes"| Full
    Watch -->|"no"| Roll
    class Deploy client
    class Five compute
    class Watch network
    class Alarm observe
    class Full good
    class Roll bad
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

Only a small slice of real traffic meets the new version first. If the metrics stay healthy, the share grows (in one step or several, e.g. 5 % → 25 % → 100 %). If not, the rollout stops and traffic returns to the old version — ideally **automatically**, triggered by alarms.

### Side by side

| | Rolling | Blue/green | Canary |
|---|---|---|---|
| Extra capacity needed | Little (one batch) | Double, briefly | Small |
| Users exposed to a bad release | Grows batch by batch | All, after the switch (but tested first) | Only the canary slice (e.g. 5 %) |
| Rollback speed | Slow (redeploy old version) | Seconds (switch back) | Fast (shift weight back) |
| Two versions live at once? | Yes | Briefly, during testing | Yes, by design |
| Complexity | Low | Medium | Medium–high (needs good metrics) |
| Used in this package for | Queue workers | ECS APIs (ShopStack, PicShare) | Lambda (LinkLite, ChatPulse) |

That last row is ADR-021: **blue/green for ECS APIs, canary (5 % for 10 minutes, then 100 %) for Lambda, rolling for workers**.

### Making database changes safe: expand and contract

Blue/green and canary assume old and new code can share one database. Use the **expand/contract** pattern:
1. **Expand** — add the new column/table in a backward-compatible way (old code ignores it).
2. **Deploy** new code that writes both old and new shapes and reads the new one.
3. **Migrate** existing data in the background.
4. **Contract** — once no old code remains, remove the old column in a later release.

Never rename or drop a column in the same release that stops using it.

## On AWS

| Strategy | How to do it on AWS |
|---|---|
| Rolling on ECS | Service deployment settings `minimumHealthyPercent` / `maximumPercent` + ALB health checks + deployment circuit breaker with rollback |
| Rolling on EKS | Kubernetes `RollingUpdate` with `maxSurge` / `maxUnavailable` |
| Rolling on EC2 | Auto Scaling **instance refresh** |
| Blue/green on ECS | **AWS CodeDeploy** with two ALB target groups, an optional test listener, and automatic rollback on alarms |
| Canary on Lambda | Lambda **versions + aliases** with weighted traffic; **CodeDeploy** deployment configs (a custom 5 % / 10-minute canary) with CloudWatch alarm rollback |
| Feature flags | **AWS AppConfig** — turn features on gradually without redeploying |
| Pipeline | GitHub Actions (OIDC to AWS) → build → push to ECR → CodeDeploy / Terraform |

## Worked example

LinkLite's redirect Lambda serves up to **12,000 requests/s**. A new version has a bug that fails every request.

- **All-at-once release:** in the 2 minutes it takes to notice and roll back, 12,000 × 120 ≈ **1.44 million** failed redirects — almost the entire monthly error budget of 1.5 million (Chapter 17).
- **Canary at 5 %:** 600 requests/s reach the new version. The error-rate alarm fires within about 2 minutes → 600 × 120 ≈ **72,000** failures, then CodeDeploy rolls back automatically. That uses under **5 %** of the monthly budget.

The canary turned a near-SLO-breach into a minor blip.

## Common mistakes

> [!WARNING]
> - **Deploying without health checks** — the platform cannot tell a broken task from a healthy one.
> - **Canary without metrics** — if nobody (and no alarm) is watching, a canary is just a slow full release.
> - **Breaking database changes** that make rollback impossible — use expand/contract.
> - **Tearing down blue immediately** after the switch — keep it for a safe rollback window.
> - **Big-bang releases** of many changes at once — small, frequent releases are easier to verify and revert.

## 🎯 Interview tip

When asked "how would you deploy this?", tie the strategy to the component: *"Blue/green with CodeDeploy for the ECS API so rollback is a single switch; a 5 % canary for 10 minutes on the Lambda alias with alarm-based rollback; rolling updates for queue workers; and expand/contract for schema changes."* Mentioning **automatic rollback on alarms** shows production experience.

## Key takeaways

> [!IMPORTANT]
> - **Rolling** replaces instances in batches — cheap, simple, slower rollback.
> - **Blue/green** switches between two full environments — instant rollback, double capacity briefly, data must stay compatible.
> - **Canary** exposes a small percentage first and grows on healthy metrics — smallest blast radius.
> - Use **health checks, alarms and automatic rollback**; make DB changes with **expand/contract**.
> - In this package: blue/green for ECS APIs, canary for Lambda, rolling for workers (ADR-021).

## Quick check

1. Which strategy gives the fastest rollback, and why?
2. Why can a blue/green rollback fail even though the blue environment still exists?
3. What must be in place for a canary release to be useful?

<details><summary>Answer</summary>

1. **Blue/green** — the old environment is still running, so rollback is just switching traffic back.
2. If the new version changed data or configuration in a way the old version cannot handle (e.g. a dropped or renamed column), switching back breaks the old version too.
3. Good **metrics and alarms** (errors, latency, business KPIs) on the canary traffic, plus an automatic or well-practised rollback action.

</details>

---
[← Previous: Cost Optimisation](27-cost-optimization.md) · [Contents](README.md) · [Next: Your 4-Week Plan and the Interview Framework →](29-four-week-plan-and-interview-framework.md)
