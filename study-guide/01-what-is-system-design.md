# Chapter 1 · What Is System Design?

**Part 1 — Foundations** · ⏱️ ~7 min read

> [!NOTE]
> **In one line:** System design is the art of planning how the pieces of a software application fit together so that it stays fast, safe, correct and affordable while it grows from a hundred users to millions.

## The big idea

Many people believe system design means memorising a list of AWS services. It does not. The services are only the tools. **System design is a way of thinking.** You look at a problem and ask a set of simple but powerful questions:

- How many people will use this, and how quickly could that number grow?
- What happens when one part breaks? Does everything break with it?
- How fast must each screen load before users get annoyed and leave?
- How do we keep user data safe and correct?
- How much will all of this cost every month?

Here is a story that shows why these questions matter.

You build a website for your college fest. About **100 students** use it. You rent one small cloud server, put your code on it, and run the database on the same machine. It works perfectly. Nobody complains.

Then a famous singer announces they will perform at your fest and shares your link. Overnight, **10 lakh people (1 million)** try to open your site. Now the single server runs out of CPU (its "brain power") and memory (its "short-term working space"). The database is flooded with requests. Pages that loaded in half a second now take twenty seconds. Finally, the server stops responding. The site is down at the exact moment it matters most.

The code did not change. The **design** was simply never meant for that many people. System design is the skill of building something that can **start small and grow without falling over every time it gets popular**.

## Real-life analogy

> [!TIP]
> **Tea stall vs restaurant chain.** A roadside tea stall has one person who takes orders, boils the tea, washes cups and collects money. For 20 customers an hour this is perfect. For 2,000 customers an hour it collapses. A restaurant chain serving the same tea needs a counter for orders, several cooks, a storeroom, a manager who sends customers to free tables, a backup generator, and a way to open new branches. The tea is identical. The **design of the operation** is what changed. Software works the same way.

## How it works

Every system design discussion moves through roughly the same steps. Think of it as a recipe you can reuse for any problem.

```mermaid
flowchart LR
    Req["1. Understand the problem<br/>What must it do?"] --> Est["2. Estimate the numbers<br/>Users, requests, data size"]
    Est --> Hld["3. Sketch the big picture<br/>Main building blocks"]
    Hld --> Deep["4. Deep-dive the hard parts<br/>Database, cache, queues"]
    Deep --> Fail["5. Ask what can break<br/>Failures and bottlenecks"]
    Fail --> Trade["6. Explain trade-offs<br/>Cost vs speed vs safety"]
    Trade -.->|"improve and repeat"| Hld
    class Req client
    class Est observe
    class Hld edge
    class Deep data
    class Fail bad
    class Trade good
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

Now compare the college website on **day 1** with what the same site needs on **day 100**, after it became popular. Do not worry about the names yet — every box gets its own chapter later.

```mermaid
flowchart TB
    subgraph Day1["Day 1 · 100 users"]
        direction LR
        U1["Students"] --> One["One server<br/>code + database together"]
    end
    subgraph Day100["Day 100 · 1 million users"]
        direction LR
        U2["Users worldwide"] --> Cdn["CDN<br/>nearby copies of images"]
        Cdn --> Lb["Load balancer<br/>traffic controller"]
        Lb --> App1["App server 1"]
        Lb --> App2["App server 2"]
        Lb --> App3["App server 3"]
        App1 --> Cache["Cache<br/>fast memory"]
        App2 --> Cache
        App3 --> Cache
        Cache --> Db["Main database"]
        Db --> Replica["Read copy of database"]
        App2 --> Queue["Queue<br/>work for later"]
        Queue --> Worker["Background worker"]
        Files["File storage<br/>photos and PDFs"] --> Cdn
    end
    Day1 ==>|"grows into"| Day100
    class U1,U2 client
    class One bad
    class Cdn edge
    class Lb network
    class App1,App2,App3,Worker compute
    class Cache cache
    class Db,Replica data
    class Queue messaging
    class Files storage
    style Day1 fill:#FFF1F2,stroke:#BE123C,stroke-width:2px,stroke-dasharray:6 4
    style Day100 fill:#F0FDF4,stroke:#15803D,stroke-width:2px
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

Each extra box solves one specific problem: the **CDN** brings content closer to users, the **load balancer** spreads work across several servers, the **cache** stops the database from answering the same question a thousand times, the **queue** lets slow work happen in the background, and **file storage** keeps big files out of the database.

## On AWS

AWS (Amazon Web Services) is a cloud provider. Instead of buying physical machines, you rent ready-made building blocks by the second or by the gigabyte. Two words you will meet in every chapter:

- **Region** — a geographic area where AWS has data centres, for example `ap-south-1` (Mumbai) or `ap-southeast-1` (Singapore).
- **Availability Zone (AZ)** — one or more separate data centres inside a region, with their own power, cooling and networking. Mumbai has three: `ap-south-1a`, `ap-south-1b`, `ap-south-1c`. If one AZ has a problem, the others keep running.

| Building block | Plain-English job | Main AWS services | Chapter |
|---|---|---|---|
| Compute | Where your code runs | EC2, Auto Scaling, ECS, EKS, Fargate, Lambda | 4–8 |
| Storage | Where files live | S3, EBS, EFS | 9 |
| Databases | Where structured data lives | RDS, DynamoDB | 10 |
| Caching | Fast short-term memory | ElastiCache | 11 |
| Messaging | Passing work between parts | SQS, SNS, EventBridge | 12 |
| Delivery and networking | Getting traffic in, safely and quickly | CloudFront, VPC, Route 53, API Gateway | 13–15 |
| Security | Who can do what | IAM, KMS, Secrets Manager, WAF | 16 |
| Monitoring | Knowing what is going on | CloudWatch, X-Ray | 17 |

## Worked example

Let us size **LinkLite**, the URL shortener we design fully in [Chapter 18](18-design-url-shortener.md). The plan says it will serve **100 million redirects per day**.

1. A day has 86,400 seconds. 100,000,000 ÷ 86,400 ≈ **1,160 requests per second** on average.
2. Traffic is never flat. Evenings, cricket matches and viral posts create peaks. Planning for **10× the average** gives roughly **12,000 requests per second** at peak.
3. Each stored link is about 0.5 KB. With 100 million links that is about **50 GB** — small enough for one database table, but the *read rate* is the real challenge.
4. For every new link created there are about **100 clicks**. So this is a **read-heavy** system, and the design should focus on making reads cheap and fast (hello, caching).

Four lines of arithmetic already told us where to spend our effort. That is the power of estimating before choosing services.

## Common mistakes

> [!WARNING]
> - **Starting with service names.** "Let's use Kubernetes and DynamoDB!" before anyone has asked what the system must do.
> - **Designing for planet-scale on day one.** Over-engineering wastes money and time. Design to grow, not to be huge immediately.
> - **Forgetting that things fail.** Servers crash, networks hiccup, whole data centres go dark. A design that assumes nothing fails is not a design.
> - **Ignoring cost.** A system that is fast but burns money every month is a failed system for the business.
> - **Never asking questions.** Requirements are rarely complete. Clarify before you draw.

## 🎯 Interview tip

Open every design question by splitting requirements into two lists. **Functional** requirements describe what the system *does* ("users can shorten a link"). **Non-functional** requirements describe *how well* it does it ("redirects in under 100 ms, 99.95 % of the time"). Then do quick traffic and storage maths out loud. Interviewers care far more about this structured thinking than about how many service names you know.

## Key takeaways

> [!IMPORTANT]
> - System design is about **thinking and trade-offs**, not memorising services.
> - A design that works for 100 users can collapse at 1 million users even if the code is perfect.
> - Follow a repeatable flow: requirements → numbers → big picture → deep-dive → failures → trade-offs.
> - Simple arithmetic (requests per second, storage size, read/write ratio) tells you where the hard problems are.
> - AWS gives you building blocks across **regions** and **Availability Zones**; your job is to combine them wisely.

## Quick check

**1. Why did the college website fail even though the code had no bugs?**

<details><summary>Answer</summary>

Because everything ran on a single server that had a fixed amount of CPU and memory, and the database shared that same machine. The design had no way to add capacity or spread the load when traffic jumped from 100 to 1 million users.

</details>

**2. A system gets 50 million requests per day. Roughly how many requests per second is that on average, and what peak would you plan for?**

<details><summary>Answer</summary>

50,000,000 ÷ 86,400 ≈ 580 requests per second on average. Planning for about 10× gives a peak of roughly 5,800 requests per second.

</details>

**3. What is the difference between a functional and a non-functional requirement?**

<details><summary>Answer</summary>

A functional requirement describes a feature the system must provide (for example, "users can upload a photo"). A non-functional requirement describes a quality the system must have (for example, "photos appear in followers' feeds within 10 seconds" or "the service is available 99.9 % of the time").

</details>

---
[Contents](README.md) · [Next: The Four Pillars →](02-four-pillars.md)
