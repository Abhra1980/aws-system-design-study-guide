# 11 · Security Architecture

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

Security is designed in from the first diagram, not added at the end. This document sets out how LinkLite, PicShare, ChatPulse and ShopStack protect users, data and money: identity for people and for workloads, secrets, encryption, edge and network protection, data handling, payment security, a threat model for each product, detection and audit, and the incident-response runbook.

## Table of contents

1. [Security principles](#1-security-principles)
2. [Shared responsibility model](#2-shared-responsibility-model)
3. [Defence in depth](#3-defence-in-depth)
4. [Identity and access management](#4-identity-and-access-management)
5. [Secrets and configuration](#5-secrets-and-configuration)
6. [Encryption](#6-encryption)
7. [Edge protection: AWS WAF and AWS Shield](#7-edge-protection-aws-waf-and-aws-shield)
8. [Network isolation](#8-network-isolation)
9. [Data protection](#9-data-protection)
10. [Payment security](#10-payment-security)
11. [Application security](#11-application-security)
12. [Threat model](#12-threat-model)
13. [Logging, detection and audit](#13-logging-detection-and-audit)
14. [Incident response runbook](#14-incident-response-runbook)
15. [Release security checklist](#15-release-security-checklist)
16. [Related documents](#related-documents)

---

## 1. Security principles

| Principle | Plain-English meaning | How it shows up here |
|---|---|---|
| **Least privilege** | Give each person or program only the keys it needs, and nothing more | One IAM role per service, scoped to named tables, queues and buckets |
| **Defence in depth** | Several locks, so one failure is not a breach | WAF → security groups → IAM → app checks → encryption |
| **Secure by default** | The easy path is the safe path | Terraform modules create private buckets, encrypted tables and TLS-only listeners automatically |
| **No long-lived secrets** | Prefer temporary credentials that expire on their own | IAM roles, GitHub OIDC, Secrets Manager rotation |
| **Assume breach** | Plan for "what if an attacker is already inside?" | Isolated data subnets, per-product KMS keys, audit logs in a separate account |
| **Automate and verify** | Humans forget; checks don't | AWS Config rules, Security Hub, CI scanners, alarms |

---

## 2. Shared responsibility model

AWS secures the **cloud itself**: data centres, hardware, the hypervisor, and the managed-service software. We secure **what we put in the cloud**: our code, data, identities and configuration. The more managed the service, the more AWS takes on. With Lambda, AWS patches the operating system. With EC2, we would have to.

```mermaid
flowchart TB
    subgraph Ours["Our responsibility · security IN the cloud"]
        OurData["Customer data<br/>classification and retention"]:::data
        OurIam["IAM roles, policies<br/>and Cognito users"]:::security
        OurApp["Application code<br/>input validation and authz"]:::compute
        OurCfg["Configuration<br/>security groups, bucket policies, WAF rules"]:::network
        OurEnc["Encryption choices<br/>KMS keys and TLS settings"]:::security
    end
    subgraph Shared["Varies by service"]
        SharedOs["Guest OS and runtime patching<br/>ours on EC2 · AWS on Fargate and Lambda"]:::compute
    end
    subgraph Theirs["AWS responsibility · security OF the cloud"]
        AwsSw["Managed service software<br/>RDS engine, DynamoDB, SQS"]:::data
        AwsVirt["Hypervisor and virtualisation"]:::compute
        AwsHw["Hardware, network<br/>and global infrastructure"]:::network
        AwsDc["Physical data centres"]:::security
    end
    Ours --> Shared --> Theirs

    style Ours fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style Shared fill:#FFFBEB,stroke:#B45309,stroke-width:2px,stroke-dasharray:6 4
    style Theirs fill:#ECFDF5,stroke:#059669,stroke-width:2px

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

This is one reason the package prefers Fargate and Lambda (ADR-007). Every layer AWS manages is a layer we cannot misconfigure or forget to patch.

---

## 3. Defence in depth

A castle does not rely on one wall. It has a moat, outer walls, a gatehouse, guards and a locked keep. An attacker who gets past one layer meets the next.

```mermaid
flowchart LR
    Attacker["Request from<br/>the internet"]:::client
    L1["1 · Edge<br/>CloudFront · Shield<br/>WAF managed + rate rules"]:::edge
    L2["2 · Network<br/>public / private / isolated subnets<br/>security-group chain · NACLs"]:::network
    L3["3 · Identity<br/>Cognito JWT for users<br/>IAM roles for workloads"]:::security
    L4["4 · Application<br/>validation · authorisation<br/>rate limits · idempotency"]:::compute
    L5["5 · Data<br/>KMS encryption · TLS<br/>least-privilege data access"]:::data
    L6["6 · Detect and respond<br/>CloudTrail · GuardDuty<br/>Security Hub · alarms"]:::observe
    Attacker --> L1 --> L2 --> L3 --> L4 --> L5
    L1 -.->|"logs"| L6
    L2 -.->|"flow logs"| L6
    L3 -.->|"auth events"| L6
    L4 -.->|"app logs"| L6
    L5 -.->|"key usage"| L6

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

## 4. Identity and access management

### 4.1 End-user identity: Amazon Cognito and JWTs

Users sign in through **Amazon Cognito user pools**, one pool per product. Cognito issues three tokens:

| Token | Lifetime | Purpose |
|---|---|---|
| ID token (JWT) | 60 min | Who the user is (profile claims). Used by the client UI. |
| **Access token (JWT)** | 60 min | Sent as `Authorization: Bearer …` on every API call |
| Refresh token | 30 days (revocable) | Silently gets new access tokens. Stored securely on the device. |

A JWT is like a **tamper-proof wristband at a festival**. The gate checks the band's hologram (the signature) and its colour (the claims and expiry), and does not need to phone the ticket office for every visitor. Services verify the signature against Cognito's public keys (JWKS), which they cache. No session lookup is needed, so the application tier stays **stateless** (ADR-003) and scales horizontally.

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant App as Mobile or web app
    end
    box rgb(237,233,254) Edge and identity
        participant Cog as Amazon Cognito user pool
        participant GW as API Gateway or ALB
    end
    box rgb(255,237,213) Compute
        participant Svc as Service or Lambda
    end
    App->>Cog: Sign in with username, password and MFA
    Cog-->>App: ID token, access token 60 min, refresh token 30 days
    App->>GW: GET /v1/feed with Bearer access token
    alt API Gateway with JWT authorizer
        GW->>GW: Verify signature, issuer, audience and expiry
    else ALB in front of ECS
        GW->>Svc: Forward request with token
        Svc->>Svc: Verify JWT using cached Cognito JWKS
    end
    Svc->>Svc: Authorise the action, e.g. caller owns the resource
    Svc-->>App: 200 OK
    Note over App,Cog: Near expiry the app uses the refresh token to get a new access token without asking the user
```

**Authorisation is separate from authentication.** A valid token proves *who* the caller is. Each service still checks *whether that caller may do this*. Examples: only the owner may view `GET /v1/links/{short_code}` stats, only conversation members may read `messages`, and only the order's customer may call `POST /v1/orders/{id}/cancel`. These object-level checks prevent IDOR (insecure direct object reference) attacks.

### 4.2 Workload identity: one IAM role per service

Software also needs identity. Every Lambda function and every ECS service has its **own IAM role** and receives **temporary credentials** automatically. No code ever holds an access key.

| Workload | Role | Allowed actions (summary) |
|---|---|---|
| LinkLite redirect Lambda | `linklite-prod-redirect-role` | `dynamodb:GetItem` on `links` · `sqs:SendMessage` on `linklite-click-events` |
| LinkLite create-link Lambda | `linklite-prod-create-link-role` | `dynamodb:PutItem` (conditional) on `links` · `dynamodb:UpdateItem` on `id_ranges` |
| LinkLite `click-aggregator` | `linklite-prod-click-aggregator-role` | `sqs:ReceiveMessage/DeleteMessage` on the click queue · `dynamodb:UpdateItem` on `link_daily_stats` |
| PicShare `image-resizer` | `picshare-prod-image-resizer-role` | `s3:GetObject` on originals · `s3:PutObject` on derived · `dynamodb:UpdateItem` on `posts` · KMS use of `alias/picshare-prod` |
| PicShare `post-service` | `picshare-prod-post-service-task-role` | `s3:PutObject` pre-signing on originals `uploads/*` · `dynamodb:*Item` on `posts`, `uploads` · `sns:Publish` on `picshare-post-events` |
| ChatPulse `sendMessage` Lambda | `chatpulse-prod-send-message-role` | `dynamodb:PutItem/Query` on `messages`, `pending_deliveries`, `connections` · `execute-api:ManageConnections` on the WebSocket API · `sqs:SendMessage` on `chatpulse-offline-push` |
| ShopStack `order-service` | `shopstack-prod-order-service-task-role` | `secretsmanager:GetSecretValue` on its DB secret · `sns:Publish` on `shopstack-order-events` · `sqs:*Message` on `shopstack-order-updates-queue` |
| ShopStack `payment-service` | `shopstack-prod-payment-service-task-role` | Its DB secret and the payment-provider secret · `sns:Publish` on `shopstack-order-events` · consume `shopstack-payment-queue` |

> **ECS has two roles. Don't mix them up.** The **task execution role** is used by the ECS agent to pull the image from ECR and write logs. The **task role** is used by *your code*. Grant application permissions only to the task role.

### 4.3 Example least-privilege policies

**PicShare `image-resizer`** reads only originals, writes only derived images, and updates only the `posts` table:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadOriginals",
      "Effect": "Allow",
      "Action": ["s3:GetObject"],
      "Resource": "arn:aws:s3:::picshare-prod-media-originals/uploads/*"
    },
    {
      "Sid": "WriteDerivedSizes",
      "Effect": "Allow",
      "Action": ["s3:PutObject"],
      "Resource": "arn:aws:s3:::picshare-prod-media-derived/posts/*"
    },
    {
      "Sid": "MarkPostReady",
      "Effect": "Allow",
      "Action": ["dynamodb:UpdateItem"],
      "Resource": "arn:aws:dynamodb:ap-south-1:111122223333:table/picshare-prod-posts"
    },
    {
      "Sid": "UseProductKey",
      "Effect": "Allow",
      "Action": ["kms:Decrypt", "kms:GenerateDataKey"],
      "Resource": "arn:aws:kms:ap-south-1:111122223333:key/PICSHARE-PROD-KEY-ID"
    }
  ]
}
```

**ShopStack `order-service`** (task role):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadOwnDatabaseSecret",
      "Effect": "Allow",
      "Action": ["secretsmanager:GetSecretValue"],
      "Resource": "arn:aws:secretsmanager:ap-south-1:111122223333:secret:shopstack/prod/order-service/db-*"
    },
    {
      "Sid": "PublishOrderEvents",
      "Effect": "Allow",
      "Action": ["sns:Publish"],
      "Resource": "arn:aws:sns:ap-south-1:111122223333:shopstack-order-events"
    },
    {
      "Sid": "ConsumeOrderUpdates",
      "Effect": "Allow",
      "Action": ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:ChangeMessageVisibility", "sqs:GetQueueAttributes"],
      "Resource": "arn:aws:sqs:ap-south-1:111122223333:shopstack-order-updates-queue"
    },
    {
      "Sid": "PublishIntegrationEvents",
      "Effect": "Allow",
      "Action": ["events:PutEvents"],
      "Resource": "arn:aws:events:ap-south-1:111122223333:event-bus/shopstack-bus"
    },
    {
      "Sid": "UseProductKey",
      "Effect": "Allow",
      "Action": ["kms:Decrypt", "kms:GenerateDataKey"],
      "Resource": "arn:aws:kms:ap-south-1:111122223333:key/SHOPSTACK-PROD-KEY-ID"
    }
  ]
}
```

Notice what is **absent**: no `*` resources, no `s3:*`, no `iam:*`, and no access to other services' secrets. If `order-service` were compromised, the attacker could not read payment keys or another product's data.

### 4.4 CI/CD identity: GitHub Actions with OIDC

Pipelines never store AWS access keys. GitHub issues a short-lived **OIDC token** for each workflow run, and AWS STS exchanges it for temporary credentials of `gha-deploy-role`. The trust policy only accepts tokens from our repository **and** from the matching GitHub environment:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::111122223333:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:ORG/REPO:environment:prod"
        }
      }
    }
  ]
}
```

Each account (`dev`, `staging`, `prod`) has its own `gha-deploy-role`, which trusts only its own GitHub environment. A workflow running for a feature branch cannot deploy to production. See [13 · Deployment](13-deployment-and-infrastructure.md) for the pipeline itself.

### 4.5 If a workload moves to EKS

The package runs containers on ECS. If a workload ever moves to Amazon EKS, it uses **EKS Pod Identity** (or IAM Roles for Service Accounts, IRSA) so that each Kubernetes service account maps to its own IAM role. The same one-role-per-service principle applies. Pods never share the node's instance role.

### 4.6 Human access

* **AWS IAM Identity Center** (single sign-on) with MFA for every engineer. No IAM users with passwords or keys.
* Permission sets by job: `ReadOnly` (default), `Developer` (dev account only), `Operator` (staging/prod, time-bound), `BreakGlass` (sealed, alarmed on use).
* The root user of every account has hardware MFA, no access keys, and is never used day to day.
* Production data is not browsed by hand. Support tooling exposes only what is needed, and every access is logged.

---

## 5. Secrets and configuration

> **Rule:** never put passwords, API keys or tokens in source code, container images or plain environment variables in Terraform.

| What | Where | Rotation | Read by |
|---|---|---|---|
| RDS master and app credentials (PicShare, ShopStack) | **Secrets Manager** `shopstack/prod/<service>/db`, `picshare/prod/<service>/db` | **Automatic every 30 days** via the managed RDS rotation function | The owning service only |
| Payment provider API key | Secrets Manager `shopstack/prod/payment-service/provider-api-key` | Every 90 days, and immediately on suspicion | `payment-service` only |
| Payment webhook signing secret | Secrets Manager `shopstack/prod/payment-service/webhook-secret` | When the provider rotates it (two secrets accepted during overlap) | `payment-service` only |
| CloudFront origin-verify header value | Secrets Manager `<product>/prod/edge/origin-verify` | Every 30 days (CloudFront and ALB rule updated together) | Terraform / rotation Lambda |
| Feature flags, thresholds (e.g. celebrity threshold `100000`, cache TTLs) | **SSM Parameter Store** `/picshare/prod/feed-service/celebrity_threshold` | On change | Services at start-up, refreshed every 5 min |
| Non-secret but sensitive config | Parameter Store **SecureString** (KMS-encrypted) | On change | Owning service |

ECS task definitions reference secrets by ARN (the `secrets` block), so the agent injects them at start-up and they never appear in the task definition. Lambda functions fetch secrets through the AWS Parameters and Secrets Lambda Extension, which caches them locally for 5 minutes, keeping latency and API calls low.

---

## 6. Encryption

### 6.1 Keys

Each product has its own **customer-managed KMS key** per environment and region: `alias/linklite-prod`, `alias/picshare-prod`, `alias/chatpulse-prod`, `alias/shopstack-prod`. Automatic annual rotation is enabled. Key policies allow use only by that product's roles. Separate keys contain the blast radius: a mistake in one product's permissions cannot expose another product's data. For DR, keys that protect replicated data are **multi-Region keys**, replicated to `ap-southeast-1`.

### 6.2 Encryption at rest

| Service | Setting |
|---|---|
| S3 (all buckets) | SSE-KMS with the product key, **S3 Bucket Keys** enabled to reduce KMS request cost. Bucket policies deny unencrypted uploads. |
| DynamoDB | Encrypted with the product's customer-managed key |
| RDS PostgreSQL | Storage encryption with the product key. Snapshots and cross-region replicas are encrypted too. |
| ElastiCache for Redis | At-rest encryption enabled |
| OpenSearch | Encryption at rest and node-to-node encryption |
| SQS / SNS | SSE-KMS with the product key |
| CloudWatch Logs | Log groups encrypted with the product key |
| AWS Backup vaults | Encrypted with a dedicated backup key in the `security-audit` account |

### 6.3 Encryption in transit

* **TLS 1.2+ everywhere** using ACM certificates. CloudFront certificates live in `us-east-1`, and ALB and API Gateway certificates in each serving region. ACM renews them automatically.
* CloudFront security policy `TLSv1.2_2021`. HTTP is redirected to HTTPS.
* ALB → service traffic stays inside the VPC on private subnets. Services that handle payment data still use TLS end to end.
* RDS parameter `rds.force_ssl = 1`. Redis `transit_encryption_enabled = true`. OpenSearch `enforce HTTPS`.
* Calls to AWS APIs travel over TLS through VPC endpoints.

---

## 7. Edge protection: AWS WAF and AWS Shield

### 7.1 Web ACLs

Each product's public entry point has an AWS WAF web ACL: on CloudFront distributions, the LinkLite REST API, and the ChatPulse WebSocket stage.

| Rule (in priority order) | Action | Applies to |
|---|---|---|
| AWS managed **IP reputation list** | Block | All |
| AWS managed **Core rule set** (OWASP-style) | Block | All |
| AWS managed **Known bad inputs** | Block | All |
| AWS managed **SQL database** rule set | Block | ShopStack, PicShare |
| AWS managed **Anonymous IP list** | Count, or block for `POST /v1/links` | LinkLite (phishing actors favour anonymisers) |
| Rate-based: `POST /v1/links` > **100 per 5 min per IP** | Block (with `429`) | LinkLite |
| Rate-based: `GET /{short_code}` > **2,000 per 5 min per IP** | CAPTCHA challenge | LinkLite |
| Rate-based: `POST /v1/orders` > **50 per 5 min per IP** | Block | ShopStack |
| Rate-based: sign-in endpoints > **20 per 5 min per IP** | Block | All |
| Bot Control (targeted) | Challenge | ShopStack checkout (sale periods) |
| Size constraint: body > 64 KB on API paths | Block | All (uploads go straight to S3, never through the API) |

WAF logs stream to the `security-audit` account. New rules are deployed in **Count** mode first and switched to **Block** after a week of reviewing matches.

### 7.2 DDoS protection

* **AWS Shield Standard** is automatically active on every CloudFront distribution, Route 53 zone and load balancer, at no cost. It absorbs common network-layer (L3/L4) floods.
* **AWS Shield Advanced** protects **ShopStack** (its revenue makes downtime expensive). It adds DDoS cost protection, application-layer mitigation through WAF, and access to the AWS Shield Response Team.
* CloudFront's global capacity and API Gateway throttling ([09 · Networking](09-networking-and-traffic-routing.md#72-throttling-and-usage-plans)) absorb request floods before they reach the VPC.

---

## 8. Network isolation

Network design is covered in [09 · Networking](09-networking-and-traffic-routing.md). The security-relevant points:

* Databases, caches and search clusters live in **isolated subnets with no route to the internet**.
* The **security-group chain** `sg-alb → sg-app → sg-db` allows each tier to talk only to the next one.
* S3 and ALB origins accept traffic **only from CloudFront** (OAC; managed prefix list plus a secret header).
* **VPC endpoint policies** restrict which buckets and tables can be reached from each VPC, which prevents data being copied to another account.
* There is **no SSH and there are no bastion hosts**. Debugging uses ECS Exec through SSM Session Manager, which is IAM-authorised and fully logged.
* VPC Flow Logs are enabled on every VPC and sent to the `security-audit` account.

---

## 9. Data protection

### 9.1 Data classification

| Class | Definition | Examples | Required controls |
|---|---|---|---|
| **Public** | Intended for anyone | Product titles, public photos, short links | Integrity only |
| **Internal** | Not secret, but not for the public | Aggregated click stats, service metrics | Authentication |
| **Confidential (PII)** | Identifies a person | Email, phone, name, shipping address, IP addresses in logs | Encryption, least privilege, access logging, retention limits, redaction in logs |
| **Restricted** | Severe harm if exposed | Chat message bodies, payment references, credentials | All of the above + per-product KMS key policies, no human browsing, strict retention |
| **Prohibited** | We never store it | **Full card numbers, CVV**, plaintext passwords | Kept out of scope by design (see §10) |

### 9.2 Storage rules

* **S3 Block Public Access** is on at the **account** level in every account. Content reaches the public only through CloudFront with OAC.
* Media originals (PicShare) and chat media (ChatPulse) are **never** publicly readable. PicShare serves only resized derivatives through CloudFront. ChatPulse uses 5-minute pre-signed GET URLs issued only to conversation members.
* **Logs never contain secrets or tokens.** A shared logging library redacts `Authorization` headers, emails (partially masked) and message bodies.
* Retention: chat `pending_deliveries` 30 days (TTL) · guest carts 7 days (TTL) · LinkLite expired links are removed by TTL · application logs 30 days (prod), audit logs 1 year+.
* **Right to deletion:** each product has a "delete my account" workflow that removes or anonymises the user's personal data across every store, verified by an automated test.

### 9.3 Pre-signed URL constraints

Pre-signed URLs let a client upload or download directly to S3 without AWS credentials. They are bearer tokens, so they are kept tight:

| Constraint | PicShare upload | ChatPulse media upload |
|---|---|---|
| Method | `PUT` only | `PUT` only |
| Expiry (`expires_in`) | **300 s** | **300 s** |
| Object key | Server-chosen: `uploads/{user_id}/{upload_id}`. The client can't choose a path. | `media/{conversation_id}/{upload_id}` |
| Content type | Signed. Must be `image/jpeg`, `image/png`, `image/webp` or `image/heic`. | Signed, from an allow-list |
| Size | Declared `size_bytes` ≤ 20 MB, signed as `Content-Length` | ≤ 100 MB |
| After upload | **Malware scan** (Amazon GuardDuty Malware Protection for S3) before the resizer touches the file. File type re-checked from its magic bytes, not just its extension. | Same scan before the media key can be referenced in a message |

---

## 10. Payment security

ShopStack never sees card numbers. Customers enter card details in the **payment provider's hosted fields or checkout page**, so card data goes straight from the browser to the provider. ShopStack stores only `provider_ref`, the amount, currency and status. This **removes most of the system from PCI DSS scope**, the card-industry security standard, because cardholder data never passes through our servers.

### 10.1 Verifying webhooks

The provider tells us about payment results by calling `POST /v1/payments/webhook`. Anyone on the internet could call that URL, so **an unverified webhook is treated as a rumour**.

```mermaid
sequenceDiagram
    autonumber
    box rgb(243,244,246) External
        participant PP as Payment provider
    end
    box rgb(237,233,254) Edge
        participant WAF as CloudFront and WAF
    end
    box rgb(255,237,213) Compute
        participant PS as payment-service
    end
    box rgb(220,252,231) Data
        participant DB as payments DB
    end
    box rgb(252,231,243) Messaging
        participant SNS as SNS shopstack-order-events
    end
    PP->>WAF: POST /v1/payments/webhook with signature and timestamp headers
    WAF->>PS: Forward raw body unchanged
    rect rgb(254,226,226)
        PS->>PS: Recompute HMAC-SHA256 of timestamp and raw body with webhook secret
        PS->>PS: Constant-time compare, reject if older than 5 minutes
    end
    alt Signature invalid or too old
        PS-->>PP: 400 rejected and security metric incremented
    else Signature valid
        PS->>DB: Insert provider event id into processed_events
        alt Event already processed
            PS-->>PP: 200 duplicate ignored
        else New event
            PS->>DB: Update payment status and amount check
            PS->>SNS: Publish payment.succeeded or payment.failed
            PS-->>PP: 200 OK
        end
    end
```

**Further payment controls**

* The webhook handler also checks that the **amount and currency** match the `payments` row. A valid signature on the wrong amount is still rejected.
* For high-value orders, `payment-service` optionally **queries the provider's API** to confirm the status (belt and braces).
* Outbound calls to the provider leave through the NAT gateways and are restricted to the provider's documented hostnames.
* Refunds and cancellations reuse the same idempotency keys, so a retried refund can't pay out twice.

---

## 11. Application security

| Control | Detail |
|---|---|
| Input validation | Every request body is validated against a JSON schema at the edge of the service. Unknown fields are rejected. |
| **LinkLite URL safety** | Only `http`/`https` schemes (no `javascript:`, `data:`, `file:`). Maximum length 2,048 characters. Hosts resolving to private, loopback or link-local ranges are rejected, which prevents SSRF and open-redirect abuse of internal hosts. URLs are checked against a URL-reputation service on creation and re-checked periodically. Links flagged later are disabled with `410`. |
| Output encoding | All user-generated text (captions, comments, chat) is encoded on render. A strict Content-Security-Policy is set (see [12 · Frontend](12-frontend-and-edge-delivery.md#9-edge-security-headers)). |
| Authorisation | Object-level ownership checks on every read and write, enforced by shared middleware and covered by negative tests |
| Rate limiting (application) | Redis token bucket per user: e.g. 20 chat messages/s burst, 100 LinkLite links/day on the free plan |
| Dependencies | Dependabot, plus Amazon Inspector scanning of ECR images and Lambda packages. Critical CVEs block the pipeline. |
| Static analysis | SAST and secret scanning on every pull request |
| Content moderation | PicShare images pass Amazon Rekognition moderation labels after upload. ChatPulse offers in-app reporting with abuse review. |

---

## 12. Threat model

### 12.1 Trust boundaries

```mermaid
flowchart LR
    subgraph Untrusted["Untrusted zone · the internet"]
        Users["Users and attackers"]:::client
        Provider["Payment provider<br/>webhooks"]:::external
    end
    subgraph EdgeZone["Edge boundary · inspection and authentication"]
        Edge["CloudFront · WAF · Shield<br/>API Gateway"]:::edge
        Cognito["Cognito<br/>JWT issuer"]:::security
    end
    subgraph AppZone["Application zone · private app subnets"]
        Services["ECS services and Lambdas<br/>each with its own IAM role"]:::compute
    end
    subgraph DataZone["Data zone · isolated subnets and managed stores"]
        Stores["RDS · DynamoDB · Redis · OpenSearch · S3"]:::data
        Keys["KMS keys per product"]:::security
    end
    subgraph AuditZone["Audit zone · separate security-audit account"]
        Audit["CloudTrail · GuardDuty<br/>Security Hub · log archive"]:::observe
    end
    Users -->|"TB1 · TLS, WAF, rate limits"| Edge
    Provider -->|"TB1 · signed webhooks"| Edge
    Users -->|"sign-in"| Cognito
    Edge -->|"TB2 · JWT verified, schema validated"| Services
    Services -->|"TB3 · IAM role + SG chain + TLS"| Stores
    Stores --- Keys
    Services -.->|"logs and traces"| Audit
    Stores -.->|"API activity"| Audit

    style Untrusted fill:#FFF1F2,stroke:#BE123C,stroke-width:2px,stroke-dasharray:6 4
    style EdgeZone fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style AppZone fill:#EFF6FF,stroke:#2563EB,stroke-width:2px
    style DataZone fill:#FFF7ED,stroke:#EA580C,stroke-width:2px
    style AuditZone fill:#ECFEFF,stroke:#0E7490,stroke-width:2px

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

### 12.2 STRIDE by product

STRIDE is a checklist of six threat types: **S**poofing, **T**ampering, **R**epudiation, **I**nformation disclosure, **D**enial of service and **E**levation of privilege.

| STRIDE | LinkLite | PicShare | ChatPulse | ShopStack |
|---|---|---|---|---|
| **Spoofing** | Fake owner deletes links → JWT + owner check | Account takeover → Cognito MFA, sign-in rate limits | Impersonating a sender → `sender_id` taken from the verified JWT, never from the payload | **Forged payment webhook** → HMAC signature + timestamp + amount check |
| **Tampering** | Altering a link target → only the owner may change it, changes audited | Replacing someone's photo → server-chosen S3 keys, scoped pre-signed PUT | Editing message history → messages are append-only and server-timestamped | Price manipulation in the cart → prices re-read from the catalogue at order time, never trusted from the client |
| **Repudiation** | "I didn't create that phishing link" → creation logged with user, IP and time | Disputed posts → post history and audit logs | Message receipts (`DELIVERED`/`READ`) stored | Order and payment state history in `order_status_history` + CloudTrail |
| **Information disclosure** | Enumerating private links → non-sequential 7-character codes (permutation), rate limits | Accessing originals → originals bucket private, derived served only via CloudFront | Reading others' chats → membership check on every read, per-product KMS key | Leaking customer PII → isolated DB, encryption, log redaction |
| **Denial of service** | Redirect floods → CloudFront, WAF rate rules, API Gateway throttling, Redis cache | Upload floods → per-user upload quotas, pre-signed URL expiry | Message floods and connection storms → per-user token bucket, `$connect` rate limits | Sale-day bot traffic → Shield Advanced, Bot Control, queue-based order workflow |
| **Elevation of privilege** | Lambda role misuse → least-privilege role per function | Resizer exploited by a crafted image → malware scan first, isolated Lambda with tiny role | Lambda injection via the message body → schema validation, no dynamic evaluation | Compromised service → per-service roles, no shared secrets, VPC endpoint policies |

### 12.3 Abuse scenarios and mitigations

| Scenario | Product | Mitigation |
|---|---|---|
| **Phishing or malware links** hidden behind short URLs | LinkLite | URL reputation check on create, periodic re-scan, interstitial warning page for flagged domains, abuse-report endpoint, `410` on disable |
| **Malicious or abusive uploads** | PicShare | GuardDuty malware scan, magic-byte type check, Rekognition moderation, report-and-review flow |
| **Spam and harassment** in chats | ChatPulse | Per-user message rate limits, block/report, new-account limits, spam scoring on message velocity |
| **Payment fraud** (stolen cards, card testing) | ShopStack | Provider fraud screening and 3-D Secure, WAF rate rule on orders, velocity checks per account and card fingerprint |
| **Overselling race**: two buyers, one item left | ShopStack | Conditional atomic update `... WHERE available_qty >= :qty` (ADR-014). The loser gets "out of stock" and nothing is ever sold twice. |
| **Double charge** from retries | ShopStack | `Idempotency-Key` on orders and the same key passed to the provider (see [10 · Messaging](10-event-driven-and-messaging.md#9-idempotent-consumers)) |
| **Credential stuffing** | All | Cognito advanced security (compromised-credential detection), MFA, WAF sign-in rate rule |

---

## 13. Logging, detection and audit

All security telemetry flows into the separate **`security-audit`** account. People who can change production cannot erase the evidence.

| Source | What it records | Destination and retention |
|---|---|---|
| **AWS CloudTrail** (organisation trail) | Every AWS API call in every account and region | S3 in `security-audit` with **S3 Object Lock** (write-once), 1 year hot, 7 years archive |
| **Amazon GuardDuty** (organisation-wide) | Threat detection: unusual API calls, crypto-mining, credential exfiltration, malicious IPs, S3 malware | Findings → Security Hub |
| **AWS Security Hub** | Aggregated findings + AWS Foundational Security Best Practices and CIS benchmark checks | Central dashboard, EventBridge routing |
| **AWS Config** | Resource configuration history + rules such as `s3-bucket-public-read-prohibited`, `rds-storage-encrypted`, `restricted-ssh`, `iam-user-no-policies-check` | Non-compliance → Security Hub |
| **Amazon Inspector** | Vulnerabilities in ECR images and Lambda functions | Findings → Security Hub, pipeline gate |
| VPC Flow Logs · WAF logs · ALB / CloudFront access logs | Network and request-level evidence | S3 in `security-audit`, queried with Athena |
| Application audit logs | Sign-ins, permission changes, admin actions, payment state changes | CloudWatch Logs (encrypted) → S3 archive |

```mermaid
flowchart LR
    Trail["CloudTrail<br/>org trail"]:::observe
    Guard["GuardDuty"]:::security
    Config["AWS Config rules"]:::security
    Insp["Inspector"]:::security
    Hub["Security Hub<br/>security-audit account"]:::observe
    Bus["EventBridge rule<br/>severity HIGH or CRITICAL"]:::messaging
    Page["SNS → on-call pager"]:::messaging
    Auto["Auto-remediation Lambda<br/>e.g. re-enable Block Public Access"]:::compute
    Ticket["Ticket for<br/>medium and low findings"]:::external
    Archive["S3 log archive<br/>Object Lock"]:::storage
    Trail --> Archive
    Trail --> Guard
    Guard --> Hub
    Config --> Hub
    Insp --> Hub
    Hub --> Bus
    Bus -->|"critical"| Page
    Bus -->|"known pattern"| Auto
    Hub -->|"medium and low"| Ticket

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

## 14. Incident response runbook

### 14.1 Severity levels

| Severity | Definition | Response |
|---|---|---|
| **SEV-1** | Confirmed breach of Restricted/Confidential data, payment fraud in progress, or a full product outage caused by an attack | Page immediately, incident commander assigned, leadership informed within 1 hour |
| **SEV-2** | Likely compromise of a single credential or workload, contained data exposure | Page on-call, contain within 4 hours |
| **SEV-3** | Suspicious activity, policy violation, high-severity finding without evidence of exploitation | Next business day |

### 14.2 Phases

| Phase | Key actions |
|---|---|
| **1 · Prepare** | Runbooks per scenario, break-glass role tested quarterly, contact list for the payment provider and AWS Support, forensic account ready |
| **2 · Detect and triage** | GuardDuty/Security Hub/alarm fires → on-call confirms scope: which product, account, resource and data class |
| **3 · Contain** | *Leaked access key* → deactivate it, revoke sessions. *Compromised task* → isolate with a deny-all security group, snapshot for forensics, scale replacement tasks. *Leaked secret* → rotate in Secrets Manager (services pick it up automatically). *Abusive traffic* → tighten WAF rate rules or add an IP set block. *Malicious links* → bulk-disable by owner or domain. |
| **4 · Eradicate** | Patch the vulnerability, remove persistence (unknown roles, keys, Lambda versions), redeploy from a clean pipeline build |
| **5 · Recover** | Restore from backups if data was altered (PITR), monitor closely, return to normal operation |
| **6 · Learn** | Blameless post-incident review within 5 business days. Add detections, tests and guardrails so the same issue can't recur. |

Legal and regulatory notification obligations (for example, data-breach notification timelines and payment-network rules) are assessed in phase 3 with the privacy owner.

---

## 15. Release security checklist

- [ ] New IAM permissions are scoped to named resources (no `*`), reviewed by a second engineer
- [ ] No secrets in code, images, Terraform variables or logs (secret scanner passes)
- [ ] New data fields classified. PII is encrypted, redacted in logs and covered by the deletion workflow.
- [ ] New endpoints have authentication, object-level authorisation, schema validation and rate limits
- [ ] New buckets are private, encrypted, versioned and reachable only through CloudFront OAC or pre-signed URLs
- [ ] New queues and topics have SSE-KMS and a DLQ with an alarm
- [ ] Dependencies and image scans show no critical vulnerabilities
- [ ] WAF rules updated for new public paths (in Count mode first)
- [ ] Threat model row updated for any new trust boundary

---

## Related documents

* [_canonical-reference.md](_canonical-reference.md): conventions for identity, secrets and encryption
* [09 · Networking and traffic routing](09-networking-and-traffic-routing.md): VPC tiers, security groups, origin protection
* [10 · Event-driven and messaging](10-event-driven-and-messaging.md): idempotency and DLQs
* [12 · Frontend and edge delivery](12-frontend-and-edge-delivery.md): security headers, pre-signed uploads
* [13 · Deployment and infrastructure](13-deployment-and-infrastructure.md): OIDC pipeline, accounts, backups
* [16 · Architecture decision records](16-architecture-decision-records.md): ADR-003, ADR-008, ADR-014, ADR-017, ADR-018
