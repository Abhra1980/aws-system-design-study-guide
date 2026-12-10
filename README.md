# AWS System Design — A Plain-English Study Guide

<p align="center">
  <img src="assets/cover.png" alt="Cover of the AWS System Design study guide" width="380">
</p>

<p align="center">
  <b>Learn how real cloud systems are designed, from first principles to four complete architectures, in everyday language.</b><br>
  30 chapters · 200+ colour diagrams · a PDF edition · a slide deck · a full design-documentation package · a working MVP
</p>

---

## 📦 What's inside

| | Deliverable | What it is |
|---|---|---|
| 📘 | **[Study guide](study-guide/README.md)** | 30 beginner-friendly chapters with analogies, colour diagrams, interview tips and self-check quizzes |
| 📕 | **[PDF edition](pdf/AWS-System-Design-Study-Guide.pdf)** | The whole guide as a printable, full-colour PDF with infographic pages and a clickable table of contents |
| 🖥️ | **[Slide deck](presentation/AWS-System-Design-Deck.pptx)** | 34 visual slides with editable native diagrams and speaker notes |
| 📋 | **[PRD](docs/PRD.md)** | Product requirements for the four reference products: user stories, FR/NFR IDs, metrics, MVP scope |
| 📐 | **[Documentation package](docs/00-index.md)** | Vision, HLD, LLD, ERDs, schema dictionary, API spec, DFDs, sequence diagrams, security, deployment, NFRs, roadmap, 21 ADRs |
| 🔗 | **[LinkLite MVP](mvp/linklite/README.md)** | A working URL shortener (Node.js, zero dependencies) with tests, a web UI and an AWS SAM template |

## 🗺️ The four systems designed in this repository

```mermaid
flowchart LR
  Users["👥 Web and mobile users"] --> Edge["Route 53 · CloudFront · WAF"]
  Edge --> APIGW["API Gateway<br/>REST · WebSocket"]
  Edge --> ALB["Application Load Balancer"]
  APIGW --> LL["🔗 LinkLite<br/>URL shortener"]
  APIGW --> CP["💬 ChatPulse<br/>real-time chat"]
  ALB --> PS["📸 PicShare<br/>photo sharing"]
  ALB --> SS["🛒 ShopStack<br/>e-commerce"]
  LL --> DDB[("DynamoDB")]
  CP --> DDB
  PS --> DDB
  PS --> RDS[("RDS PostgreSQL")]
  SS --> RDS
  SS --> OS[("OpenSearch")]
  LL --> Redis["ElastiCache Redis"]
  PS --> Redis
  SS --> Redis
  PS --> S3[("S3 + CloudFront media")]
  SS --> S3
  CP --> Msg["SQS · SNS"]
  PS --> Msg
  SS --> Msg
  classDef client fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
  classDef edge fill:#C4B5FD,stroke:#6D28D9,stroke-width:2px,color:#2E1065
  classDef network fill:#93C5FD,stroke:#1D4ED8,stroke-width:2px,color:#172554
  classDef compute fill:#FDBA74,stroke:#C2410C,stroke-width:2px,color:#431407
  classDef data fill:#86EFAC,stroke:#15803D,stroke-width:2px,color:#052E16
  classDef cache fill:#FCA5A5,stroke:#B91C1C,stroke-width:2px,color:#450A0A
  classDef storage fill:#5EEAD4,stroke:#0F766E,stroke-width:2px,color:#042F2E
  classDef messaging fill:#F9A8D4,stroke:#BE185D,stroke-width:2px,color:#500724
  class Users client
  class Edge,APIGW edge
  class ALB network
  class LL,CP,PS,SS compute
  class DDB,RDS,OS data
  class Redis cache
  class S3 storage
  class Msg messaging
```

| System | Think of it like… | The hard problem it teaches |
|---|---|---|
| 🔗 **LinkLite** | a URL shortener | Read-heavy traffic (100 : 1), unique short codes, millisecond redirects |
| 📸 **PicShare** | a photo-sharing app | Media uploads, image processing, feeds that survive a celebrity post |
| 💬 **ChatPulse** | a real-time chat app | WebSockets, instant and offline delivery, ordering, acknowledgements |
| 🛒 **ShopStack** | an online store | Search, idempotent payments, no overselling, order state machine |

## 🧭 Suggested paths

```mermaid
flowchart LR
  Start(["Where are you?"]) --> New["New to the cloud"]
  Start --> Interview["Preparing for an interview"]
  Start --> Build["Building a real system"]
  New --> A1["Study guide<br/>Parts 1–2"] --> A2["Part 3 designs"] --> A3["Slide deck<br/>for revision"]
  Interview --> B1["Chapters 18–21<br/>the four designs"] --> B2["Chapters 22–30"] --> B3["7-step framework<br/>+ self-quiz"]
  Build --> C1["PRD + HLD"] --> C2["LLD, ERD, API spec"] --> C3["Run the<br/>LinkLite MVP"]
  classDef start fill:#1E1B4B,stroke:#1E1B4B,color:#FFFFFF
  classDef violet fill:#C4B5FD,stroke:#6D28D9,stroke-width:2px,color:#2E1065
  classDef teal fill:#5EEAD4,stroke:#0F766E,stroke-width:2px,color:#042F2E
  classDef amber fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
  class Start start
  class New,A1,A2,A3 violet
  class Interview,B1,B2,B3 teal
  class Build,C1,C2,C3 amber
```

## 🚀 Try the MVP in 30 seconds

```bash
cd mvp/linklite
npm test      # unit + integration tests
npm start     # open http://localhost:3000
```

Node.js 20+ is all you need. See the [MVP README](mvp/linklite/README.md) for the API, configuration and deploying to AWS with `sam deploy`.

## 🎨 The colour code used in every diagram

| Colour | Means | Examples |
|---|---|---|
| 🟨 Amber | Users and client apps | Browser, mobile app |
| 🟪 Violet | Edge and entry points | Route 53, CloudFront, WAF, API Gateway |
| 🟦 Blue | Networking | ALB, NLB, NAT gateway |
| 🟧 Orange | Compute | EC2, ECS, Fargate, Lambda |
| 🟩 Green | Databases | RDS, DynamoDB, OpenSearch |
| 🟥 Red | Caches | ElastiCache (Redis) |
| 🩵 Teal | Storage | S3, EBS, EFS |
| 🩷 Pink | Messaging | SQS, SNS, EventBridge |
| ⬜ Slate | Security | IAM, KMS, Secrets Manager, Cognito |
| 🔵 Cyan | Observability | CloudWatch, X-Ray |

## 📁 Repository layout

```text
.
├── study-guide/        30 chapters + contents page (Markdown, renders on GitHub)
├── pdf/                Full-colour PDF edition of the study guide
├── presentation/       Slide deck (.pptx) with speaker notes
├── docs/               PRD + design documentation package (00-index.md is the entry point)
│   └── diagrams/       ASCII architecture diagrams
├── mvp/linklite/       Working URL-shortener MVP (Node.js, tests, web UI, AWS SAM template)
├── assets/             Images used by this README
└── tools/              Scripts that validate diagrams and build the PDF and the deck
```

## 🛠️ Rebuilding the PDF and the deck

The PDF and the deck are generated from the sources in this repository. You need Node.js 20+ and Google Chrome:

```bash
cd tools
npm install
npm run validate   # renders every Mermaid diagram to check it
npm run pdf        # -> pdf/AWS-System-Design-Study-Guide.pdf
npm run deck       # -> presentation/AWS-System-Design-Deck.pptx
```

---

<p align="center"><i>Don't memorise diagrams. Understand the problem each box solves.</i></p>
