# Chapter 5 · Auto Scaling Groups

**Part 2 — The AWS Toolbox** · ⏱️ ~8 min read

> [!NOTE]
> **In one line:** An Auto Scaling group automatically adds EC2 instances when demand rises, removes them when it falls, and replaces any that break — always staying between a minimum and maximum you set.

## The big idea

In the last chapter we launched servers by hand. That works for a demo, but production traffic goes up and down all day: quiet at 4 am, busy at lunch, crazy during a festival sale. Nobody wants to wake up at midnight to click "launch instance".

An **Auto Scaling group (ASG)** is a manager for a fleet of identical EC2 instances. You tell it three numbers:

| Setting | Meaning | Example |
|---|---|---|
| **Minimum capacity** | Never run fewer than this, even at 4 am | 2 |
| **Desired capacity** | How many to run right now (the ASG adjusts this) | 2 |
| **Maximum capacity** | Never run more than this, protecting your budget | 10 |

Then you give it **scaling policies** — rules such as "keep average CPU around 50 %". When the measured value climbs above the target, the ASG launches more instances; when demand drops, it terminates extras, but never below the minimum. This is **automatic scaling**: performance stays steady and you only pay for capacity you actually need.

The ASG also does something just as valuable: **self-healing**. If an instance fails its health check, the ASG terminates it and launches a fresh replacement.

## Real-life analogy

> [!TIP]
> **Billing counters at a supermarket.** The manager always keeps at least two counters open (minimum). When the queues get long, more cashiers are called in (scale out). When the store is quiet, some go on break (scale in). There are only ten counters in the building (maximum). And if a card machine breaks, that counter is closed and another one opens (self-healing).

## How it works

```mermaid
flowchart LR
    Users["Shoppers"] --> Alb["Application Load Balancer"]
    subgraph Asg["Auto Scaling group · min 2 · desired 4 · max 10"]
        direction TB
        subgraph AzA["ap-south-1a"]
            I1["Instance 1"]
            I2["Instance 2"]
        end
        subgraph AzB["ap-south-1b"]
            I3["Instance 3"]
            I4["Instance 4"]
        end
    end
    Alb --> I1
    Alb --> I2
    Alb --> I3
    Alb --> I4
    I1 -.->|"metrics"| Cw["CloudWatch<br/>average CPU 72 %"]
    I3 -.->|"metrics"| Cw
    Cw -->|"above 50 % target"| Policy["Target tracking policy"]
    Policy -->|"launch 2 more"| Asg
    Lt["Launch template<br/>AMI, type, security group"] --> Asg
    class Users client
    class Alb network
    class I1,I2,I3,I4 compute
    class Cw observe
    class Policy good
    class Lt security
    style Asg fill:#FFF7ED,stroke:#EA580C,stroke-width:2px
    style AzA fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style AzB fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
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

Here is what happens, step by step, when traffic rises:

```mermaid
sequenceDiagram
    autonumber
    box rgb(255,237,213) Compute
        participant Fleet as Running instances
        participant Asg as Auto Scaling group
        participant New as New instance
    end
    box rgb(207,250,254) Monitoring
        participant Cw as CloudWatch
    end
    box rgb(219,234,254) Network
        participant Alb as Load balancer
    end
    Fleet->>Cw: Report CPU every minute
    rect rgb(254,243,199)
        Cw->>Asg: CPU above target for several minutes
        Asg->>New: Launch from launch template
        New->>New: Boot and run start-up script
    end
    Asg->>Alb: Register new instance
    Alb->>New: Health check GET /health
    New-->>Alb: 200 OK
    rect rgb(220,252,231)
        Alb->>New: Start sending real traffic
    end
    Note over Fleet,New: Load per instance falls back toward the target
```

### Scaling policy types

| Policy | How it decides | Example |
|---|---|---|
| **Target tracking** | Keeps a metric near a target, like a thermostat | "Average CPU = 50 %" or "1,000 requests per instance" |
| **Step scaling** | Adds/removes set amounts at thresholds | CPU > 70 %: +2; CPU > 90 %: +4 |
| **Scheduled scaling** | Changes capacity at known times | Set desired = 12 at 11:45 before a 12:00 flash sale |
| **Predictive scaling** | Learns daily/weekly patterns and scales ahead of time | Every weekday at 9 am traffic triples |

## On AWS

- A **launch template** describes each instance: AMI, instance type, security group, IAM role, user data. Every new instance is a perfect copy — no hand-made servers.
- ASGs spread instances across **multiple Availability Zones** automatically, so one AZ outage does not take you down.
- **Health checks:** by default the ASG uses EC2 status checks (is the machine alive?). Turn on **ELB health checks** so it also replaces instances whose *application* is broken even though the machine is running.
- **Warm-up and cooldown:** a new instance needs time to boot. The ASG waits for it to warm up before counting its metrics, which avoids over-reacting.
- **Choose the right metric.** CPU is only a proxy. A queue worker is better scaled on **messages waiting per instance** (from SQS); a web tier often on **requests per target** (from the ALB). You can publish **custom CloudWatch metrics** for anything your business cares about.
- Containers and Lambda have the same idea built in: **ECS service auto scaling** adjusts task counts; Lambda scales by running more copies of a function.

## Worked example

**ShopStack's Diwali sale** begins at 12:00 noon. Normal traffic needs 4 instances; the sale needs around 20.

1. ASG settings: **min 2, desired 4, max 24**, spread across `ap-south-1a`, `1b` and `1c`.
2. **Scheduled action:** at 11:30, set desired capacity to 16 — servers are warm *before* the rush, because reactive scaling takes a few minutes.
3. **Target tracking:** keep `RequestCountPerTarget` at about 1,000 requests per minute per instance. If the sale is even bigger than expected, the ASG keeps adding instances up to 24.
4. At 15:00 traffic fades; target tracking gradually scales in, never dropping below 2.
5. During the sale, one instance runs out of memory and its `/health` check fails. The ALB stops sending it traffic and the ASG replaces it — no human involved.

## Common mistakes

> [!WARNING]
> - **Minimum capacity of 1.** That single instance is a single point of failure. Use at least 2, in different AZs.
> - **Scaling only on CPU** when the real bottleneck is memory, connections or queue length.
> - **Relying on reactive scaling for a known spike.** New instances need minutes to boot; schedule capacity ahead of planned events.
> - **Slow boot scripts.** If each instance spends 8 minutes installing software, scaling is always late. Bake software into the AMI or use containers.
> - **No maximum (or a huge one).** A bug or attack can scale you into a shocking bill.
> - **Keeping state on instances.** Scale-in terminates instances; anything stored only on them is lost.

## 🎯 Interview tip

Mention **both directions** and **both purposes**: "The ASG scales out on requests per target and scales in when quiet, and with ELB health checks it also self-heals by replacing broken instances. For the planned sale I'd add a scheduled action because reactive scaling has a few minutes of lag." That shows practical, not just textbook, understanding.

## Key takeaways

> [!IMPORTANT]
> - An ASG keeps a fleet between **min** and **max**, adjusting **desired** capacity automatically.
> - Scaling policies: target tracking, step, scheduled and predictive.
> - Pick metrics that truly reflect your workload — CPU is not always the right one.
> - ASGs also **self-heal** and spread instances across AZs.
> - Pre-scale for known events; reactive scaling takes minutes.

## Quick check

**1. An ASG is set to min 2, desired 2, max 10. Traffic disappears completely at night. How many instances run?**

<details><summary>Answer</summary>

Two. Scale-in never goes below the minimum capacity.

</details>

**2. Why should a queue-processing fleet scale on queue depth rather than CPU?**

<details><summary>Answer</summary>

Because the real measure of "too much work" is how many messages are waiting. Workers might be waiting on a slow database with low CPU while the backlog grows; scaling on messages per instance reacts to the actual workload.

</details>

**3. What does enabling ELB health checks on an ASG add?**

<details><summary>Answer</summary>

The ASG will replace instances whose application fails the load balancer's health check, not just instances whose hardware or OS has failed. This catches "running but broken" servers.

</details>

---
[← Previous: Compute with Amazon EC2](04-compute-ec2.md) · [Contents](README.md) · [Next: Load Balancers →](06-load-balancers.md)
