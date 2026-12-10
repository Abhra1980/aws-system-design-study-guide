# AWS System Design — A Plain-English Study Guide

> **Edition 1.0 · December 2026** · 30 chapters · 95 colour diagrams · about 5 hours of reading
> Prefer a printable copy? Download the full-colour **[PDF edition](../pdf/AWS-System-Design-Study-Guide.pdf)**.

This guide explains how real cloud systems are designed, in everyday language. Each chapter introduces one idea with an analogy and a colour-coded diagram, then links it to the AWS service that implements it. You don't need a computer-science degree to follow along.

## How the guide is organised

```mermaid
flowchart LR
  P1["🧱 Part 1<br/>Foundations<br/>ch. 1–3"] --> P2["🧰 Part 2<br/>The AWS Toolbox<br/>ch. 4–17"]
  P2 --> P3["🏗️ Part 3<br/>Designing Real Systems<br/>ch. 18–21"]
  P3 --> P4["🚀 Part 4<br/>Advanced Concepts<br/>ch. 22–28"]
  P4 --> P5["🎯 Part 5<br/>Practice<br/>ch. 29–30"]
  classDef p1 fill:#C4B5FD,stroke:#6D28D9,stroke-width:2px,color:#2E1065
  classDef p2 fill:#5EEAD4,stroke:#0F766E,stroke-width:2px,color:#042F2E
  classDef p3 fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
  classDef p4 fill:#F9A8D4,stroke:#BE185D,stroke-width:2px,color:#500724
  classDef p5 fill:#86EFAC,stroke:#15803D,stroke-width:2px,color:#052E16
  class P1 p1
  class P2 p2
  class P3 p3
  class P4 p4
  class P5 p5
```

Every chapter has the same layout:

> [!NOTE]
> **In one line**: a one-sentence summary of the chapter.

> [!TIP]
> **Real-life analogy**: an everyday comparison that makes the idea stick.

> [!WARNING]
> **Common mistakes**: the traps people fall into.

> [!IMPORTANT]
> **Key takeaways**: what to remember. Each chapter then ends with an 🎯 **interview tip** and a three-question **quick check** with answers.

## Contents

### 🧱 Part 1 — Foundations

| # | Chapter | What you will learn | Time |
|---|---|---|---|
| 1 | [What Is System Design?](01-what-is-system-design.md) | Why a site that works for 100 users collapses at 1 million, and how designers think | 7 min |
| 2 | [The Four Pillars](02-four-pillars.md) | Scalability, availability, reliability and performance (plus security and cost) | 8 min |
| 3 | [Scaling Up vs Scaling Out](03-scaling-up-vs-out.md) | Bigger servers versus more servers, and what each one costs you | 8 min |

### 🧰 Part 2 — The AWS Toolbox

| # | Chapter | What you will learn | Time |
|---|---|---|---|
| 4 | [Compute with Amazon EC2](04-compute-ec2.md) | Virtual servers, instance types and where your code runs | 8 min |
| 5 | [Auto Scaling Groups](05-auto-scaling.md) | Minimum, desired and maximum capacity, and scaling policies | 8 min |
| 6 | [Load Balancers: ALB vs NLB vs GWLB](06-load-balancers.md) | Traffic controllers, routing rules and health checks | 9 min |
| 7 | [Containers: ECS, EKS and Fargate](07-containers-ecs-eks-fargate.md) | Docker, orchestration, and how to choose between them | 9 min |
| 8 | [Serverless with AWS Lambda](08-serverless-lambda.md) | Event-driven functions, triggers and when serverless isn't cheaper | 8 min |
| 9 | [Storage: S3, EBS and EFS](09-storage-s3-ebs-efs.md) | Object, block and file storage; durability vs availability | 9 min |
| 10 | [Databases: RDS and DynamoDB](10-databases-rds-dynamodb.md) | Multi-AZ vs read replicas, partition keys and hot partitions | 10 min |
| 11 | [Caching with ElastiCache](11-caching-elasticache.md) | Cache-aside, hits and misses, TTL and invalidation | 9 min |
| 12 | [Messaging: SQS, SNS and EventBridge](12-messaging-sqs-sns-eventbridge.md) | Queues, pub/sub, DLQs and idempotency | 10 min |
| 13 | [Content Delivery with CloudFront](13-cdn-cloudfront.md) | Edge locations and serving users far from your region | 8 min |
| 14 | [Networking: VPC, Subnets and 3-Tier Architecture](14-networking-vpc.md) | Public/private subnets, NAT and security-group chains | 10 min |
| 15 | [Route 53 and API Gateway](15-route53-api-gateway.md) | DNS routing policies and a managed front door for APIs | 9 min |
| 16 | [Security on AWS](16-security.md) | IAM least privilege, roles, OIDC, secrets, KMS, WAF and Shield | 9 min |
| 17 | [Monitoring and Observability](17-monitoring-observability.md) | Metrics, logs, traces, CloudWatch, X-Ray and SLI/SLO/SLA | 9 min |

### 🏗️ Part 3 — Designing Real Systems

| # | Chapter | What you will learn | Time |
|---|---|---|---|
| 18 | [Design 1 — LinkLite, a URL Shortener](18-design-url-shortener.md) | Read-heavy design, Base62 IDs, caching and redirects | 15 min |
| 19 | [Design 2 — PicShare, a Photo-Sharing App](19-design-photo-sharing-app.md) | Pre-signed uploads, image processing and hybrid feed fan-out | 16 min |
| 20 | [Design 3 — ChatPulse, a Real-Time Chat App](20-design-chat-app.md) | WebSockets, online/offline delivery, ordering and acks | 16 min |
| 21 | [Design 4 — ShopStack, an E-commerce Platform](21-design-ecommerce.md) | Search, carts, idempotent payments, no overselling, order states | 18 min |

### 🚀 Part 4 — Advanced Concepts

| # | Chapter | What you will learn | Time |
|---|---|---|---|
| 22 | [Stateless Servers and Microservices](22-stateless-and-microservices.md) | Why stateless tiers scale, and monolith vs microservices | 9 min |
| 23 | [Indexing, Sharding and the CAP Theorem](23-indexing-sharding-cap.md) | Faster reads, splitting data, and trade-offs during partitions | 11 min |
| 24 | [Caching Strategies in Depth](24-caching-strategies.md) | Cache-aside, write-through, write-behind and stampede protection | 10 min |
| 25 | [Resilience Patterns and Rate Limiting](25-resilience-and-rate-limiting.md) | Circuit breakers, backoff, bulkheads and the rate-limit algorithms | 11 min |
| 26 | [Disaster Recovery](26-disaster-recovery.md) | RTO, RPO and the four DR strategies on AWS | 10 min |
| 27 | [Cost Optimisation](27-cost-optimization.md) | Right-sizing, Savings Plans, Spot, lifecycle rules and budgets | 9 min |
| 28 | [Deployment Strategies](28-deployment-strategies.md) | Rolling, blue/green and canary releases | 9 min |

### 🎯 Part 5 — Practice

| # | Chapter | What you will learn | Time |
|---|---|---|---|
| 29 | [Your 4-Week Plan and the Interview Framework](29-four-week-plan-and-interview-framework.md) | A study schedule and a repeatable way to answer design questions | 10 min |
| 30 | [Cheat Sheet, Glossary and Self-Quiz](30-cheat-sheet-glossary-and-quiz.md) | One-page service guide, 100+ terms and a 25-question quiz | 20 min |

## Where to go next

- 📄 **[Full documentation package](../docs/00-index.md)**: PRD, HLD, LLD, ERDs, API specification, sequence and data-flow diagrams, and ADRs for all four systems.
- 🖥️ **[Slide deck](../presentation/AWS-System-Design-Deck.pptx)**: the whole guide in 34 visual slides, with speaker notes.
- 🔗 **[LinkLite MVP](../mvp/linklite/README.md)**: a working URL shortener you can run locally or deploy to AWS.

---
[← Back to home](../README.md) · [Start reading: Chapter 1 →](01-what-is-system-design.md)
