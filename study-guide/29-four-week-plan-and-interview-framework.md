# Chapter 29 · Your 4-Week Plan and the Interview Framework

**Part 5 — Practice** · ⏱️ ~10 min read

> [!NOTE]
> **In one line:** Four focused weeks — fundamentals, distributed-systems ideas, full designs, then daily timed practice — plus a repeatable eight-step answer framework will turn everything in this guide into real design skill.

## The big idea

Reading about system design is like reading about swimming: useful, but you only learn by getting in the water. Two things make practice effective:

1. **A plan** — so you build knowledge in the right order instead of jumping around.
2. **A framework** — the same eight steps every time, so in an interview (or a real design review) you never freeze, never forget a part, and always manage the clock.

Remember the goal: not memorising which AWS service goes in which box, but being able to explain **why** each box is there, **what happens when it breaks**, and **what you traded away** to choose it.

## Real-life analogy

> [!TIP]
> Learning system design is like **learning to cook**. Week 1 you learn your ingredients (AWS services). Week 2 you learn techniques — frying, baking, marinating (caching, queues, sharding). Week 3 you cook full recipes (URL shortener, photo app, chat, e-commerce). Week 4 you cook against the clock every day, explaining each step to an imaginary judge — like a cooking competition. The **framework** is your recipe card format: ingredients, steps, timings, plating.

## How it works

### The 4-week plan

```mermaid
gantt
    title Four-week AWS system design plan
    dateFormat YYYY-MM-DD
    axisFormat %d %b
    section Week 1 - AWS fundamentals
    EC2 and Auto Scaling and load balancers  :w1a, 2027-01-04, 2d
    S3 and EBS and EFS                       :w1b, after w1a, 1d
    RDS and DynamoDB                         :w1c, after w1b, 2d
    IAM and VPC networking                   :w1d, after w1c, 2d
    section Week 2 - Distributed systems
    Caching and CDN                          :w2a, 2027-01-11, 2d
    Queues and pub-sub and events            :w2b, after w2a, 2d
    Microservices and stateless design       :w2c, after w2b, 1d
    Database scaling and CAP                 :w2d, after w2c, 2d
    section Week 3 - Real designs
    URL shortener                            :w3a, 2027-01-18, 1d
    Photo-sharing app                        :w3b, after w3a, 2d
    Chat app                                 :w3c, after w3b, 2d
    E-commerce platform                      :w3d, after w3c, 1d
    Video streaming app                      :w3e, after w3d, 1d
    section Week 4 - Timed practice
    One system per day, 45-minute timer      :w4a, 2027-01-25, 7d
```

| Week | Focus | Read | Do |
|---|---|---|---|
| **1** | AWS building blocks | Chapters 1–10, 14, 16 | Launch an EC2 instance behind an ALB with an Auto Scaling group; create an S3 bucket with a lifecycle rule; create a DynamoDB table and query it; draw your own three-tier VPC |
| **2** | Distributed-systems ideas | Chapters 11–13, 15, 17, 22–25 | Build a tiny cache-aside example with Redis; send and receive SQS messages with a DLQ; explain CAP to a friend in two minutes |
| **3** | Full designs | Chapters 18–21, 26–28 | Redraw each design **from memory**, then compare with the chapter; add one new design: a video streaming service |
| **4** | Timed practice | Chapter 30 | One system per day, 45 minutes, out loud, recorded |

**Week 4 daily routine (about 75 minutes):**
1. Pick a system (URL shortener, photo app, chat, e-commerce, video streaming, ride-hailing, news feed, file storage, notification service, rate limiter…).
2. Set a **45-minute timer**. Use the framework below.
3. Draw the architecture on paper or a whiteboard tool, **speaking out loud** as if to an interviewer.
4. Spend 10 minutes on **failure scenarios**: "what if the cache dies? the queue backs up? the region fails?"
5. **Record yourself**. Watch it back for 15 minutes and note where you hesitated, skipped trade-offs or ran out of time.
6. Next day, fix those gaps first.

### The eight-step answer framework

```mermaid
flowchart TB
    S1["1️⃣ Clarify requirements<br/>features, users, scale, SLOs<br/>(about 5 min)"]
    S2["2️⃣ Estimate<br/>requests/s, storage, read:write ratio<br/>(about 4 min)"]
    S3["3️⃣ Define the API<br/>key endpoints and payloads<br/>(about 4 min)"]
    S4["4️⃣ Data model<br/>entities, keys, SQL vs NoSQL<br/>(about 4 min)"]
    S5["5️⃣ High-level design<br/>boxes and arrows, end to end<br/>(about 10 min)"]
    S6["6️⃣ Deep dives<br/>the 2 hardest parts<br/>(about 10 min)"]
    S7["7️⃣ Bottlenecks and failures<br/>scaling, caching, DR, security<br/>(about 5 min)"]
    S8["8️⃣ Trade-offs and wrap-up<br/>what you chose, what you gave up<br/>(about 3 min)"]
    S1 --> S2 --> S3 --> S4 --> S5 --> S6 --> S7 --> S8
    class S1,S2 client
    class S3,S4 data
    class S5 edge
    class S6 compute
    class S7 bad
    class S8 good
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

| Step | Questions to ask or answer |
|---|---|
| 1. Clarify | Who are the users? Which features are in scope? How many users and requests? What latency and availability are needed? Mobile, web or both? |
| 2. Estimate | Requests per second (average and peak), read:write ratio, storage per day/year, bandwidth, cache size |
| 3. API | 4–6 core endpoints with methods, paths and key fields (e.g. `POST /v1/links`) |
| 4. Data model | Main entities, primary/partition keys, relational or key-value, indexes |
| 5. High-level design | Client → edge (DNS, CDN, WAF) → API → services → data, plus async paths |
| 6. Deep dives | The parts that make *this* problem hard: ID generation, feed fan-out, WebSocket delivery, payments… |
| 7. Bottlenecks | Hot keys, cache stampedes, queue backlogs, database limits, region failure, abuse |
| 8. Trade-offs | Consistency vs availability, cost vs speed, simplicity vs flexibility — say what you gave up |

### The "ask about every box" checklist

Whenever you look at *any* architecture — your own or someone else's — question every component:

- ❓ **Why is this service here?** What problem does it solve that something simpler would not?
- 💥 **What happens if it fails?** Is there a fallback, a replica, a retry, a DLQ?
- 📈 **Can it scale?** What is its limit, and what do we do at 10× traffic?
- 🔐 **Is it secure?** Least-privilege role? Private subnet? Encrypted at rest and in transit?
- 💰 **Is it cost-efficient?** Right-sized? Could serverless, Spot or a lifecycle rule help?
- 👀 **Can we see it?** Which metric, log or trace tells us it is unhealthy?
- 🔄 **How do we change it safely?** Deployment strategy and rollback?

If you can answer all seven for every box, you understand the design.

## On AWS

Free or low-cost ways to practise hands-on (always set an AWS Budgets alert first and delete resources afterwards):

| Week | Hands-on idea |
|---|---|
| 1 | EC2 + ALB + Auto Scaling group across two AZs; watch instances replaced when you stop one |
| 2 | Lambda triggered by S3 upload (thumbnail generator); SQS queue with a DLQ and a failing consumer |
| 3 | Build LinkLite's core: API Gateway → Lambda → DynamoDB, then add a cache |
| 4 | Add CloudWatch dashboards and alarms; practise a canary release on a Lambda alias |

## Worked example

**Prompt: "Design a video streaming service."** — a five-minute skeleton using the framework:

1. **Clarify:** upload, transcode, watch on mobile/web; 5 M daily viewers; start playback in under 2 s.
2. **Estimate:** 50,000 uploads/day; heavy read traffic (views ≫ uploads); petabytes of video over time.
3. **API:** `POST /v1/videos` (pre-signed upload URL), `GET /v1/videos/{id}` (metadata + playback URL), `GET /v1/feed`.
4. **Data:** video metadata in DynamoDB (`video_id` key); views and likes as counters; original files in S3.
5. **High-level:** client uploads to S3 → event → **AWS Elemental MediaConvert** transcodes into several bitrates (adaptive streaming, e.g. HLS) → S3 → **CloudFront** delivers video segments worldwide.
6. **Deep dives:** adaptive bitrate (the player switches quality as the network changes); CDN caching of segments; transcoding queue with SQS and retries.
7. **Failures:** transcoding failures to a DLQ; CDN shields the origin; S3 CRR for originals.
8. **Trade-offs:** storing multiple renditions costs storage but saves bandwidth and improves playback; popular videos cached at the edge, long-tail videos fetched from origin.

Notice how much of this reuses ideas from PicShare: pre-signed uploads, event-driven processing, multiple sizes, CDN delivery.

## Common mistakes

> [!WARNING]
> - **Jumping straight to boxes** without clarifying requirements or estimating scale.
> - **Memorising diagrams** instead of reasons — interviewers change one requirement and the memorised answer collapses.
> - **Going deep on easy parts** and running out of time before the hard part.
> - **Silent drawing** — the interviewer cannot score thinking they cannot hear.
> - **Never mentioning failure, security or cost.**
> - **Treating your design as perfect** — every design has trade-offs; name them.

## 🎯 Interview tip

Say the framework out loud at the start: *"I'll clarify requirements, do quick estimates, sketch the API and data model, draw the high-level design, then go deep on the two hardest parts and finish with failures and trade-offs."* It shows structure, buys you a moment to think, and lets the interviewer steer you to what they care about.

## Key takeaways

> [!IMPORTANT]
> - Follow the **4-week plan**: fundamentals → distributed-systems ideas → full designs → daily timed practice.
> - Use the **eight-step framework** every time and manage the clock.
> - Question every box: **why, what if it fails, can it scale, is it secure, is it cost-efficient, can we see it, how do we change it**.
> - Practise **out loud**, **timed** and **recorded**; fix yesterday's gaps today.
> - System design is a **skill built by practice**, not a list to memorise — anyone can develop it.

## Quick check

1. What are the first two steps of the framework, and why do they come before drawing?
2. In week 4, what should you do after each timed practice session?
3. Name four of the seven questions to ask about every component.

<details><summary>Answer</summary>

1. **Clarify requirements** and **estimate scale**. They decide what the design must optimise for (e.g. read-heavy vs write-heavy, latency targets), so drawing before them risks solving the wrong problem.
2. Watch or listen to the **recording**, note where you hesitated or skipped failure scenarios and trade-offs, and fix those gaps first in the next session.
3. Any four of: why is it here, what if it fails, can it scale, is it secure, is it cost-efficient, can we observe it, how do we deploy/change it safely.

</details>

---
[← Previous: Deployment Strategies](28-deployment-strategies.md) · [Contents](README.md) · [Next: Cheat Sheet, Glossary and Self-Quiz →](30-cheat-sheet-glossary-and-quiz.md)
