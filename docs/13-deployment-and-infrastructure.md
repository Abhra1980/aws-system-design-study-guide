# 13 · Deployment and Infrastructure

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

This document covers how the four products are **built, shipped, scaled, backed up and recovered**: the AWS account layout, Terraform structure and state, container builds, the GitHub Actions pipeline with OIDC, the three deployment strategies (blue/green, canary, rolling) with their rollback triggers, auto-scaling policies, backups, disaster recovery per product, and how environments are kept alike.

## Table of contents

1. [Principles](#1-principles)
2. [AWS accounts and environments](#2-aws-accounts-and-environments)
3. [Infrastructure as Code with Terraform](#3-infrastructure-as-code-with-terraform)
4. [Building container images](#4-building-container-images)
5. [CI/CD pipeline: GitHub Actions + OIDC](#5-cicd-pipeline-github-actions--oidc)
6. [Deployment strategies](#6-deployment-strategies)
7. [Auto scaling](#7-auto-scaling)
8. [Backups](#8-backups)
9. [Disaster recovery](#9-disaster-recovery)
10. [Environment parity and configuration](#10-environment-parity-and-configuration)
11. [Cost guardrails in the platform](#11-cost-guardrails-in-the-platform)
12. [Related documents](#related-documents)

---

## 1. Principles

| Principle | What it means in practice |
|---|---|
| **Everything as code** | Every VPC, table, queue, role and alarm is created by Terraform. Nothing is clicked together in the console. |
| **Build once, promote everywhere** | One container image (tagged with the git SHA) moves from `dev` → `staging` → `prod`. It is never rebuilt per environment. |
| **Small, frequent, reversible releases** | Every production deployment can be rolled back automatically within minutes |
| **Alarms decide, not hope** | Deployments watch CloudWatch alarms and roll back on their own if health drops |
| **Recovery is rehearsed** | Backups are restored and DR failovers are exercised on a schedule. A plan that has never been tested should not be relied on. |

---

## 2. AWS accounts and environments

Each environment lives in its **own AWS account** under AWS Organizations. Accounts are the strongest isolation boundary AWS offers. A mistake or breach in `dev` cannot reach `prod` data, and each account's bill shows exactly what that environment costs.

```mermaid
flowchart TB
    Mgmt["Management account<br/>AWS Organizations · IAM Identity Center<br/>consolidated billing"]:::security
    subgraph SecurityOU["Security OU"]
        Audit["security-audit<br/>CloudTrail org trail · GuardDuty admin<br/>Security Hub · log archive · backup vault copies"]:::observe
    end
    subgraph InfraOU["Infrastructure OU"]
        Shared["shared-services<br/>ECR registries · gha-deploy-role trust<br/>Terraform state for shared stacks"]:::compute
    end
    subgraph WorkloadsOU["Workloads OU"]
        Dev["dev<br/>ap-south-1"]:::good
        Staging["staging<br/>ap-south-1"]:::network
        Prod["prod<br/>ap-south-1 primary<br/>ap-southeast-1 DR"]:::data
    end
    Gh["GitHub Actions<br/>OIDC"]:::external
    Mgmt --> SecurityOU
    Mgmt --> InfraOU
    Mgmt --> WorkloadsOU
    Gh -->|"push images"| Shared
    Gh -->|"deploy"| Dev
    Gh -->|"deploy"| Staging
    Gh -->|"deploy after approval"| Prod
    Shared -.->|"image pulls"| Dev
    Shared -.->|"image pulls"| Staging
    Shared -.->|"image pulls"| Prod
    Prod -.->|"logs, findings, backup copies"| Audit

    style SecurityOU fill:#ECFEFF,stroke:#0E7490,stroke-width:2px
    style InfraOU fill:#FFF7ED,stroke:#EA580C,stroke-width:2px
    style WorkloadsOU fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px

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

**Service control policies (SCPs)** apply guardrails that no one inside an account can override:

| SCP | Effect |
|---|---|
| `deny-leave-organization` | Accounts can't detach themselves from governance |
| `protect-security-services` | Nobody can stop CloudTrail, disable GuardDuty or delete Config recorders |
| `region-allow-list` | Only `ap-south-1`, `ap-southeast-1`, and `us-east-1` for global services (CloudFront certificates, IAM) |
| `deny-root-usage` | Root user actions are denied in member accounts |
| `require-encryption` | Deny creating unencrypted S3 buckets, EBS volumes or RDS instances |

All four products share these accounts. Within each account, resources are separated by the `<product>-<env>-<component>` naming convention, by tags and by per-product IAM roles and KMS keys.

---

## 3. Infrastructure as Code with Terraform

### 3.1 Repository layout

```text
infra/
├── modules/                       # reusable building blocks (versioned)
│   ├── network/                   # VPC, 3-tier subnets, NAT per AZ, endpoints, NACLs
│   ├── ecs-service/               # Fargate service, task roles, ALB target group, autoscaling, alarms
│   ├── lambda-api/                # API Gateway + Lambda + alias + CodeDeploy canary
│   ├── dynamodb-table/            # table, GSIs, TTL, PITR, KMS, autoscaling or on-demand
│   ├── rds-postgres/              # Multi-AZ instance, replicas, parameter group, secret rotation
│   ├── elasticache-redis/         # replication group, TLS, auth, alarms
│   └── observability/             # dashboards, SLO alarms, log groups, X-Ray sampling
├── live/                          # one folder per environment × product (small, readable)
│   ├── dev/
│   │   ├── network/
│   │   ├── linklite/
│   │   ├── picshare/
│   │   ├── chatpulse/
│   │   └── shopstack/
│   ├── staging/ …
│   └── prod/
│       ├── network/
│       ├── shopstack/
│       │   ├── main.tf            # composes modules for ShopStack
│       │   ├── variables.tf
│       │   ├── prod.auto.tfvars   # sizes, counts, alarm thresholds
│       │   └── backend.tf
│       └── shopstack-dr/          # Singapore warm-standby stack
└── global/                        # org SCPs, IAM Identity Center, Route 53 zones, ECR
```

### 3.2 State management

Terraform's **state** file is its memory of what it built. It is kept remotely, encrypted and locked:

```hcl
terraform {
  backend "s3" {
    bucket         = "tfstate-prod-111122223333"
    key            = "shopstack/terraform.tfstate"
    region         = "ap-south-1"
    encrypt        = true
    kms_key_id     = "alias/terraform-state"
    dynamodb_table = "terraform-locks"   # prevents two applies at once
  }
}
```

* One state bucket per account (`tfstate-<env>-<account-id>`), with **versioning** (roll back a corrupted state), SSE-KMS and Block Public Access.
* One **DynamoDB lock table** (`terraform-locks`) per account. A second `terraform apply` waits instead of corrupting state. Newer Terraform versions can also lock with an S3 lock file (`use_lockfile = true`), which can replace the table after the team upgrades.
* Small state files (one per environment × product) keep plans fast, and a mistake in one only affects that one.
* Only the pipeline's `gha-deploy-role` can write state. Humans get read-only access.

### 3.3 Using a module

```hcl
module "order_service" {
  source = "../../../modules/ecs-service"

  name              = "shopstack-prod-order-service"
  image             = "111122223333.dkr.ecr.ap-south-1.amazonaws.com/shopstack/order-service:${var.git_sha}"
  cpu               = 1024
  memory            = 2048
  desired_count     = 3
  min_count         = 3
  max_count         = 30
  subnets           = module.network.private_app_subnet_ids
  security_groups   = [module.network.sg_app_id]
  target_group_path = "/v1/orders*"
  listener_priority = 40
  deployment        = "blue_green"           # CodeDeploy; see section 6
  scaling = {
    cpu_target_percent      = 60
    requests_per_target     = null
  }
  secrets = {
    DB_SECRET_ARN = module.orders_db.app_secret_arn
  }
  alarms_sns_topic = module.observability.oncall_topic_arn
}
```

---

## 4. Building container images

PicShare and ShopStack services ship as container images. They are built once per commit, scanned, and stored in ECR in `shared-services`.

```dockerfile
# ---- build stage: full toolchain, never shipped ----
FROM public.ecr.aws/docker/library/node:20-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# ---- runtime stage: small, non-root, read-only friendly ----
FROM public.ecr.aws/docker/library/node:20-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
USER node
EXPOSE 8080
HEALTHCHECK CMD node dist/healthcheck.js || exit 1
CMD ["node", "dist/server.js"]
```

| Practice | Reason |
|---|---|
| Multi-stage build | Compilers and dev dependencies never reach production, which makes images smaller and the attack surface lower |
| Non-root user, read-only root filesystem in the task definition | Limits damage if the app is compromised |
| Tag = **git SHA**, ECR **tag immutability** on | The image that was tested is exactly the image that runs |
| **Scan on push** (Amazon Inspector) | Critical vulnerabilities fail the pipeline |
| SBOM generated per image | We know exactly which libraries are in production |
| **arm64 (Graviton)** images | Better price-performance on Fargate and Lambda |
| ECR replication to `ap-southeast-1` | DR stacks can pull images even if Mumbai is unavailable |

Lambda functions (LinkLite, ChatPulse, `image-resizer`, `click-aggregator`) are packaged as zip archives, or as container images when they need native libraries (the image resizer).

---

## 5. CI/CD pipeline: GitHub Actions + OIDC

### 5.1 Stages and gates

```mermaid
flowchart LR
    subgraph PR["Pull request"]
        Lint["Lint and unit tests"]:::compute
        Sast["SAST + secret scan<br/>+ dependency audit"]:::security
        Plan["terraform fmt · validate<br/>plan posted to PR"]:::compute
        Review["Code review<br/>1 approval, 2 for IAM or infra"]:::client
    end
    subgraph Main["Merge to main"]
        Build["Build image<br/>tag = git SHA"]:::compute
        Scan["Inspector scan<br/>block on critical"]:::security
        Push["Push to ECR<br/>shared-services"]:::storage
    end
    subgraph Promote["Promotion"]
        DevDeploy["Deploy dev<br/>automatic"]:::good
        ItTests["Integration and<br/>contract tests"]:::observe
        StgDeploy["Deploy staging<br/>automatic"]:::network
        LoadTests["Smoke + load tests<br/>SLO check"]:::observe
        Approval["Manual approval<br/>GitHub environment prod"]:::client
        ProdDeploy["Deploy prod<br/>blue/green · canary · rolling"]:::data
        Watch["Alarms watched<br/>auto-rollback"]:::observe
    end
    Lint --> Sast --> Plan --> Review
    Review --> Build --> Scan --> Push
    Push --> DevDeploy --> ItTests --> StgDeploy --> LoadTests --> Approval --> ProdDeploy --> Watch
    Watch -.->|"alarm in ALARM state"| Rollback["Automatic rollback"]:::bad

    style PR fill:#FFFBEB,stroke:#B45309,stroke-width:2px
    style Main fill:#FFF7ED,stroke:#EA580C,stroke-width:2px
    style Promote fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px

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

### 5.2 Short-lived credentials with OIDC

The workflow asks GitHub for an OIDC token and swaps it for temporary credentials of `gha-deploy-role` in the target account. **No AWS keys are stored in GitHub.** The role's trust policy accepts only this repository's matching environment (see [11 · Security](11-security-architecture.md#44-cicd-identity-github-actions-with-oidc)).

```yaml
name: deploy-order-service
on:
  push:
    branches: [main]

permissions:
  id-token: write      # allow the job to request an OIDC token
  contents: read

jobs:
  deploy-prod:
    runs-on: ubuntu-latest
    environment: prod  # requires reviewer approval; matches the role's sub claim
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::111122223333:role/gha-deploy-role
          aws-region: ap-south-1
      - name: Terraform apply (image tag = commit SHA)
        run: |
          cd infra/live/prod/shopstack
          terraform init -input=false
          terraform apply -input=false -auto-approve -var "git_sha=${GITHUB_SHA}"
      - name: Start blue/green deployment
        run: ./scripts/deploy-ecs-bluegreen.sh shopstack-prod-order-service "${GITHUB_SHA}"
```

### 5.3 Database migrations

Schema changes follow **expand → migrate → contract**, so old and new code can run side by side during a deployment and during a rollback:

1. **Expand**: add new columns or tables (nullable, with defaults). Never rename or drop in the same release.
2. Deploy code that writes to both the old and new shapes and reads from the new one.
3. **Backfill** in batches with a one-off ECS task.
4. **Contract**: drop the old columns in a later release, once no running version uses them.

Migrations run as a one-off ECS task **before** the new version takes traffic. They must be backward compatible, which is what makes blue/green rollback safe.

---

## 6. Deployment strategies

| Workload type | Strategy | Why |
|---|---|---|
| ECS **APIs** (PicShare, ShopStack services behind an ALB) | **Blue/green** via AWS CodeDeploy | A complete new copy is tested before any customer sees it, and rollback is an instant traffic switch |
| **Lambda** (LinkLite, ChatPulse, `image-resizer`, `click-aggregator`) | **Canary**: 5 % for 10 min, then 100 % | Real traffic tests the new version on a small slice. Problems affect few users. |
| ECS **queue workers** (fan-out workers, inventory/notification consumers) | **Rolling** | No load-balancer traffic to shift. Workers drain gracefully and the queue buffers any gap. |

### 6.1 Blue/green for ECS APIs

```mermaid
flowchart LR
    Users["Users"]:::client
    Alb["ALB"]:::network
    subgraph Blue["BLUE · current version v41 · 100 % traffic"]
        BlueTasks["order-service v41<br/>3 tasks · tg-order-blue"]:::compute
    end
    subgraph Green["GREEN · new version v42"]
        GreenTasks["order-service v42<br/>3 tasks · tg-order-green"]:::compute
    end
    Test["Test listener :8443<br/>pre-traffic smoke tests"]:::observe
    Alarms["CloudWatch alarms<br/>5xx · latency · errors"]:::observe
    Cd["CodeDeploy"]:::security
    Users --> Alb
    Alb ==>|"prod listener :443"| BlueTasks
    Alb -.->|"after tests pass, switch"| GreenTasks
    Test --> GreenTasks
    Cd -->|"1 · start green"| GreenTasks
    Cd -->|"2 · run hooks"| Test
    Cd -->|"3 · shift traffic"| Alb
    Alarms -->|"4 · ALARM means switch back to blue"| Cd

    style Blue fill:#EFF6FF,stroke:#2563EB,stroke-width:2px
    style Green fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px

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

**Step by step**

1. CodeDeploy starts the green task set with the new image in a second target group (`tg-order-green`).
2. A **test listener on port 8443** (reachable only from the pipeline's test runner) routes to green. Pre-traffic hooks run smoke tests against real dependencies.
3. When the tests pass, the production listener switches to green.
4. Blue stays running for a **30-minute bake time**. If any rollback alarm fires, CodeDeploy switches the listener back to blue in seconds.
5. After the bake time, blue is terminated.

Rollback is only safe if the old version still works with the current data and configuration. That is why migrations are expand-only (see §5.3).

### 6.2 Canary for Lambda

Each function has an alias `live`. CodeDeploy shifts the alias's traffic weights: **5 % to the new version for 10 minutes** (a custom deployment configuration, `Canary5Percent10Minutes`), then 100 %.

```mermaid
flowchart LR
    Callers["API Gateway / SQS<br/>invoke alias live"]:::edge
    Alias["Lambda alias live<br/>weighted routing"]:::compute
    Old["Version 17<br/>95 % for 10 min"]:::compute
    New["Version 18<br/>5 % canary"]:::good
    Pre["PreTraffic hook<br/>synthetic test invoke"]:::observe
    Alarms["Alarms<br/>errors · throttles · p99 duration"]:::observe
    Decision{"Healthy after<br/>10 minutes?"}:::edge
    Full["Shift 100 % to v18"]:::good
    Back["Roll back:<br/>100 % to v17"]:::bad
    Callers --> Alias
    Alias -->|"95 %"| Old
    Alias -->|"5 %"| New
    Pre --> New
    New --> Alarms --> Decision
    Decision -->|"yes"| Full
    Decision -->|"no"| Back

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

For LinkLite at 12,000 req/s peak, 5 % means about 600 requests per second exercise the new code, which is enough signal within minutes while keeping 95 % of users on the proven version.

### 6.3 Rolling for queue workers

* ECS deployment settings: `minimumHealthyPercent = 100`, `maximumPercent = 200`. New tasks start before old ones stop, so capacity never dips.
* **Deployment circuit breaker** with automatic rollback: if new tasks keep failing to reach a steady state, ECS reverts to the last good task definition.
* **Graceful shutdown**: on `SIGTERM`, a worker stops receiving new messages and finishes the one in hand (task `stopTimeout = 120 s`). Anything unfinished simply reappears in the queue after its visibility timeout. Consumers are idempotent, so that is safe.

### 6.4 Rollback triggers

| Alarm (evaluated during the deployment window) | Threshold | Applies to |
|---|---|---|
| HTTP 5xx rate (ALB target or API Gateway) | > 1 % for 2 minutes | All APIs |
| p99 latency | > SLO threshold for 5 minutes (e.g. LinkLite redirect > 100 ms) | All APIs |
| Lambda `Errors` / `Invocations` | > 1 % for 2 minutes | All Lambda canaries |
| Lambda `Throttles` | > 0 sustained for 2 minutes | All Lambda canaries |
| DLQ `ApproximateNumberOfMessagesVisible` | > 0 | Queue workers |
| Business KPI (orders per minute, messages delivered per minute) | Drop > 30 % against the same time last week | ShopStack `order-service`, ChatPulse |
| ECS tasks failing health checks | > 2 replacements in 5 minutes | ECS services |

---

## 7. Auto scaling

### 7.1 Policies per service

| Product · component | Scaling mechanism | Min / max | Policy |
|---|---|---|---|
| LinkLite redirect Lambda | Lambda concurrency | Provisioned concurrency 50 (daytime schedule) | Provisioned concurrency removes cold starts on the hot path. Account concurrency limit raised for the 12,000 req/s peak. |
| LinkLite create-link Lambda | On-demand concurrency | Reserved 100 | Reserved concurrency caps it, so abuse cannot starve redirects |
| LinkLite `click-aggregator` | SQS event source scaling | Max concurrency 20 | Batch 100, window 5 s |
| PicShare `feed-service` | ECS target tracking | 4 / 60 tasks | `ALBRequestCountPerTarget` = 1,000 **and** CPU 60 % |
| PicShare `post-service`, `user-service`, `social-graph-service` | ECS target tracking | 2 / 30 tasks each | CPU 60 % |
| PicShare fan-out workers | ECS step scaling on **backlog per task** | 2 / 80 tasks | Target 500 visible messages per task on `picshare-feed-fanout` |
| PicShare `image-resizer` | Lambda | Reserved concurrency 200 | Protects downstream DynamoDB and limits cost during upload bursts |
| ChatPulse handlers | Lambda | Reserved 3,000 for `sendMessage` | Sized for 25,000 msg/s peak at about 100 ms per invocation |
| ShopStack `catalog-service` | ECS target tracking | 3 / 40 tasks | `ALBRequestCountPerTarget` = 800 |
| ShopStack `order-service`, `payment-service` | ECS target tracking | **3** / 30 tasks | CPU 60 %. Minimum 3, one per AZ, for availability. |
| ShopStack `inventory-service` workers | ECS backlog per task | 2 / 40 tasks | Target 100 visible messages per task |
| ShopStack all services | **Scheduled scaling** | — | 1 hour before a planned sale, raise minimums to 3 × normal |
| DynamoDB tables | On-demand (LinkLite, ChatPulse) · provisioned + auto scaling at 70 % utilisation (PicShare `feed_items`) | — | On-demand for spiky or unknown load, provisioned where load is steady and large |
| RDS PostgreSQL | Vertical (instance class) + read replicas · **storage autoscaling** on | — | Replicas added ahead of known peaks (PicShare has 2) |

The general Auto Scaling idea of **minimum, desired and maximum capacity** applies everywhere: for example, minimum 2, desired 2, maximum 10. Scale-out keeps performance steady, scale-in saves money, and the minimum protects availability. The same concepts govern EC2 Auto Scaling groups if any workload ever runs on EC2 capacity providers.

### 7.2 Scaling workers on queue backlog

CPU is a poor signal for queue workers. A worker waiting on a slow downstream call uses little CPU even while thousands of messages pile up. **Backlog per task** measures what matters:

```mermaid
flowchart LR
    Queue["SQS picshare-feed-fanout<br/>ApproximateNumberOfMessagesVisible"]:::messaging
    Tasks["ECS service<br/>RunningTaskCount"]:::compute
    Metric["CloudWatch metric math<br/>backlog per task = visible ÷ running"]:::observe
    Policy{"Backlog per task<br/>vs target 500"}:::edge
    Out["Scale out<br/>add tasks"]:::good
    In["Scale in<br/>remove tasks, never below min 2"]:::network
    Hold["Hold steady"]:::compute
    Queue --> Metric
    Tasks --> Metric
    Metric --> Policy
    Policy -->|"above 500"| Out
    Policy -->|"well below 500 for 15 min"| In
    Policy -->|"near 500"| Hold
    Out -.->|"more consumers drain the queue"| Queue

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

The target of 500 messages per task comes from the business goal: posts must reach feeds in under 10 s (p95). A task processes about 50 messages per second, so 500 messages is about 10 seconds of work.

---

## 8. Backups

| Data | Mechanism | Retention | Copy to DR region |
|---|---|---|---|
| RDS PostgreSQL (PicShare, ShopStack) | Automated backups + **point-in-time recovery** (restore to any second within the window) | 14 days PITR | Snapshots copied daily to `ap-southeast-1` (plus the live cross-region replica) |
| DynamoDB tables (all products) | **PITR** enabled on every table | 35 days | Global tables (LinkLite, ChatPulse, PicShare `posts`) + AWS Backup copies |
| S3 buckets | **Versioning** + lifecycle (non-current versions expire after 30 days) | 30 days of versions | **Cross-region replication** for media and product images |
| OpenSearch `products` index | Automated hourly snapshots + daily manual snapshot to S3 | 14 days | Snapshot bucket replicated. The index can also be rebuilt from RDS. |
| ElastiCache | Daily snapshot (convenience only; cache data is rebuildable) | 1 day | No |
| Terraform state | S3 versioning | 90 days | Replicated |

**AWS Backup plans** (managed centrally, backup vault in each account plus copies to a locked vault in `security-audit`):

| Plan | Schedule | Retention | Vault lock |
|---|---|---|---|
| `daily` | 01:00 IST | 35 days | Compliance mode |
| `monthly` | 1st of month | 12 months | Compliance mode |

Backups that are never restored are only a hope. A **quarterly restore test** restores one RDS database and one DynamoDB table into an isolated account, runs data-integrity checks, and records the time taken, which is evidence against the RTO.

---

## 9. Disaster recovery

### 9.1 Strategy per product

The DR targets come straight from the canonical reference. Each product gets the cheapest strategy that still meets its RTO (how long we can be down) and RPO (how much recent data we can afford to lose).

| Product | Strategy | RTO | RPO | Key mechanisms |
|---|---|---|---|---|
| **LinkLite** | Multi-site **active-active** | ≤ 5 min | ≤ 1 min | DynamoDB global tables, Route 53 latency routing + health checks |
| **ChatPulse** | **Warm standby** | ≤ 15 min | ≤ 1 min | DynamoDB global tables, scaled-down stack in Singapore, Route 53 failover |
| **ShopStack** | **Warm standby** | ≤ 30 min | ≤ 5 min | RDS cross-region read replica (promote), S3 CRR, OpenSearch snapshots, Route 53 failover |
| **PicShare** | **Pilot light** | ≤ 2 h | ≤ 15 min | S3 CRR, RDS cross-region replica, DynamoDB PITR + global tables for `posts`, Terraform to start compute |

```mermaid
flowchart LR
    Br["Backup and restore<br/>hours to days · lowest cost<br/>not used for prod"]:::network
    Pl["Pilot light<br/>data replicated, compute off<br/>PicShare · RTO 2 h"]:::compute
    Ws["Warm standby<br/>small live copy, scale up<br/>ShopStack 30 min · ChatPulse 15 min"]:::cache
    Aa["Multi-site active-active<br/>both regions serve<br/>LinkLite · RTO 5 min"]:::good
    Br -->|"faster recovery, higher cost"| Pl
    Pl -->|"faster recovery, higher cost"| Ws
    Ws -->|"faster recovery, higher cost"| Aa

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

### 9.2 Failover runbooks (summary)

**LinkLite (automatic)**
1. Route 53 health checks on the Mumbai origin fail (3 × 10 s) and latency records stop returning Mumbai.
2. CloudFront resolves `origin.lnk.example` to Singapore. DynamoDB global tables already hold the data.
3. On-call verifies the Singapore dashboards and raises Lambda concurrency there if needed. No other action is required.

**ChatPulse (warm standby, target 15 min)**
1. Declare the incident and confirm Mumbai is impaired, not just one component.
2. Scale the Singapore Lambda reserved concurrency and ElastiCache to production size (pre-written Terraform variables).
3. Flip the Route 53 failover records for `ws.` and `api.chatpulse.example`, or let the health checks do it.
4. Clients reconnect automatically (back-off with jitter) and call `GET /v1/sync`. Global tables hold the messages.
5. Watch the connection-success and delivery-latency SLOs.

**ShopStack (warm standby, target 30 min)**
1. Declare the incident and **pause the outbox relays and queue consumers** in Mumbai, if reachable, to avoid split-brain writes.
2. **Promote** the Singapore RDS read replica to primary (minutes). Update the `svc.internal` DB records.
3. Scale Singapore ECS services from minimum to production counts. Restore the OpenSearch index from the latest snapshot, and run a catch-up reindex from RDS.
4. Route 53 fails `origin-api.shopstack.example` over to the Singapore ALB, and CloudFront follows.
5. Run smoke tests: browse, search, add to cart, place a test order with the provider's test mode.
6. Reconcile payments that were in flight during the switch against the provider's records.

**PicShare (pilot light, target 2 h)**
1. Switch `api.picshare.example` to the secondary maintenance page. Images keep working, because CloudFront serves them from the replicated bucket.
2. `terraform apply` the `picshare-dr` stack: ALB, ECS services, Redis. Container images are already replicated in ECR.
3. Promote the RDS replica. DynamoDB `posts` is a global table. Restore other tables to Singapore from PITR or backup copies if needed.
4. Point the failover record at the new Singapore ALB and run smoke tests.

### 9.3 Copying data is not a DR plan

A region failover also needs:

- [ ] **Secrets** replicated (Secrets Manager replica secrets) and **KMS multi-Region keys**
- [ ] **ACM certificates** for regional endpoints already issued in `ap-southeast-1`
- [ ] **Container images** replicated in ECR, and Lambda artefacts in a replicated S3 bucket
- [ ] **IAM roles** and policies deployed in the DR region by the same Terraform
- [ ] **DNS** TTLs of 60 s and health checks in place before the disaster
- [ ] **Quotas** (Lambda concurrency, Fargate vCPUs) raised in the DR region ahead of time
- [ ] **Runbooks** current, with named owners

### 9.4 DR drill schedule

| Drill | LinkLite | ChatPulse | ShopStack | PicShare |
|---|---|---|---|---|
| Component game day (kill a task, an AZ or the cache) | Monthly | Monthly | Monthly | Quarterly |
| Regional failover in staging | Quarterly | Quarterly | Quarterly | Twice a year |
| Regional failover in production | Twice a year (it is automatic, so verify it) | Yearly | Yearly, outside sale seasons | Yearly (data-restore drill) |
| Backup restore test | Quarterly | Quarterly | Quarterly | Quarterly |

Every drill records the **actual** RTO and RPO achieved. Any gap against the targets becomes a tracked action item.

---

## 10. Environment parity and configuration

### 10.1 How environments differ (on purpose)

| Aspect | `dev` | `staging` | `prod` |
|---|---|---|---|
| Purpose | Developer integration, fast feedback | Production rehearsal, load tests | Customers |
| Topology | Same Terraform modules | Same | Same |
| Availability Zones | 2 | 3 | 3 |
| NAT gateways | 1 (cost) | 3 | 3 |
| RDS | Single-AZ, small | Multi-AZ, medium | Multi-AZ + replicas, sized for peak |
| Minimum tasks | 1 per service | 2 | 2–4 (3 for critical services) |
| Data | Synthetic seed data | Anonymised production-shaped data | Real |
| DR region stack | None | Failover-test copy | Yes |
| Deployment approval | Automatic | Automatic | Manual approval + automatic rollback |

The rule is **same shape, different size**. Staging differs from production only in scale and data, never in architecture, so a test that passes in staging means something.

### 10.2 Configuration

* Configuration lives in **SSM Parameter Store** under a predictable hierarchy: `/<product>/<env>/<service>/<key>`, for example `/shopstack/prod/order-service/reservation_ttl_minutes = 15` and `/picshare/prod/feed-service/celebrity_threshold = 100000`.
* Secrets live in **Secrets Manager** (see [11 · Security](11-security-architecture.md#5-secrets-and-configuration)), never in parameters or code.
* **Feature flags** (also in Parameter Store, refreshed every 5 minutes) separate *deploying* code from *releasing* a feature. A risky feature can be switched off without a deployment.
* Services follow twelve-factor style: identical images everywhere, and behaviour driven only by configuration and secrets injected at start-up.

---

## 11. Cost guardrails in the platform

| Guardrail | Detail |
|---|---|
| Mandatory tags | `product`, `env`, `owner`, `cost-center`, enforced by an SCP / tag policy and Terraform defaults |
| **AWS Budgets** per account and product | Alerts at 80 % and 100 % of forecast |
| **Savings Plans** | Compute Savings Plans cover the steady Fargate and Lambda baseline |
| **Graviton (arm64)** | Default architecture for Fargate tasks and Lambda functions |
| **Fargate Spot** | Interruption-tolerant consumers such as `shopstack-analytics-queue` loaders and PicShare back-fill jobs |
| Right-sizing reviews | Monthly review of Compute Optimizer recommendations |
| Idle resource sweeps | Weekly report of unattached EBS volumes, idle load balancers and old snapshots in non-prod |
| S3 lifecycle | Originals move to S3 Glacier Instant Retrieval after 90 days. Logs move to Glacier after 30 days. |
| Non-prod schedules | `dev` ECS services scale to zero overnight and at weekends |

---

## Related documents

* [_canonical-reference.md](_canonical-reference.md): §2 Global conventions, §9 DR targets and deployment strategies
* [09 · Networking and traffic routing](09-networking-and-traffic-routing.md): Route 53 failover and multi-region traffic
* [10 · Event-driven and messaging](10-event-driven-and-messaging.md): queue metrics used for scaling and rollback
* [11 · Security architecture](11-security-architecture.md): OIDC trust policy, accounts, audit logging
* [14 · Non-functional requirements](14-non-functional-requirements.md): SLOs that drive alarms and scaling targets
* [15 · Implementation roadmap](15-implementation-roadmap.md): when each piece of infrastructure is built
* [16 · Architecture decision records](16-architecture-decision-records.md): ADR-002, ADR-007, ADR-020, ADR-021
