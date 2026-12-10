# Chapter 16 · Security on AWS — IAM, Secrets and Encryption

**Part 2 — The AWS Toolbox** · ⏱️ ~9 min read

> [!NOTE]
> **In one line:** Good security means every person and every program gets only the access it truly needs, secrets never live in code, and data is locked both while it travels and while it rests.

## The big idea

Security is not a feature you bolt on at the end, like a coat of paint. It is part of the foundation. If you design a building and only think about locks after the walls are up, you end up with doors in strange places and windows that cannot close. Software is the same.

On AWS, security answers four simple questions:

1. **Who are you?** (identity — proving you are who you say you are)
2. **What are you allowed to do?** (permissions — what you can touch, and how)
3. **How do we keep secrets secret?** (passwords, API keys, certificates)
4. **How do we protect the data itself?** (encryption, network rules, filtering bad traffic)

The most important rule of all is called **least privilege**. It means: give each user or program the *smallest* set of permissions that still lets it do its job — nothing more. If a program only needs to *read* photos from one storage bucket, it should not be able to *delete* them, and it certainly should not be able to touch your database.

## Real-life analogy

> [!TIP]
> **Think of a modern office building.**
> - Your **ID badge** says who you are and which floors you can enter — that is **IAM** (Identity and Access Management).
> - A **visitor pass** that expires at 6 pm is a **temporary credential** — much safer than handing out a permanent master key.
> - The **key safe** in the manager's office, where spare keys are stored and changed regularly, is **Secrets Manager**.
> - The **lock on each filing cabinet** is **encryption at rest**, managed with **KMS** (Key Management Service).
> - **Sealed envelopes** for internal mail are **encryption in transit** (TLS certificates from **ACM**, AWS Certificate Manager).
> - The **security guard at the front door** who turns away suspicious visitors is **AWS WAF** (Web Application Firewall).
> - The **flood barrier** that holds back a sudden wave of water is **AWS Shield**, which absorbs DDoS (Distributed Denial of Service) floods.

## How it works

### Defence in depth — many layers, not one wall

No single control is perfect, so we stack several. An attacker who gets past one layer still meets the next.

```mermaid
flowchart LR
    User["👤 Users and attackers<br/>on the internet"]
    subgraph Edge["Edge protection"]
        Shield["AWS Shield<br/>absorbs DDoS floods"]
        Waf["AWS WAF<br/>blocks SQL injection, bots,<br/>rate-based rules"]
        CF["CloudFront + ACM<br/>HTTPS only (TLS 1.2+)"]
    end
    subgraph VPC["Private network (VPC)"]
        Alb["ALB<br/>sg-alb: 443 from internet"]
        App["App service<br/>sg-app: only from sg-alb<br/>IAM task role"]
        Db["Database<br/>sg-db: only from sg-app<br/>encrypted with KMS"]
    end
    subgraph Vault["Secrets and keys"]
        Sm["Secrets Manager<br/>DB password, API keys"]
        Kms["KMS<br/>encryption keys"]
    end
    User --> Shield --> Waf --> CF --> Alb --> App --> Db
    App -.->|"fetch secret at runtime"| Sm
    Sm -.->|"decrypt"| Kms
    Db -.->|"data keys"| Kms
    class User client
    class Shield,Waf,CF edge
    class Alb network
    class App compute
    class Db data
    class Sm,Kms security
    style Edge fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style VPC fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Vault fill:#F8FAFC,stroke:#334155,stroke-width:2px,stroke-dasharray:6 4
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

### IAM in four words: users, groups, roles, policies

| Word | Plain-English meaning | Example |
|---|---|---|
| **User** | A long-lived identity for one human (or, rarely, a tool) | `priya` who logs in to the console |
| **Group** | A bag of users who share permissions | `developers`, `on-call` |
| **Role** | A "hat" that a person or a program can wear for a short time. Wearing it gives **temporary credentials** that expire automatically | `picshare-prod-post-service-role` |
| **Policy** | A JSON document listing what is allowed or denied, on which resources | "may read objects in bucket X" |

The golden rule for programs: **programs wear roles; they never carry keys.** A role hands out short-lived credentials (typically valid for an hour or less) that AWS rotates for you. A hard-coded access key, by contrast, lives forever and leaks easily — into Git history, logs or screenshots.

### Roles versus hard-coded keys

```mermaid
flowchart TB
    subgraph Bad["❌ Avoid: hard-coded keys"]
        Code1["App code contains<br/>ACCESS_KEY + SECRET"]
        Git1["Pushed to Git"]
        Leak["Key leaks and never expires"]
        Code1 --> Git1 --> Leak
    end
    subgraph Good["✅ Do this: IAM role"]
        App2["App on EC2 / ECS / Lambda"]
        Role["IAM role with only<br/>s3:GetObject on one bucket"]
        Sts["Temporary credentials<br/>auto-rotated by AWS"]
        S3["S3 bucket"]
        App2 -->|"assumes"| Role --> Sts -->|"signed request"| S3
    end
    class Code1,Git1,Leak bad
    class App2 compute
    class Role,Sts security
    class S3 storage
    style Bad fill:#FFF1F2,stroke:#BE123C,stroke-width:2px
    style Good fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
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

### Where each kind of program gets its role

| Where the code runs | How it gets temporary credentials |
|---|---|
| EC2 virtual server | **Instance profile** (a role attached to the instance) |
| ECS / Fargate container | **Task role** defined in the task definition |
| Lambda function | **Execution role** |
| Kubernetes pod on EKS | **IRSA** (IAM Roles for Service Accounts) or **EKS Pod Identity** |
| GitHub Actions pipeline | **OIDC** (OpenID Connect) federation — GitHub proves who it is, AWS hands back a short-lived role session |

### CI/CD without stored keys — GitHub OIDC

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) CI pipeline
        participant GH as GitHub Actions job
    end
    box rgb(237,233,254) AWS identity
        participant STS as AWS STS
        participant Role as gha-deploy-role
    end
    box rgb(255,237,213) Target
        participant Ecr as ECR and ECS
    end
    GH->>GH: Request a signed OIDC token from GitHub
    GH->>STS: AssumeRoleWithWebIdentity with the token
    STS->>Role: Check trust policy (repo, branch, audience)
    Role-->>STS: Trust OK
    STS-->>GH: Temporary credentials (expire in about 1 hour)
    rect rgb(220,252,231)
        GH->>Ecr: Push image and deploy using temporary credentials
    end
    Note over GH,Ecr: No AWS access key is ever stored in GitHub secrets
```

## On AWS

| Need | Service | One-line explanation |
|---|---|---|
| Who can do what | **IAM** | Users, groups, roles and JSON policies |
| App login for customers | **Amazon Cognito** | Sign-up/sign-in, issues JWT tokens |
| Store secrets | **Secrets Manager** | Encrypted storage for passwords and API keys, with automatic rotation for supported databases |
| Store config | **SSM Parameter Store** | Key-value config; `SecureString` parameters are encrypted with KMS |
| Encryption keys | **KMS** | Creates and guards keys; every use is logged in CloudTrail |
| TLS certificates | **ACM** | Free public certificates for CloudFront/ALB, renewed automatically |
| Filter web attacks | **AWS WAF** | Rules for SQL injection, cross-site scripting, bad bots, rate limits |
| DDoS protection | **AWS Shield** | Standard is automatic and free; Advanced adds 24/7 response help |
| Audit trail | **CloudTrail** | A record of every API call: who did what, when |

**Secrets Manager or Parameter Store?**

| | Secrets Manager | Parameter Store |
|---|---|---|
| Best for | Database passwords, third-party API keys | Feature flags, URLs, non-secret config (and simple secrets) |
| Automatic rotation | Yes (built in for RDS and others) | No (you build it) |
| Cost | Paid per secret per month | Standard parameters are free |

**Encryption, in two flavours:**
- **In transit** — data moving over a network is wrapped in TLS (the "padlock" in your browser). Use HTTPS everywhere, including between internal services.
- **At rest** — data sitting on disk (S3, EBS, RDS, DynamoDB) is encrypted with KMS keys. Turning it on is usually a single checkbox or Terraform line.

## Worked example

**PicShare's `post-service` needs to read resized images and the database password.**

1. Create a task role `picshare-prod-post-service-role`.
2. Attach a policy that allows **only** what it needs:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadDerivedImagesOnly",
      "Effect": "Allow",
      "Action": ["s3:GetObject"],
      "Resource": "arn:aws:s3:::picshare-prod-media-derived/*"
    },
    {
      "Sid": "ReadOwnDbSecret",
      "Effect": "Allow",
      "Action": ["secretsmanager:GetSecretValue"],
      "Resource": "arn:aws:secretsmanager:ap-south-1:111122223333:secret:picshare-prod-rds-*"
    }
  ]
}
```

3. At start-up, the service asks Secrets Manager for the password **at runtime** — the password never appears in code, in the container image or in environment files checked into Git.
4. The security groups make sure only `sg-app` can reach the database on port 5432.

If this service were ever compromised, the attacker could read thumbnails and one secret — not delete buckets, not read other products' data. That is least privilege paying off.

## Common mistakes

> [!WARNING]
> - **Attaching `AdministratorAccess` "just to make it work".** It always works — for attackers too.
> - **Hard-coding keys or passwords** in source code, Dockerfiles or `.env` files committed to Git.
> - **Using the root account** for daily work. Lock it away with MFA (multi-factor authentication) and never create access keys for it.
> - **Public S3 buckets** by accident. Keep "Block Public Access" on and serve files through CloudFront instead.
> - **Databases in public subnets.** A database should never have a route from the internet.
> - **Forgetting the "boring" layers** — no CloudTrail, no alarms on failed logins, no WAF in front of a public API.

## 🎯 Interview tip

When you draw any architecture, spend 60 seconds narrating security out loud: *"Traffic arrives over HTTPS through CloudFront with WAF and Shield. Services run in private subnets, each with its own least-privilege IAM role. Secrets come from Secrets Manager at runtime. Data is encrypted at rest with KMS and in transit with TLS. Security groups chain ALB → app → database."* That one paragraph signals maturity and covers most follow-up questions.

## Key takeaways

> [!IMPORTANT]
> - **Least privilege** is the number-one security principle: smallest permissions that still do the job.
> - Programs use **roles with temporary credentials** (instance profile, task role, execution role, IRSA/Pod Identity, GitHub OIDC) — never long-lived keys.
> - Secrets live in **Secrets Manager** or **Parameter Store**, fetched at runtime.
> - Encrypt **in transit** (TLS via ACM) and **at rest** (KMS).
> - Put **WAF** and **Shield** at the edge and keep databases in **isolated private subnets**.

## Quick check

1. A Lambda function needs to write items to one DynamoDB table. What should you give it?
2. Why is a GitHub OIDC role safer than storing an AWS access key in GitHub secrets?
3. What is the difference between encryption in transit and encryption at rest?

<details><summary>Answer</summary>

1. An **execution role** whose policy allows only `dynamodb:PutItem` (and maybe `UpdateItem`) on that one table's ARN.
2. OIDC hands out **short-lived** credentials tied to a specific repository and branch; there is no permanent key that can leak and be reused forever.
3. **In transit** protects data while it moves across a network (TLS/HTTPS). **At rest** protects data stored on disk (KMS-encrypted S3, EBS, RDS, DynamoDB).

</details>

---
[← Previous: Route 53 and API Gateway](15-route53-api-gateway.md) · [Contents](README.md) · [Next: Monitoring and Observability →](17-monitoring-observability.md)
