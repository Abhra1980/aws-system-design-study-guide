# 09 · Networking and Traffic Routing

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

This document explains how traffic gets from a user's phone or browser to the right piece of code and data inside AWS, and how the network keeps everything else out. It covers the VPC layout shared by all four products (LinkLite, PicShare, ChatPulse and ShopStack), the security-group chain, DNS with Route 53, CloudFront, API Gateway, the load balancers, and how traffic moves between regions during a disaster.

## Table of contents

1. [Networking in plain English](#1-networking-in-plain-english)
2. [VPC design](#2-vpc-design)
3. [Route tables, NAT gateways and VPC endpoints](#3-route-tables-nat-gateways-and-vpc-endpoints)
4. [Security groups and network ACLs](#4-security-groups-and-network-acls)
5. [DNS with Amazon Route 53](#5-dns-with-amazon-route-53)
6. [Amazon CloudFront distributions](#6-amazon-cloudfront-distributions)
7. [Amazon API Gateway](#7-amazon-api-gateway)
8. [Elastic Load Balancing: ALB, NLB and GWLB](#8-elastic-load-balancing-alb-nlb-and-gwlb)
9. [End-to-end request path](#9-end-to-end-request-path)
10. [Multi-region traffic for disaster recovery](#10-multi-region-traffic-for-disaster-recovery)
11. [Related documents](#related-documents)

---

## 1. Networking in plain English

Picture a **gated office campus**:

| Real world | AWS networking |
|---|---|
| The whole fenced campus with its own street addresses | **VPC**, a private network with its own IP range (`10.0.0.0/16`) |
| Separate buildings: reception, offices, a locked vault | **Subnets**: public, private-app and isolated-data |
| The campus phone book that turns names into building numbers | **Route 53** (DNS) |
| Branch kiosks in every city that hand out the most popular brochures | **CloudFront** (CDN edge locations) |
| The receptionist who sends each visitor to the right desk | **Load balancer** (ALB/NLB) |
| Security guards at each door with a list of who may enter | **Security groups** |
| A post-room that sends mail out but never lets strangers in | **NAT gateway** |
| A private tunnel to a supplier, so nobody has to use the public road | **VPC endpoint** |

The idea that runs through this whole document: **only the front door faces the internet**. Everything valuable sits deeper inside, and each layer only accepts traffic from the layer directly in front of it.

---

## 2. VPC design

### 2.1 Address plan

Each product runs in its own VPC in each account and environment. They all use the **same layout**, so runbooks, Terraform modules and mental models carry over between them. The primary region is `ap-south-1` (Mumbai), spread across three Availability Zones (AZs).

| Tier | AZ `ap-south-1a` | AZ `ap-south-1b` | AZ `ap-south-1c` | Internet route | What lives here |
|---|---|---|---|---|---|
| **VPC** | `10.0.0.0/16` (65,536 addresses) | | | — | — |
| **Public** | `10.0.0.0/20` | `10.0.16.0/20` | `10.0.32.0/20` | In and out via Internet Gateway | Internet-facing ALB / NLB, NAT gateways |
| **Private app** | `10.0.64.0/20` | `10.0.80.0/20` | `10.0.96.0/20` | Outbound only via NAT | ECS Fargate tasks, VPC-attached Lambdas |
| **Isolated data** | `10.0.128.0/20` | `10.0.144.0/20` | `10.0.160.0/20` | **None** | RDS, ElastiCache, OpenSearch |
| *Reserved* | `10.0.176.0/20` – `10.0.255.255` | | | — | Future tiers (e.g. an inspection tier) |

Each `/20` subnet holds 4,096 addresses. AWS reserves 5 of them, which leaves **4,091 usable**. That is plenty of room for Fargate tasks and Lambda network interfaces, since each one takes its own IP address.

The DR region `ap-southeast-1` (Singapore) uses the same layout in **`10.1.0.0/16`**. The ranges don't overlap, so the two VPCs can be peered or attached to a Transit Gateway later without renumbering.

### 2.2 The three tiers

| Tier | Plain-English role | Rule of thumb |
|---|---|---|
| **Public** | The lobby. Anyone can walk up to the reception desk. | Only load balancers and NAT gateways. **Never** an application server or database. |
| **Private app** | The offices. Staff can phone out, but nobody can walk in from the street. | Application code. Reachable only from the load balancer. |
| **Isolated data** | The vault. No phone line to the outside at all. | Databases and caches. Reachable only from the app tier. |

Which products use which parts of the VPC:

| Product | Public tier | Private app tier | Isolated data tier |
|---|---|---|---|
| LinkLite | — (served through CloudFront and API Gateway) | Lambda functions attached to the VPC so they can reach Redis | ElastiCache for Redis (DynamoDB is reached through a gateway endpoint) |
| PicShare | ALB | ECS Fargate: `user-service`, `post-service`, `feed-service`, `social-graph-service`, fan-out workers | RDS PostgreSQL, ElastiCache |
| ChatPulse | — (API Gateway WebSocket API is a managed endpoint) | Lambda handlers attached to the VPC for Redis presence | ElastiCache for Redis |
| ShopStack | ALB | ECS Fargate: eight microservices | RDS PostgreSQL, ElastiCache, OpenSearch |

### 2.3 Diagram: the three-tier VPC

```mermaid
flowchart TB
    Users["Users<br/>browsers and mobile apps"]:::client
    Edge["Route 53 + CloudFront + AWS WAF"]:::edge
    IGW["Internet Gateway"]:::network
    Users -->|"HTTPS 443"| Edge
    Edge -->|"HTTPS to origin"| IGW

    subgraph AWS["VPC 10.0.0.0/16 · ap-south-1 Mumbai"]
        subgraph Public["Public subnets · 10.0.0.0/20 · 10.0.16.0/20 · 10.0.32.0/20"]
            ALB["Application Load Balancer<br/>sg-alb · spans 3 AZs"]:::network
            NatA["NAT gateway<br/>AZ a"]:::network
            NatB["NAT gateway<br/>AZ b"]:::network
            NatC["NAT gateway<br/>AZ c"]:::network
        end
        subgraph PrivateApp["Private app subnets · 10.0.64.0/20 · 10.0.80.0/20 · 10.0.96.0/20"]
            AppA["ECS Fargate tasks<br/>AZ a · sg-app"]:::compute
            AppB["ECS Fargate tasks<br/>AZ b · sg-app"]:::compute
            AppC["ECS Fargate tasks<br/>AZ c · sg-app"]:::compute
        end
        subgraph Isolated["Isolated data subnets · 10.0.128.0/20 · 10.0.144.0/20 · 10.0.160.0/20"]
            RdsPrimary["RDS PostgreSQL primary<br/>AZ a · sg-db"]:::data
            RdsStandby["RDS Multi-AZ standby<br/>AZ b · sg-db"]:::data
            Redis["ElastiCache for Redis<br/>primary + replicas · sg-db"]:::cache
        end
        Gwe["Gateway endpoints<br/>S3 and DynamoDB"]:::network
        Ife["Interface endpoints<br/>SQS · SNS · Secrets Manager · ECR · CloudWatch Logs"]:::network
    end

    IGW --> ALB
    ALB -->|"8080 from sg-alb only"| AppA
    ALB --> AppB
    ALB --> AppC
    AppA -->|"5432"| RdsPrimary
    AppB -->|"6379"| Redis
    AppC --> RdsPrimary
    RdsPrimary -.->|"synchronous replication"| RdsStandby
    AppA -.->|"outbound only"| NatA
    AppB -.-> NatB
    AppC -.-> NatC
    AppA --> Gwe
    AppB --> Ife

    style AWS fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style Public fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Isolated fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4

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

---

## 3. Route tables, NAT gateways and VPC endpoints

### 3.1 Route tables

A route table is the signpost at a crossroads: for each destination it names the exit to take. Every subnet is associated with exactly one route table.

| Route table | Associated subnets | Destination → Target |
|---|---|---|
| `rt-public` | All three public subnets | `10.0.0.0/16` → `local` · `0.0.0.0/0` → Internet Gateway |
| `rt-private-app-a` | `10.0.64.0/20` | `10.0.0.0/16` → `local` · `0.0.0.0/0` → **NAT gateway in AZ a** · S3 and DynamoDB prefix lists → gateway endpoints |
| `rt-private-app-b` | `10.0.80.0/20` | same, via **NAT gateway in AZ b** |
| `rt-private-app-c` | `10.0.96.0/20` | same, via **NAT gateway in AZ c** |
| `rt-isolated` | All three isolated subnets | `10.0.0.0/16` → `local` · S3 and DynamoDB prefix lists → gateway endpoints (for backups and exports). **No default route.** |

The isolated route table has **no `0.0.0.0/0` entry at all**. Even if someone misconfigured a database security group, there would be no path to the internet.

### 3.2 NAT gateways: one per AZ

Private app workloads sometimes need to call *out* to the internet: the ShopStack payment provider, mobile push services, or a third-party URL-reputation API used by LinkLite. A NAT gateway allows those outbound connections and drops any unsolicited inbound ones.

We run **one NAT gateway per AZ** and point each private-app route table at the NAT gateway in its own AZ. Two reasons:

1. **AZ independence.** If AZ `a` fails and the only NAT gateway lived there, tasks in AZs `b` and `c` would also lose outbound access. With one per AZ, an AZ failure only affects that AZ.
2. **No cross-AZ data charges.** Traffic from AZ `b` sent through a NAT gateway in AZ `a` incurs inter-AZ transfer fees on top of NAT processing fees.

> **Cost note.** A NAT gateway has an hourly charge *and* a per-GB processing charge. In `dev`, a single NAT gateway is acceptable, because availability matters less there than cost. In `staging` and `prod`, always use three. Keep AWS-bound traffic (S3, DynamoDB, SQS, ECR image pulls) *off* the NAT gateways by using VPC endpoints, covered below.

### 3.3 VPC endpoints

A VPC endpoint is a private doorway from the VPC to an AWS service, so traffic never crosses the public internet or the NAT gateway.

| Endpoint | Type | Price | Used by |
|---|---|---|---|
| Amazon S3 | **Gateway** | Free | Image resizer, uploads, backups, ECR image layers (stored in S3) |
| Amazon DynamoDB | **Gateway** | Free | LinkLite, PicShare, ChatPulse Lambdas and services, ShopStack `cart-service` |
| Amazon SQS | Interface | Per AZ-hour + per GB | Every producer and consumer |
| Amazon SNS | Interface | Per AZ-hour + per GB | `post-service`, outbox relay, push sender |
| AWS Secrets Manager | Interface | Per AZ-hour + per GB | Every service that reads DB credentials or payment keys |
| Amazon ECR (`ecr.api` + `ecr.dkr`) | Interface | Per AZ-hour + per GB | Fargate image pulls |
| Amazon CloudWatch Logs | Interface | Per AZ-hour + per GB | Every container and function |

> **Cost note.** Gateway endpoints are free, so always create them. Interface endpoints cost money per AZ per hour. They pay for themselves once the NAT processing fees they avoid are larger than their hourly cost. For production that is almost always true for ECR, Logs and SQS. In `dev`, consider sharing one set of interface endpoints or relying on the NAT gateway.

**Endpoint policies** narrow what can travel through each doorway. For example, the S3 gateway endpoint policy in the ShopStack VPC only allows access to buckets whose names start with `shopstack-`. A compromised task therefore cannot copy data to a bucket in some other account.

---

## 4. Security groups and network ACLs

### 4.1 The security-group chain

Security groups are **stateful** firewalls attached to each network interface. If a request is allowed in, its reply is allowed out automatically. The rules **reference other security groups instead of IP addresses**, so the chain keeps working as tasks come and go and change IP.

| Security group | Inbound rule | Source | Outbound rule | Destination |
|---|---|---|---|---|
| **`sg-alb`** | TCP 443 (HTTPS) | `0.0.0.0/0`, or for CloudFront-fronted products the AWS-managed CloudFront origin-facing prefix list | TCP 8080 | `sg-app` |
| **`sg-app`** | TCP 8080 | **`sg-alb` only** | TCP 5432, 6379, 443 · TCP 443 | `sg-db` · interface endpoints and NAT |
| **`sg-db`** | TCP 5432 (PostgreSQL), 6379 (Redis), 443 (OpenSearch) | **`sg-app` only** | none required | — |
| `sg-endpoints` | TCP 443 | `sg-app` | — | — |

VPC-attached Lambda functions (LinkLite and ChatPulse) use `sg-app`, so they follow the same path to `sg-db`.

```mermaid
flowchart LR
    Internet["Internet<br/>or CloudFront edge"]:::client
    subgraph Public["Public tier"]
        SgAlb["sg-alb<br/>allow 443 from internet"]:::network
    end
    subgraph PrivateApp["Private app tier"]
        SgApp["sg-app<br/>allow 8080 from sg-alb only"]:::compute
    end
    subgraph Isolated["Isolated data tier"]
        SgDb["sg-db<br/>allow 5432 · 6379 · 443 from sg-app only"]:::data
    end
    Attacker["Direct connection attempt<br/>to the database"]:::bad
    Internet -->|"443 allowed"| SgAlb
    SgAlb -->|"8080 allowed"| SgApp
    SgApp -->|"5432 / 6379 allowed"| SgDb
    Attacker -.->|"no route and no rule = dropped"| SgDb

    style Public fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
    style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Isolated fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4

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

This is **least-privilege networking**: every component can reach exactly what it needs and nothing more.

### 4.2 Network ACLs

Network ACLs (NACLs) are **stateless** filters at the subnet boundary. They check every packet in both directions, so return traffic on ephemeral ports (1024–65535) must be allowed explicitly. Security groups do the fine-grained work. NACLs are a coarse second fence that stays in place if a security group is ever misconfigured.

| NACL | Inbound allow | Outbound allow | Notes |
|---|---|---|---|
| `nacl-public` | 443 from `0.0.0.0/0` · 1024–65535 from `0.0.0.0/0` (return traffic) | 8080 to `10.0.64.0/18` · 443 and 1024–65535 to `0.0.0.0/0` | Port 80 is also allowed only so the ALB can redirect to HTTPS |
| `nacl-private-app` | 8080 from public subnets · 1024–65535 from `0.0.0.0/0` | 5432, 6379, 443 to `10.0.128.0/18` · 443 to `0.0.0.0/0` · 1024–65535 to `10.0.0.0/16` | |
| `nacl-isolated` | 5432, 6379, 443 from `10.0.64.0/18` only | 1024–65535 to `10.0.64.0/18` only | Nothing from or to the internet, ever |

`10.0.64.0/18` covers all three private-app subnets, and `10.0.128.0/18` covers all three isolated subnets, which keeps the rules short.

---

## 5. DNS with Amazon Route 53

DNS is the internet's phone book. It turns `api.shopstack.example` into the address of something that can answer. Route 53 is AWS's managed DNS service, and it also decides *which* answer to give based on health, latency or location.

### 5.1 Hosted zones

| Hosted zone | Type | Purpose |
|---|---|---|
| `lnk.example` | Public | LinkLite short links, API and web app |
| `picshare.example` | Public | PicShare API, images and web |
| `chatpulse.example` | Public | ChatPulse WebSocket and REST |
| `shopstack.example` | Public | ShopStack storefront, API and images |
| `svc.internal` | **Private** (associated with each product VPC) | Internal names such as `orders-db.shopstack.svc.internal`, so a database can move without code changes |

### 5.2 Record sets per product

| Record | Type | Points to | Routing policy | TTL |
|---|---|---|---|---|
| `lnk.example` | A/AAAA alias | CloudFront distribution (redirects) | Simple | Alias (no TTL) |
| `api.lnk.example` | A/AAAA alias | CloudFront distribution (API) | Simple | Alias |
| `app.lnk.example` | A/AAAA alias | CloudFront distribution (S3 web app) | Simple | Alias |
| `origin.lnk.example` | A alias × 2 | API Gateway regional custom domains in Mumbai **and** Singapore | **Latency** + health checks | 60 s |
| `api.picshare.example` | A alias × 2 | ALB Mumbai (primary) / maintenance page or DR ALB (secondary) | **Failover** | 60 s |
| `img.picshare.example` · `www.picshare.example` | A/AAAA alias | CloudFront distributions | Simple | Alias |
| `ws.chatpulse.example` | A alias × 2 | API Gateway WebSocket custom domain Mumbai (primary) / Singapore (secondary) | **Failover** | 60 s |
| `api.chatpulse.example` | A alias × 2 | API Gateway HTTP API custom domain Mumbai / Singapore | **Failover** | 60 s |
| `www.shopstack.example` · `api.shopstack.example` · `img.shopstack.example` | A/AAAA alias | CloudFront distributions | Simple | Alias |
| `origin-api.shopstack.example` | A alias × 2 | ALB Mumbai (primary) / ALB Singapore warm standby (secondary) | **Failover** | 60 s |

Alias records pointing at AWS resources resolve with no extra lookups, and queries to them are free. The `origin-…` names give CloudFront a stable origin hostname, and Route 53 changes where that hostname points during a regional failover.

### 5.3 Routing policies

| Policy | How it decides | When to use it | Used in this package |
|---|---|---|---|
| **Simple** | Always returns the same answer | One resource, no failover logic | CloudFront aliases |
| **Weighted** | Splits answers by percentage (e.g. 90/10) | Gradual migrations and region-level canaries | Moving LinkLite to a new API version (temporary) |
| **Latency-based** | Returns the region with the lowest measured latency to the resolver | Active-active multi-region | `origin.lnk.example` |
| **Failover** | Returns the primary while its health check passes, otherwise the secondary | Active-passive DR (pilot light, warm standby) | PicShare, ChatPulse, ShopStack origins |
| **Geolocation** | Returns an answer based on the user's country or continent | Data-residency rules, localised content | Reserved for a future rule such as keeping EU shoppers on an EU stack |
| Geoproximity · Multivalue · IP-based | Distance with bias · up to 8 healthy answers · client CIDR | Specialised cases | Not used |

### 5.4 Health checks

| Setting | Value | Why |
|---|---|---|
| Protocol and path | HTTPS `GET /healthz` | Checks the full path through TLS, the load balancer and the application |
| Interval | 10 s (fast) for origins, 30 s elsewhere | Faster detection where failover matters |
| Failure threshold | 3 consecutive failures | Avoids flapping on a single slow response |
| Checker regions | At least 3 | One checker's network problem cannot trigger a failover |
| What `/healthz` verifies | Process is alive **and** it can reach its critical dependency (DB or cache), with a 2-second timeout | A server that runs but can't reach its database is not healthy |
| Private resources | CloudWatch-alarm-based health checks (e.g. RDS replica lag) | Route 53 checkers cannot reach private endpoints |

### 5.5 Diagram: latency routing and failover routing

```mermaid
flowchart LR
    subgraph Latency["LinkLite · active-active · latency routing"]
        UserSg["User near Singapore"]:::client
        UserIn["User near Mumbai"]:::client
        CfLl["CloudFront<br/>lnk.example"]:::edge
        R53Lat["Route 53<br/>origin.lnk.example<br/>latency records"]:::edge
        ApiMum["API Gateway + Lambda<br/>ap-south-1"]:::compute
        ApiSin["API Gateway + Lambda<br/>ap-southeast-1"]:::compute
        DdbGlobal["DynamoDB global table<br/>links"]:::data
        UserSg --> CfLl
        UserIn --> CfLl
        CfLl -->|"resolve origin"| R53Lat
        R53Lat -->|"lowest latency + healthy"| ApiMum
        R53Lat -->|"lowest latency + healthy"| ApiSin
        ApiMum <-->|"replicates in about 1 s"| DdbGlobal
        ApiSin <--> DdbGlobal
    end

    subgraph Failover["ShopStack · warm standby · failover routing"]
        Shopper["Shopper"]:::client
        CfSs["CloudFront<br/>api.shopstack.example"]:::edge
        R53Fo["Route 53<br/>origin-api.shopstack.example<br/>failover records"]:::edge
        HcPrimary["Health check<br/>Mumbai /healthz"]:::observe
        AlbMum["ALB Mumbai<br/>PRIMARY"]:::good
        AlbSin["ALB Singapore<br/>SECONDARY · scaled down"]:::network
        Shopper --> CfSs
        CfSs --> R53Fo
        HcPrimary -.->|"status"| R53Fo
        R53Fo ==>|"while healthy"| AlbMum
        R53Fo -.->|"only if primary unhealthy"| AlbSin
    end

    style Latency fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style Failover fill:#ECFDF5,stroke:#059669,stroke-width:2px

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

---

## 6. Amazon CloudFront distributions

CloudFront keeps copies of content in hundreds of **edge locations** close to users. A shopper in New York gets a product image from a nearby edge instead of waiting for a round trip to Mumbai. CloudFront also terminates TLS close to the user, absorbs traffic spikes and DDoS attacks, and is where AWS WAF inspects requests.

### 6.1 Distributions per product

| Distribution | Origin(s) | Behaviours (path → cache policy) | Notes |
|---|---|---|---|
| **LinkLite redirects** `lnk.example` | `origin.lnk.example` (API Gateway, latency-routed) | `/*` → `linklite-redirect` policy: honour origin `Cache-Control` | `302` responses send `Cache-Control: no-store`, so every click reaches Lambda and is counted. Links the owner marks `301` send `public, max-age=86400` and are served from the edge (faster, but analytics become approximate; see ADR-006). |
| **LinkLite API** `api.lnk.example` | `origin.lnk.example` | `/v1/*` → `CachingDisabled` + `AllViewerExceptHostHeader` origin request policy | WAF rate-based rule on `POST /v1/links` |
| **LinkLite web** `app.lnk.example` | S3 bucket via **Origin Access Control (OAC)** | `/assets/*` → `CachingOptimized` · `/index.html` → short TTL | Single-page app |
| **PicShare images** `img.picshare.example` | S3 `picshare-prod-media-derived` via OAC | `/*` → `CachingOptimized` (1-year TTL, immutable keys) | Originals bucket is **never** exposed |
| **PicShare web** `www.picshare.example` | S3 web bucket via OAC | as LinkLite web | |
| **ShopStack web** `www.shopstack.example` | S3 web bucket via OAC | as LinkLite web | |
| **ShopStack API** `api.shopstack.example` | `origin-api.shopstack.example` (ALB, failover-routed) | `/v1/products/search*` → `api-short-ttl` (30 s, query strings in key) · `/v1/products/*` → `api-short-ttl` (60 s) · `/v1/recommendations*`, `/v1/cart*`, `/v1/orders*`, `/v1/payments/*` → `CachingDisabled` | AWS WAF + Shield Advanced attached |
| **ShopStack images** `img.shopstack.example` | S3 product-images bucket via OAC | `/*` → `CachingOptimized` | |

ChatPulse does not use CloudFront for its WebSocket traffic, because API Gateway's WebSocket endpoint is regional and managed. ChatPulse media is private to a conversation, so it is downloaded with short-lived **pre-signed S3 GET URLs** (5-minute expiry) instead of a public CDN path.

### 6.2 Cache policies

| Policy | Min / default / max TTL | Cache key includes | Used for |
|---|---|---|---|
| `CachingOptimized` (AWS managed) | 1 s / 1 day / 1 year | Path only, gzip + Brotli normalised | Images, hashed JS/CSS |
| `CachingDisabled` (AWS managed) | 0 / 0 / 0 | — | Personalised or write APIs |
| `api-short-ttl` (custom) | 0 / 60 s / 300 s | Path + **all query strings**, no cookies, no `Authorization` | Public product detail and search |
| `linklite-redirect` (custom) | 0 / 0 / 1 day | Path only | Honours the origin's `Cache-Control` per link |

### 6.3 Protecting origins

* **S3 origins** use **Origin Access Control**. Bucket policies allow `s3:GetObject` only to the CloudFront service principal *for that specific distribution*, and S3 Block Public Access is on. Nobody can bypass the CDN to read the bucket.
* **ALB origins** accept HTTPS only from the CloudFront origin-facing managed prefix list. CloudFront also adds a secret custom header (`X-Origin-Verify`, rotated through Secrets Manager), and an ALB listener rule rejects requests without it.
* **TLS certificates** for CloudFront are issued by ACM in `us-east-1`, which CloudFront requires. Certificates for ALBs and API Gateway regional domains are issued in each region they serve.

---

## 7. Amazon API Gateway

### 7.1 REST vs HTTP vs WebSocket APIs

| Capability | REST API | HTTP API | WebSocket API |
|---|---|---|---|
| Typical use | Feature-rich public APIs | Lean, low-cost proxies to Lambda/HTTP | Two-way, long-lived connections |
| Usage plans and API keys | ✅ | ❌ | ❌ |
| AWS WAF attachment | ✅ | ❌ (put CloudFront + WAF in front) | ✅ (on the stage) |
| Request validation, response caching | ✅ | ❌ | — |
| Native JWT authorizer (Cognito) | via Cognito authorizer | ✅ | Lambda authorizer on `$connect` |
| Relative cost | Highest | Lowest | Per message + per connection-minute |
| **Used by** | **LinkLite** (`api.lnk.example`, redirects) | **ChatPulse REST** (`api.chatpulse.example`) | **ChatPulse** (`ws.chatpulse.example`) |

LinkLite uses a **Regional** REST API endpoint, because our own CloudFront distribution sits in front of it. An edge-optimised endpoint would add a second CloudFront hop.

### 7.2 Throttling and usage plans

API Gateway throttles with a **token bucket**: a steady-state *rate* (tokens added per second) and a *burst* (bucket size). Limits apply per account per region, then per stage, per method and per usage plan.

| Layer | Setting | Value |
|---|---|---|
| Account (default quota, per region) | Rate / burst | 10,000 req/s / 5,000. Raise the quota before LinkLite's 12,000 req/s peak reaches the origin uncached. |
| LinkLite stage `prod` | `GET /{short_code}` | 15,000 req/s, burst 5,000 |
| LinkLite stage `prod` | `POST /v1/links` | 200 req/s, burst 100 |
| Usage plan `developer-free` (API key) | Rate / burst / quota | 10 req/s / 20 / 100,000 requests per month |
| Usage plan `developer-pro` (API key) | Rate / burst / quota | 100 req/s / 200 / 10 M requests per month |
| ChatPulse WebSocket stage | Route `sendMessage` | 30,000 msg/s account-wide. Per-user flood control is enforced in code with a Redis token bucket. |

> **Important.** API Gateway throttling is **best-effort**. It protects the backend from floods, but it does not guarantee an exact limit per client. Combine it with **AWS WAF rate-based rules** (per IP, at the edge) and **application-level limits** (per user, in Redis) where the limit is a business rule, such as "100 links per day on the free plan".

### 7.3 WebSocket API specifics (ChatPulse)

| Setting | Value |
|---|---|
| Route selection expression | `$request.body.action` (e.g. `{"action":"sendMessage", ...}`) |
| Routes | `$connect`, `$disconnect`, `sendMessage`, `ack`, `typing` |
| Idle timeout | 10 minutes, so the client sends a heartbeat every 5 minutes (see [12 · Frontend](12-frontend-and-edge-delivery.md)) |
| Maximum connection duration | 2 hours. The client reconnects proactively before then. |
| Maximum message size | 128 KB (frames of 32 KB). Media is sent as an S3 key, never inline. |
| Server → client push | `POST https://{api-id}.execute-api.ap-south-1.amazonaws.com/prod/@connections/{connection_id}` signed with the Lambda role's `execute-api:ManageConnections` permission |

---

## 8. Elastic Load Balancing: ALB, NLB and GWLB

### 8.1 Choosing a load balancer

| | **Application Load Balancer (ALB)** | **Network Load Balancer (NLB)** | **Gateway Load Balancer (GWLB)** |
|---|---|---|---|
| OSI layer | 7 (HTTP/HTTPS) | 4 (TCP, UDP, TLS) | 3 (IP packets, GENEVE on port 6081) |
| Plain-English role | A receptionist who reads each visitor's request and sends them to the right desk | A fast turnstile that forwards connections without reading them | A security checkpoint every packet passes through |
| Routing | Path, host, header, query string, method | Port and protocol | Transparent to appliances |
| Static IP | No (DNS name) | **Yes**, one per AZ (or Elastic IPs) | — |
| Long-lived connections and extreme throughput | Good | **Excellent** (millions of req/s, low latency) | — |
| In this package | PicShare and ShopStack APIs | ChatPulse scale-out path (ADR-012): ECS WebSocket gateway fleet on TLS 443 | Optional inspection VPC for third-party firewalls in front of ShopStack |

### 8.2 ShopStack ALB listener rules

The HTTPS listener on port 443 uses an ACM certificate. A port 80 listener only issues a `301` redirect to HTTPS. Rules are evaluated in priority order, so more specific paths come first:

| Priority | Condition | Action → target group |
|---|---|---|
| 1 | Header `X-Origin-Verify` missing or wrong | Fixed response `403` |
| 10 | Path `/v1/products/search*` | `tg-search-service` |
| 20 | Path `/v1/products/*` | `tg-catalog-service` |
| 30 | Path `/v1/cart*` | `tg-cart-service` |
| 40 | Path `/v1/orders*` | `tg-order-service` |
| 50 | Path `/v1/payments/*` | `tg-payment-service` |
| 60 | Path `/v1/recommendations*` | `tg-recommendation-service` |
| Default | — | Fixed response `404` with a JSON error body |

`inventory-service` and `notification-service` have **no public route**. They are internal and only consume queues or answer other services.

**Target group settings (all ShopStack and PicShare services):** target type `ip` (required for Fargate) · port 8080 · protocol HTTP inside the VPC · health check `GET /healthz` every 15 s, healthy threshold 2, unhealthy threshold 3, timeout 5 s · **deregistration delay 30 s**, which lets in-flight requests finish before a task stops without slowing deployments · slow start 30 s for freshly started tasks.

PicShare's ALB uses the same pattern: `/v1/feed*` → `tg-feed-service`, `/v1/users/*/follow` → `tg-social-graph-service` (placed above the next rule), `/v1/users*` → `tg-user-service`, `/v1/posts*` and `/v1/uploads*` → `tg-post-service`.

```mermaid
flowchart LR
    Cf["CloudFront<br/>api.shopstack.example"]:::edge
    Alb["ALB · HTTPS 443<br/>sg-alb"]:::network
    Cf -->|"origin request + X-Origin-Verify"| Alb
    subgraph PrivateApp["Private app subnets · ECS Fargate"]
        Search["search-service"]:::compute
        Catalog["catalog-service"]:::compute
        Cart["cart-service"]:::compute
        Order["order-service"]:::compute
        Payment["payment-service"]:::compute
        Reco["recommendation-service"]:::compute
    end
    Alb -->|"/v1/products/search*"| Search
    Alb -->|"/v1/products/*"| Catalog
    Alb -->|"/v1/cart*"| Cart
    Alb -->|"/v1/orders*"| Order
    Alb -->|"/v1/payments/*"| Payment
    Alb -->|"/v1/recommendations*"| Reco
    Alb -->|"anything else"| NotFound["Fixed 404 JSON"]:::bad
    Search --> Os["OpenSearch<br/>products index"]:::data
    Catalog --> Redis["ElastiCache Redis"]:::cache
    Catalog --> Rds["RDS PostgreSQL"]:::data
    Cart --> Ddb["DynamoDB carts"]:::data
    Order --> Rds
    Payment --> Provider["Payment provider"]:::external
    Reco --> Sm["SageMaker endpoint"]:::compute

    style PrivateApp fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4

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

### 8.3 Health checks and connection draining

A load balancer is only as good as its health checks. When a target fails its health check three times in a row, the ALB stops sending it **new** requests. Requests already in flight are allowed to finish during the deregistration delay. ECS then replaces the unhealthy task automatically. This is the mechanism behind the "if one server fails, another keeps serving" promise from the availability pillar.

### 8.4 NLB and GWLB in this package

* **NLB (ChatPulse scale-out, ADR-012).** If ChatPulse outgrows API Gateway WebSocket limits in a region (beyond about 1 M concurrent connections), an NLB with a TLS listener on 443 fronts an ECS Fargate WebSocket gateway fleet. The NLB passes through long-lived TCP connections with very low overhead and keeps a static IP per AZ, which mobile carriers and enterprise firewalls like. Gateway nodes route messages to each other through Redis pub/sub.
* **GWLB (optional inspection).** If a compliance programme requires a third-party next-generation firewall, a GWLB in a dedicated inspection VPC sends traffic through a fleet of appliances and back, without the application VPC knowing.

---

## 9. End-to-end request path

The journey of a single ShopStack product-page request, from the user's DNS lookup to the database, shows how all the pieces fit together:

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant B as Shopper browser
    end
    box rgb(237,233,254) Edge
        participant DNS as Route 53
        participant CF as CloudFront and WAF
    end
    box rgb(219,234,254) Public subnets
        participant ALB as ALB
    end
    box rgb(255,237,213) Private app subnets
        participant CAT as catalog-service
    end
    box rgb(220,252,231) Isolated data subnets
        participant RC as ElastiCache Redis
        participant DB as RDS PostgreSQL
    end
    B->>DNS: Resolve api.shopstack.example
    DNS-->>B: Alias answer for the nearest CloudFront edge
    B->>CF: GET /v1/products/p-123 over TLS
    CF->>CF: WAF rules check, then edge cache lookup
    alt Cached at the edge
        CF-->>B: 200 from edge cache in a few ms
    else Edge cache miss
        CF->>ALB: Forward to origin-api.shopstack.example
        ALB->>CAT: Rule /v1/products/* to catalog target group
        CAT->>RC: GET cached product p-123
        alt Redis hit
            RC-->>CAT: Product JSON
        else Redis miss
            CAT->>DB: SELECT product with skus and images
            DB-->>CAT: Rows
            CAT->>RC: SET product p-123 with TTL 300 s plus jitter
        end
        CAT-->>ALB: 200 with Cache-Control public max-age 60
        ALB-->>CF: 200
        CF-->>B: 200 and keep a copy at the edge
    end
```

Most requests stop at step 4. Most of the rest stop at the Redis hit. Only a small fraction reaches the database, which is why caching appears in every product's architecture.

---

## 10. Multi-region traffic for disaster recovery

| Product | DR strategy | Steady state | During a regional failure |
|---|---|---|---|
| **LinkLite** | Active-active | Both regions serve traffic. Route 53 latency records on `origin.lnk.example`, DynamoDB global tables. | Health checks fail for Mumbai and Route 53 stops returning it within about a minute. No human action is needed. |
| **ChatPulse** | Warm standby | Singapore runs a complete, scaled-down stack. DynamoDB global tables keep data current. | Failover records for `ws.` and `api.chatpulse.example` switch to Singapore. Clients reconnect automatically and call `GET /v1/sync`. |
| **ShopStack** | Warm standby | Singapore ALB and minimum-size ECS services. RDS cross-region read replica. | On-call promotes the RDS replica, scales ECS up, and the `origin-api.shopstack.example` failover record moves CloudFront to Singapore. |
| **PicShare** | Pilot light | Only data is replicated (S3 CRR, RDS replica, DynamoDB global table for `posts`). No compute is running. | The secondary failover record serves a maintenance page while Terraform creates the compute stack. The record then points at the new Singapore ALB. |

```mermaid
flowchart TB
    Users["Users worldwide"]:::client
    R53["Route 53<br/>latency and failover records · TTL 60 s"]:::edge
    Users --> R53
    subgraph Mumbai["ap-south-1 Mumbai · primary · VPC 10.0.0.0/16"]
        MumEdge["ALB / API Gateway"]:::network
        MumApp["ECS services and Lambdas"]:::compute
        MumData["RDS primary · DynamoDB · S3"]:::data
        MumEdge --> MumApp --> MumData
    end
    subgraph Singapore["ap-southeast-1 Singapore · DR · VPC 10.1.0.0/16"]
        SinEdge["ALB / API Gateway"]:::network
        SinApp["ECS services and Lambdas<br/>scaled down or off"]:::compute
        SinData["RDS replica · DynamoDB replica · S3 replica"]:::data
        SinEdge --> SinApp --> SinData
    end
    R53 ==>|"normal traffic"| MumEdge
    R53 -.->|"failover or latency share"| SinEdge
    MumData -.->|"global tables · RDS cross-region replica · S3 CRR"| SinData

    style Mumbai fill:#ECFDF5,stroke:#059669,stroke-width:2px
    style Singapore fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4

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

**Design rules for multi-region traffic**

1. Keep DNS TTLs on failover records at **60 seconds**, so clients pick up a change quickly.
2. Fail over on **health**, not on a single error. Use at least three checker regions and three consecutive failures.
3. Rehearse failover in game days (see [13 · Deployment](13-deployment-and-infrastructure.md#9-disaster-recovery)). A failover that has never been tested should be treated as one that will not work.
4. Fail back deliberately. Wait until data has caught up and replicas have been re-established, then move traffic back during a quiet window.

---

## Related documents

* [_canonical-reference.md](_canonical-reference.md): network baseline, domains and DR targets
* [02 · High-level design](02-hld-high-level-design.md): where each network component sits in each product
* [10 · Event-driven and messaging](10-event-driven-and-messaging.md): asynchronous traffic between services
* [11 · Security architecture](11-security-architecture.md): WAF, Shield, IAM and encryption
* [12 · Frontend and edge delivery](12-frontend-and-edge-delivery.md): CloudFront caching headers and the WebSocket client
* [13 · Deployment and infrastructure](13-deployment-and-infrastructure.md): Terraform `network` module and DR runbooks
* [16 · Architecture decision records](16-architecture-decision-records.md): ADR-001, ADR-006, ADR-012, ADR-017
