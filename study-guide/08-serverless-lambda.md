# Chapter 8 · Serverless with AWS Lambda

**Part 2 — The AWS Toolbox** · ⏱️ ~8 min read

> [!NOTE]
> **In one line:** With AWS Lambda you upload a function and choose what triggers it; AWS runs it on demand, scales it automatically and charges only for the time it actually runs.

## The big idea

With EC2 and containers, something is always running and waiting, even when nobody is using your app. **Serverless** flips that around: there is nothing to keep running. You write a small piece of code — a **function** — and connect it to an **event**. When the event happens, AWS starts your function, runs it, and stops it.

"Serverless" does not mean there are no servers. It means **you never see, size, patch or pay for idle servers**. AWS handles all of that.

Typical events that can trigger a Lambda function:

- A file lands in an **S3** bucket (resize an image).
- An HTTP request arrives through **API Gateway** (serve an API).
- A message appears in an **SQS** queue or **SNS** topic (process an order event).
- A schedule fires through **EventBridge** ("every night at 2 am").
- A row changes in **DynamoDB** (via DynamoDB Streams).
- A user signs up in **Cognito** (send a welcome email).

Lambda shines for **event-driven** work, automation and short background tasks. It is not automatically the cheapest choice for everything, though — a busy, steady workload running all day can cost less on containers or EC2.

## Real-life analogy

> [!TIP]
> **Ride-hailing vs owning a car.** With a taxi app you pay only for each trip, never worry about parking, insurance or servicing, and a car appears whether one or a hundred friends need a ride. That is Lambda. But if you drive 100 km every single day, owning a car (EC2 or containers) works out cheaper. Pick the model that matches how often you actually travel.

## How it works

The classic example: a user uploads a photo and thumbnails appear automatically.

```mermaid
flowchart LR
    User["PicShare user"] -->|"upload photo"| Orig["S3 bucket<br/>media-originals"]
    Orig -->|"ObjectCreated event"| Fn["Lambda function<br/>image-resizer"]
    Fn -->|"150 px"| Thumb["thumb.jpg"]
    Fn -->|"640 px"| Med["medium.jpg"]
    Fn -->|"1080 px"| Large["large.jpg"]
    Thumb --> Derived["S3 bucket<br/>media-derived"]
    Med --> Derived
    Large --> Derived
    Fn -->|"status = READY"| Posts["DynamoDB<br/>posts table"]
    Fn -->|"post.ready event"| Topic["SNS topic<br/>picshare-post-events"]
    Derived --> Cdn["CloudFront<br/>serves images worldwide"]
    class User client
    class Orig,Derived,Thumb,Med,Large storage
    class Fn compute
    class Posts data
    class Topic messaging
    class Cdn edge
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

### Cold starts and warm starts

The first time a function runs (or after it has been idle), AWS must create a fresh **execution environment**: download your code, start the runtime and run your start-up code. This extra delay is a **cold start** — typically from about a hundred milliseconds to a second or more, depending on language and package size. Later requests reuse the warm environment and skip that step.

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant C as Caller
    end
    box rgb(255,237,213) Lambda service
        participant L as Lambda
        participant E as Execution environment
    end
    rect rgb(252,231,243)
        C->>L: First request
        L->>E: Create environment and load code
        Note over E: Cold start - extra delay
        E-->>C: Response
    end
    rect rgb(220,252,231)
        C->>L: Next request seconds later
        L->>E: Reuse warm environment
        E-->>C: Fast response
    end
    Note over L,E: More simultaneous requests create more environments
```

Lambda scales by running **many environments in parallel** — each one handles one request at a time. If 300 requests arrive at once, up to 300 environments may run side by side (within your account's concurrency limit).

## On AWS

| Setting / limit | Value to remember |
|---|---|
| Maximum run time per invocation | **15 minutes** |
| Memory | 128 MB to 10,240 MB — **CPU power grows with memory** |
| Temporary disk (`/tmp`) | 512 MB by default, configurable up to 10 GB |
| Default concurrency | **1,000** concurrent executions per account per region (can be raised) |
| Billing | Per request **+** per GB-second of duration (memory × time), measured in milliseconds |
| Languages | Node.js, Python, Java, .NET, Go, Ruby, or any language via a custom runtime or container image |

Useful features: **provisioned concurrency** keeps environments warm to remove cold starts for latency-sensitive APIs; **reserved concurrency** caps or guarantees capacity for one function; **versions and aliases** enable safe canary releases ([Chapter 28](28-deployment-strategies.md)); **dead-letter queues / on-failure destinations** catch events that fail repeatedly. A Lambda that must reach private resources (like ElastiCache) can be attached to your **VPC**.

### Lambda vs containers vs EC2

| | Lambda | Containers (ECS/EKS) | EC2 |
|---|---|---|---|
| You manage | Only code | Images + (optionally) nodes | Everything above the hardware |
| Scales | Instantly per request | Seconds to minutes | Minutes |
| Idle cost | **Zero** | Minimum tasks keep running | Instances keep running |
| Best for | Spiky, event-driven, short tasks | Steady services, long-running APIs | Full control, special software, steady heavy load |
| Watch out for | 15-min limit, cold starts, cost at constant high volume | Cluster setup | Patching, capacity planning |

## Worked example

**PicShare's `image-resizer`** uses 1,536 MB of memory and takes about **2 seconds** per photo. With **2 million uploads per day**:

- Compute per day = 2,000,000 × 2 s × 1.5 GB = **6 million GB-seconds**.
- Per month ≈ 180 million GB-seconds. At a typical list price of roughly $0.0000167 per GB-second, that is about **$3,000 per month**, plus about **$12** for 60 million requests. (Always check current pricing for your region.)
- At 3 am, when nobody uploads, the cost is **zero**. During an evening spike of 300 uploads per second, Lambda simply runs ~600 environments in parallel — no capacity planning required.

Another small win: when a new user signs up, a Cognito trigger runs a Lambda that sends a **welcome email** through Amazon SES. It runs a few thousand times a day for pennies, and nobody manages a server for it.

Compare that with **LinkLite's** redirect API, which serves around 1,160 requests per second *all day long*. It still uses Lambda (for simplicity and automatic scaling), but the team reviews the bill regularly: at constant high volume, a container service could become cheaper ([Chapter 27](27-cost-optimization.md)).

## Common mistakes

> [!WARNING]
> - **Assuming serverless is always cheapest.** Steady, high-volume traffic can cost more than containers or EC2.
> - **Long-running jobs.** Anything that might exceed 15 minutes belongs in containers, AWS Batch or Step Functions.
> - **Opening a new database connection on every invocation.** Hundreds of parallel functions can exhaust a relational database. Reuse connections and consider RDS Proxy.
> - **Giant deployment packages** that make cold starts slow.
> - **Ignoring retries.** Asynchronous triggers retry failed events; your function must be **idempotent** (safe to run twice — see [Chapter 12](12-messaging-sqs-sns-eventbridge.md)).
> - **Infinite loops**: a function that writes to the same S3 bucket that triggers it can trigger itself forever. Use separate buckets or prefixes.

## 🎯 Interview tip

Say "Lambda" when the workload is **event-driven, bursty or short**, and explain the cost model: "We pay per request and per GB-second, so idle time is free — perfect for image processing that spikes in the evening." Then show balance: "For a constant, heavy API I would compare the monthly cost with Fargate before deciding."

## Key takeaways

> [!IMPORTANT]
> - Lambda runs your function in response to events; no servers to manage, no idle cost.
> - Triggers include S3, API Gateway, SQS, SNS, EventBridge schedules, DynamoDB Streams and Cognito.
> - Limits: 15 minutes max, up to 10 GB memory, concurrency quotas, cold starts.
> - Billing = requests + GB-seconds; great for spiky loads, not always cheapest for steady ones.
> - Design functions to be idempotent and avoid self-triggering loops.

## Quick check

**1. What is a cold start?**

<details><summary>Answer</summary>

The extra delay when Lambda must create a new execution environment (download code, start the runtime, run initialisation) before handling a request. Warm environments skip this step.

</details>

**2. A video transcoding job takes 40 minutes. Is Lambda a good fit?**

<details><summary>Answer</summary>

No. Lambda has a 15-minute maximum per invocation. Use containers (ECS/Fargate), AWS Batch, or split the work into smaller chunks orchestrated by Step Functions.

</details>

**3. Why must a Lambda function triggered by SQS be idempotent?**

<details><summary>Answer</summary>

Because messages can be delivered more than once and failed batches are retried. If running the function twice could, for example, charge a customer twice, you get wrong results. Idempotent code produces the same outcome no matter how many times the same message is processed.

</details>

---
[← Previous: Containers — ECS, EKS and Fargate](07-containers-ecs-eks-fargate.md) · [Contents](README.md) · [Next: Storage — S3, EBS and EFS →](09-storage-s3-ebs-efs.md)
