# Chapter 30 · Cheat Sheet, Glossary and Self-Quiz

**Part 5 — Practice** · ⏱️ ~20 min read (keep it open while you practise)

> [!NOTE]
> **In one line:** Everything from this guide on a few pages — which service to use when, the numbers worth remembering, a plain-English glossary of 90+ terms, and a 25-question self-quiz to check yourself.

## The big idea

This chapter is your **revision kit**. Use the cheat sheet while you practise designs, the glossary whenever a word feels fuzzy, and the quiz at the end of each study week. If a quiz answer surprises you, jump back to the chapter linked beside it.

## Real-life analogy

> [!TIP]
> This chapter is the **laminated recipe card on the fridge**. You learned to cook in the earlier chapters; the card just reminds you of quantities and timings when you are in the middle of making dinner.

## How it works — the AWS toolbox at a glance

```mermaid
mindmap
  root((AWS system design))
    Compute
      EC2
      Auto Scaling
      ECS and EKS
      Fargate
      Lambda
    Network and edge
      VPC and subnets
      Load balancers
      Route 53
      CloudFront
      API Gateway
    Data
      S3 and EBS and EFS
      RDS
      DynamoDB
      ElastiCache
      OpenSearch
    Messaging
      SQS
      SNS
      EventBridge
    Security
      IAM
      Cognito
      Secrets Manager
      KMS and ACM
      WAF and Shield
    Operations
      CloudWatch
      X-Ray
      AWS Backup
      CodeDeploy
```

### Which data store?

```mermaid
flowchart TB
    Q0["What are you storing?"]
    Files{"Files, images,<br/>videos, backups?"}
    Rel{"Relationships, joins,<br/>multi-row transactions?"}
    Kv{"Huge scale, simple<br/>key lookups, known<br/>access patterns?"}
    Text{"Full-text search,<br/>filters, ranking?"}
    Hot{"Hot data needing<br/>sub-millisecond reads?"}
    S3["S3<br/>(object storage)"]
    Rds["RDS / Aurora<br/>(relational)"]
    Ddb["DynamoDB<br/>(key-value / document)"]
    Os["OpenSearch<br/>(search engine)"]
    Ec["ElastiCache<br/>(in-memory cache)"]
    Q0 --> Files
    Files -->|"yes"| S3
    Files -->|"no"| Rel
    Rel -->|"yes"| Rds
    Rel -->|"no"| Kv
    Kv -->|"yes"| Ddb
    Kv -->|"no"| Text
    Text -->|"yes"| Os
    Text -->|"no"| Hot
    Hot -->|"yes, in front of a database"| Ec
    Hot -->|"no"| Rds
    class Q0 client
    class Files,Rel,Kv,Text,Hot network
    class S3 storage
    class Rds,Ddb,Os data
    class Ec cache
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

## On AWS — the one-page cheat sheet

### Compute

| Service | Use it when… | Remember |
|---|---|---|
| **EC2** | You need full control of a virtual server (OS, software) | You patch and manage it |
| **Auto Scaling group** | Instance count should follow demand | Min / desired / max; scale on a metric that reflects real load |
| **ECS** | Running containers the AWS-native, simpler way | Runs on EC2 or Fargate |
| **EKS** | You want Kubernetes (portability, ecosystem) | AWS runs the control plane; nodes may still be yours |
| **Fargate** | Containers without managing servers | Pay per vCPU/GB-second |
| **Lambda** | Short, event-driven functions | Pay per request + duration; not always cheapest for constant load |

### Network and edge

| Service | Use it when… | Remember |
|---|---|---|
| **VPC / subnets** | Always — your private network | Public, private-app and isolated-data subnets across AZs |
| **Security group** | Firewall around each resource | Chain them: ALB → app → DB |
| **NAT gateway** | Private resources need outbound internet | Use VPC endpoints for S3/DynamoDB instead |
| **ALB** | HTTP/HTTPS, path/host routing, microservices | Layer 7 |
| **NLB** | TCP/UDP/TLS, very high throughput, static IPs, long-lived connections | Layer 4 |
| **GWLB** | Inserting firewalls / inspection appliances | Scales virtual appliances |
| **Route 53** | DNS + routing policies (latency, failover, weighted, geolocation) | Health checks drive failover |
| **CloudFront** | Serve static and cacheable content close to users | Origins: S3, ALB, API Gateway |
| **API Gateway** | Managed API front door; REST, HTTP and WebSocket APIs | Throttling, auth, validation |

### Storage and data

| Service | Use it when… | Remember |
|---|---|---|
| **S3** | Files, images, videos, backups, logs, static sites | Object storage; lifecycle to cheaper tiers; designed for 11 nines durability |
| **EBS** | A disk for one EC2 instance | Block storage, lives in one AZ |
| **EFS** | Shared files across many servers | Network file system |
| **RDS / Aurora** | Relational data, joins, transactions | Multi-AZ = availability; read replicas = read scaling |
| **DynamoDB** | Massive scale key-value with known access patterns | Choose the partition key carefully; TTL; global tables |
| **ElastiCache** | Sub-millisecond reads, sessions, counters, rate limits | Redis or Memcached; cache-aside + TTL |
| **OpenSearch** | Full-text search, filters, log analytics | Not your source of truth |

### Messaging

| Service | Pattern | Remember |
|---|---|---|
| **SQS** | Queue — one consumer group processes each message | At-least-once (standard) → idempotent consumers; FIFO for ordering; DLQ |
| **SNS** | Pub/sub — one message to many subscribers | Fan out to several SQS queues |
| **EventBridge** | Event bus with routing rules | Route events by content to many targets |

### Security and operations

| Service | Use it for |
|---|---|
| **IAM** | Users, roles, policies — least privilege, roles not keys |
| **Cognito** | Customer sign-up/sign-in, JWTs |
| **Secrets Manager / Parameter Store** | Secrets with rotation / configuration |
| **KMS / ACM** | Encryption keys / TLS certificates |
| **WAF / Shield** | Web-attack filtering and rate rules / DDoS protection |
| **CloudWatch / X-Ray / ADOT** | Metrics, logs, alarms, dashboards / traces / OpenTelemetry |
| **AWS Backup, Route 53 failover, S3 CRR, global tables** | Disaster recovery |
| **CodeDeploy** | Blue/green and canary releases |

### Problem → pattern

| If the problem is… | Reach for… | Chapter |
|---|---|---|
| Too many reads on the database | Cache-aside (Redis), read replicas, CDN | 11, 24 |
| Slow user-facing request doing many things | Async processing with SQS / SNS | 12 |
| One server can't keep up | Horizontal scaling + load balancer + Auto Scaling | 3, 5, 6 |
| Users far away see high latency | CloudFront, multi-region, Route 53 latency routing | 13, 15 |
| Duplicate messages or double charges | Idempotency keys | 12, 21 |
| Overselling | Conditional atomic update | 21 |
| Celebrity / hot key | Hybrid fan-out, caching, better partition key | 19, 23 |
| A dependency keeps failing | Timeouts, retries with backoff, circuit breaker, fallback | 25 |
| Abuse or noisy clients | Rate limiting (token bucket), WAF | 25 |
| Region outage | DR strategy chosen from RTO/RPO | 26 |
| Risky releases | Canary / blue-green with automatic rollback | 28 |

### Numbers worth remembering (rough)

| Fact | Value |
|---|---|
| Seconds in a day | 86,400 (≈ 10⁵ for quick maths) |
| 1 M requests/day | ≈ 12 per second |
| 100 M requests/day | ≈ 1,160 per second |
| 99.9 % availability | ≈ 43 minutes of downtime per month |
| 99.95 % availability | ≈ 22 minutes per month |
| 99.99 % availability | ≈ 4.3 minutes per month |
| Base62, 7 characters | 62⁷ ≈ 3.5 trillion combinations |
| Read from memory / Redis | sub-millisecond to ~1 ms |
| DynamoDB key lookup | single-digit milliseconds |
| Round trip India ↔ US East | roughly 200 ms |
| 1 lakh / 10 lakh / 1 crore | 100,000 / 1 million / 10 million |

## Glossary (A–Z, plain English)

**A**
- **ACM (AWS Certificate Manager)** — issues and renews the TLS certificates that put the padlock on HTTPS sites.
- **ALB (Application Load Balancer)** — spreads HTTP/HTTPS traffic across servers and can route by URL path or hostname.
- **API (Application Programming Interface)** — the agreed set of requests one program can make to another.
- **API Gateway** — AWS's managed front door for APIs, with throttling, authentication and WebSocket support.
- **At-least-once delivery** — a message is guaranteed to arrive, but may arrive more than once.
- **Auto Scaling group** — automatically adds or removes EC2 instances to match demand, within a minimum and maximum.
- **Availability** — the share of time a system is usable when people need it.
- **Availability Zone (AZ)** — one or more separate data centres within a Region, with independent power and networking.

**B**
- **Back-of-envelope estimate** — quick rough maths (requests per second, storage) to guide design choices.
- **Backoff, exponential** — waiting longer after each failed retry (100 ms, 200 ms, 400 ms…).
- **Base62** — writing numbers with 62 symbols (0–9, a–z, A–Z) to make short codes.
- **Blue/green deployment** — running old (blue) and new (green) environments side by side and switching traffic between them.
- **Bulkhead** — isolating resources so one failing part cannot drain everything.

**C**
- **Cache** — a fast, temporary copy of data kept close to where it is needed.
- **Cache-aside** — the app checks the cache, and on a miss reads the database and fills the cache.
- **Cache hit / miss** — the data was / was not found in the cache.
- **Cache stampede** — many requests miss the same expired key at once and overload the database.
- **Canary deployment** — releasing to a small percentage of users first and expanding if healthy.
- **CAP theorem** — during a network partition, a distributed system must choose consistency or availability.
- **CDN (Content Delivery Network)** — servers around the world that cache content near users.
- **Circuit breaker** — stops calling a failing service for a while and fails fast instead.
- **CloudFront** — AWS's CDN.
- **CloudWatch** — AWS's metrics, logs, alarms and dashboards service.
- **Cognito** — AWS service for user sign-up/sign-in that issues tokens.
- **Consistency (strong / eventual)** — strong: every read sees the latest write; eventual: reads catch up after a short delay.
- **Consistent hashing** — placing keys on a ring so adding a server moves only a small share of keys.
- **Container** — a package of an app plus everything it needs to run, so it runs the same everywhere.

**D**
- **DDoS (Distributed Denial of Service)** — a flood of traffic from many machines meant to knock a service offline.
- **Dead-letter queue (DLQ)** — where messages go after failing too many times, for later inspection.
- **Disaster recovery (DR)** — the plan to restore service after a major outage such as a Region failure.
- **DNS (Domain Name System)** — the internet's phone book, turning names into addresses.
- **Durability** — the likelihood that stored data is never lost.
- **DynamoDB** — AWS's fully managed key-value and document database for massive scale.

**E**
- **EBS (Elastic Block Store)** — a virtual hard disk for an EC2 instance.
- **EC2 (Elastic Compute Cloud)** — virtual servers in AWS.
- **ECS (Elastic Container Service)** — AWS's own container orchestration service.
- **EFS (Elastic File System)** — shared network file storage many servers can use at once.
- **EKS (Elastic Kubernetes Service)** — AWS-managed Kubernetes.
- **ElastiCache** — managed Redis or Memcached in-memory caching.
- **Error budget** — the amount of failure an SLO allows (100 % minus the SLO).
- **EventBridge** — an event bus that routes events to targets based on rules.

**F**
- **Fan-out on read (pull)** — build a feed when the user opens it, by gathering posts then.
- **Fan-out on write (push)** — copy a new post's reference into each follower's feed when it is published.
- **Fargate** — serverless compute for containers; no servers to manage.
- **FIFO queue** — a queue that keeps strict first-in, first-out order and removes duplicates.

**G**
- **Global table** — a DynamoDB table replicated across several Regions, writable in each.
- **Graceful degradation** — offering a simpler result instead of an error when a non-critical part fails.
- **GSI (Global Secondary Index)** — an extra DynamoDB index that lets you query by a different key.

**H**
- **Health check** — a regular "are you OK?" probe; unhealthy targets stop receiving traffic.
- **Horizontal scaling (scale out)** — adding more machines.
- **Hot partition** — one shard or key getting far more traffic than the others.

**I**
- **IAM (Identity and Access Management)** — controls who can do what in an AWS account.
- **Idempotency** — doing the same operation twice has the same effect as doing it once.
- **Index** — a lookup structure that lets a database find rows without scanning everything.
- **Infrastructure as Code (IaC)** — defining cloud resources in files (Terraform, CloudFormation) instead of clicking.

**J**
- **JWT (JSON Web Token)** — a signed token carrying who the user is, verifiable by any server.

**K**
- **KMS (Key Management Service)** — creates and protects encryption keys.

**L**
- **Lambda** — run code on demand without managing servers; pay per use.
- **Latency** — how long one request takes.
- **Least privilege** — giving only the permissions that are actually needed.
- **Load balancer** — distributes incoming traffic across many servers.

**M**
- **Microservices** — an app built as many small, independently deployable services.
- **Monolith** — an app built and deployed as one unit.
- **Multi-AZ** — running a resource (such as RDS) with a standby in another AZ for automatic failover.

**N**
- **NAT gateway** — lets private-subnet resources reach the internet without being reachable from it.
- **NLB (Network Load Balancer)** — a layer-4 (TCP/UDP) load balancer for very high performance.

**O**
- **Observability** — being able to understand a system's inside from its metrics, logs and traces.
- **OpenSearch** — AWS's managed search and analytics engine.
- **OpenTelemetry** — an open standard for collecting metrics, logs and traces.
- **Outbox (transactional)** — saving an event in the same database transaction as the data, then publishing it reliably.

**P**
- **Partition key** — the attribute that decides where a DynamoDB item is stored.
- **Percentile (p95, p99)** — p99 latency = 99 % of requests are faster than this.
- **Pilot light** — DR strategy where data is replicated but most compute is off until needed.
- **Pre-signed URL** — a temporary signed link that allows one upload or download to S3 without credentials.

**R**
- **Rate limiting** — capping how many requests a client can make in a period.
- **RDS (Relational Database Service)** — managed MySQL, PostgreSQL, MariaDB, Oracle and SQL Server.
- **Read replica** — a read-only copy of a database that takes read traffic off the primary.
- **Region** — a geographic area containing several AZs (e.g. Mumbai, `ap-south-1`).
- **Reliability** — doing the right thing consistently, without losing or corrupting data.
- **Rolling deployment** — replacing old servers with new ones in batches.
- **Route 53** — AWS's DNS service with routing policies and health checks.
- **RPO (Recovery Point Objective)** — the most data, in time, you can afford to lose.
- **RTO (Recovery Time Objective)** — the longest you can afford to be down.

**S**
- **S3 (Simple Storage Service)** — object storage for files of any size.
- **Savings Plans** — a discount in exchange for committing to steady usage for 1 or 3 years.
- **Scalability** — handling more load by adding resources.
- **Secrets Manager** — stores and rotates passwords and API keys.
- **Security group** — a virtual firewall around a resource.
- **Serverless** — you run code or use services without managing servers.
- **Sharding** — splitting data across several databases by a shard key.
- **SLA (Service Level Agreement)** — a promise to customers, often with penalties.
- **SLI (Service Level Indicator)** — a measurement of service quality (success rate, latency).
- **SLO (Service Level Objective)** — the target for an SLI.
- **SNS (Simple Notification Service)** — publish once, deliver to many subscribers.
- **Spot instance** — spare capacity at a big discount that can be reclaimed at short notice.
- **SQS (Simple Queue Service)** — a managed message queue.
- **Stateless** — a server that keeps no user data between requests.
- **Subnet** — a smaller network range inside a VPC, tied to one AZ.

**T**
- **Throttling** — slowing or rejecting requests above a limit.
- **Token bucket** — rate-limiting algorithm: tokens refill steadily; each request spends one.
- **Trace** — the record of one request's journey through many services.
- **TTL (Time To Live)** — how long data stays valid before it expires.

**U**
- **ULID** — a unique ID that starts with a timestamp, so sorting by ID sorts by time.

**V**
- **Vertical scaling (scale up)** — giving one machine more CPU or memory.
- **VPC (Virtual Private Cloud)** — your own isolated network inside AWS.

**W**
- **WAF (Web Application Firewall)** — filters malicious web requests.
- **Warm standby** — DR strategy with a smaller, always-running copy of the system in another Region.
- **WebSocket** — a long-lived, two-way connection between client and server.
- **Write-behind** — write to the cache now, to the database later.
- **Write-through** — write to the cache and the database together.

## Common mistakes

> [!WARNING]
> - Using the cheat sheet to **memorise** instead of to **remind** — always be ready to explain *why*.
> - Skipping the quiz questions you "probably know" — those are often the ones you can't explain out loud.

## 🎯 Interview tip

Before any interview, reread the **Problem → pattern** table and the **Numbers worth remembering**. Being able to say "100 million a day is about 1,200 per second" instantly makes your estimates confident and fast.

## Self-quiz — 25 questions

Try to answer each one out loud before opening the answer.

1. What are the four pillars of system design?
<details><summary>Answer</summary>

Scalability, availability, reliability and performance (with security and cost as constant companions). — Chapter 2

</details>

2. What is the difference between vertical and horizontal scaling?
<details><summary>Answer</summary>

Vertical = make one machine bigger (limited, can get expensive). Horizontal = add more machines behind a load balancer (needs stateless design and shared data). — Chapter 3

</details>

3. An Auto Scaling group has min 2, desired 2, max 10. CPU stays high. What happens?
<details><summary>Answer</summary>

The scaling policy launches more instances (up to 10) until the metric returns to target; when demand falls it removes instances but never below 2. — Chapter 5

</details>

4. When would you choose an NLB over an ALB?
<details><summary>Answer</summary>

For TCP/UDP/TLS traffic needing very high throughput, very low latency, static IPs or long-lived connections. ALB is for HTTP/HTTPS with path/host routing. — Chapter 6

</details>

5. What is AWS Fargate?
<details><summary>Answer</summary>

A serverless compute engine for containers on ECS or EKS — you run tasks/pods without managing the EC2 servers underneath. — Chapter 7

</details>

6. Is Lambda always the cheapest compute option?
<details><summary>Answer</summary>

No. For constant, predictable heavy load, containers or EC2 (especially with Savings Plans) can be cheaper. — Chapters 8, 27

</details>

7. Compare S3, EBS and EFS in one line each.
<details><summary>Answer</summary>

S3 = object storage for files at any scale; EBS = block disk for one EC2 instance; EFS = shared file system for many servers. — Chapter 9

</details>

8. What is the difference between durability and availability for S3?
<details><summary>Answer</summary>

Durability = your data will not be lost; availability = you can access it when you need it. — Chapter 9

</details>

9. RDS Multi-AZ versus read replicas — what is each for?
<details><summary>Answer</summary>

Multi-AZ = high availability (synchronous standby, automatic failover, not for reads). Read replicas = read scaling (asynchronous, may lag). — Chapter 10

</details>

10. What is a hot partition in DynamoDB and how do you avoid it?
<details><summary>Answer</summary>

Too much traffic landing on one partition because of a poor partition key. Choose a high-cardinality, evenly accessed key (e.g. `user_id`, not `status`). — Chapters 10, 23

</details>

11. Describe cache-aside in three steps.
<details><summary>Answer</summary>

Check the cache; on a hit return it; on a miss read the database, store the result in the cache with a TTL, and return it. — Chapters 11, 24

</details>

12. Why must SQS standard-queue consumers be idempotent?
<details><summary>Answer</summary>

Standard queues deliver at least once, so a message can arrive twice; idempotent processing prevents duplicate effects such as double charges. — Chapter 12

</details>

13. SQS vs SNS vs EventBridge?
<details><summary>Answer</summary>

SQS = queue for decoupling and buffering work; SNS = pub/sub fan-out to many subscribers; EventBridge = event bus with content-based routing rules. — Chapter 12

</details>

14. Why put CloudFront in front of S3 images?
<details><summary>Answer</summary>

To serve them from edge locations near users (lower latency), reduce load and egress cost on the origin, and keep the bucket private. — Chapter 13

</details>

15. In a three-tier VPC, which security group may talk to the database?
<details><summary>Answer</summary>

Only the application tier's security group (`sg-app`); the ALB's group may reach only the app; the database has no internet route. — Chapter 14

</details>

16. Which Route 53 policy sends users to the closest healthy region?
<details><summary>Answer</summary>

Latency-based routing, combined with health checks. — Chapter 15

</details>

17. How should an EC2 application get permission to read an S3 bucket?
<details><summary>Answer</summary>

Attach an IAM role (instance profile) with a least-privilege policy allowing only the needed read actions on that bucket — never hard-coded keys. — Chapter 16

</details>

18. Define SLI, SLO and SLA.
<details><summary>Answer</summary>

SLI = the measurement (e.g. success rate); SLO = the internal target (e.g. 99.9 %); SLA = the customer contract with penalties. — Chapter 17

</details>

19. Why does LinkLite use HTTP 302 instead of 301 by default?
<details><summary>Answer</summary>

301 is cached permanently by browsers, so later clicks never reach LinkLite — no analytics and no way to disable a bad link. 302 keeps every click visible. — Chapter 18

</details>

20. Why does PicShare use a hybrid feed?
<details><summary>Answer</summary>

Push makes feeds fast for most users but explodes for celebrities (millions of writes per post); pull avoids that but is slow to read. Hybrid uses push below 100,000 followers and pull above. — Chapter 19

</details>

21. How does ChatPulse avoid storing the same message twice after a network retry?
<details><summary>Answer</summary>

Each message carries a `client_msg_id`; if the server has already seen it, it returns the original `message_id` instead of storing a duplicate. — Chapter 20

</details>

22. How does ShopStack prevent overselling the last item?
<details><summary>Answer</summary>

An atomic conditional update: decrement stock only `WHERE available_qty >= :qty`. Zero rows updated means out of stock. — Chapter 21

</details>

23. What does the CAP theorem say?
<details><summary>Answer</summary>

When a network partition occurs, a distributed system must choose between consistency (refuse/wait) and availability (answer, possibly with stale data). — Chapter 23

</details>

24. Explain RTO and RPO with an example.
<details><summary>Answer</summary>

RTO = maximum downtime (e.g. back within 30 minutes); RPO = maximum data loss in time (e.g. lose at most 5 minutes of orders). — Chapter 26

</details>

25. Rolling, blue/green or canary — which exposes the fewest users to a bad release?
<details><summary>Answer</summary>

Canary — only a small slice (e.g. 5 %) sees the new version, and it can roll back automatically on alarms. — Chapter 28

</details>

## Key takeaways

> [!IMPORTANT]
> - Use the **cheat sheet** to pick services quickly, then justify each choice.
> - Keep the **numbers** handy for fast, confident estimates.
> - Use the **glossary** whenever a term feels fuzzy — explain it in your own words.
> - Retake the **quiz** weekly; revisit the linked chapter for anything you missed.
> - You now have everything needed to design real systems — keep practising, one design a day.

## Quick check

1. Which store would you pick for product search with typo tolerance?
2. 100 M requests per day is roughly how many per second?
3. What does "least privilege" mean?

<details><summary>Answer</summary>

1. **Amazon OpenSearch Service.**
2. About **1,160 per second** (≈ 1,200).
3. Giving each user or program only the permissions it actually needs — nothing more.

</details>

---
[← Previous: Your 4-Week Plan and the Interview Framework](29-four-week-plan-and-interview-framework.md) · [Contents](README.md) · [Back to home →](../README.md)
