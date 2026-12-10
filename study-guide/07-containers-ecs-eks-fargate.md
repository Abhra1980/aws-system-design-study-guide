# Chapter 7 · Containers: ECS, EKS and Fargate

**Part 2 — The AWS Toolbox** · ⏱️ ~9 min read

> [!NOTE]
> **In one line:** A container packs your code with everything it needs to run; ECS and EKS are AWS services that start, place, heal and scale those containers, and Fargate runs them without you managing any servers.

## The big idea

Ever heard "but it works on my machine"? An app that runs perfectly on a developer's laptop fails on the server because the server has a different version of Node.js, a missing library or a different setting.

A **container** solves this. It bundles **your code + its libraries + its runtime + its settings** into one sealed package called an **image**. The same image runs identically on a laptop, a test server and production. **Docker** is the most popular tool for building and running containers.

Containers are also **lightweight**. A virtual machine carries a whole operating system; containers on the same host share the host's OS kernel, so they start in seconds and you can pack many onto one machine.

But once you have dozens of containers across many machines, new questions appear: Which machine should each container run on? What happens when one crashes? How do you roll out a new version without downtime? How do containers find each other? Answering these is called **container orchestration**, and that is the job of **ECS** and **EKS**.

## Real-life analogy

> [!TIP]
> **Shipping containers at a port.** Before standard containers, every cargo was a different shape and loading ships was slow and chaotic. A standard steel box can hold anything and fits every crane, truck and ship. Software containers are that standard box. The **orchestrator** is the port authority: it decides which ship carries which box, replaces a damaged one, and adds ships when cargo piles up. **Fargate** is like hiring a shipping company outright — you hand over the boxes and never think about the ships.

## How it works

### Virtual machines vs containers

```mermaid
flowchart TB
    subgraph VmWay["Virtual machines: each app brings a full OS"]
        direction LR
        Vm1["App A<br/>+ Guest OS"]
        Vm2["App B<br/>+ Guest OS"]
        Vm3["App C<br/>+ Guest OS"]
    end
    subgraph CtrWay["Containers: apps share the host OS kernel"]
        direction LR
        Ct1["App A<br/>+ libraries"]
        Ct2["App B<br/>+ libraries"]
        Ct3["App C<br/>+ libraries"]
        Ct4["App D<br/>+ libraries"]
        Ct5["App E<br/>+ libraries"]
    end
    VmWay -->|"heavier: GBs, minutes to boot"| HostV["Hypervisor and physical server"]
    CtrWay -->|"lighter: MBs, seconds to start"| HostC["Container runtime and host OS"]
    class Vm1,Vm2,Vm3 bad
    class Ct1,Ct2,Ct3,Ct4,Ct5 good
    class HostV,HostC compute
    style VmWay fill:#FFF1F2,stroke:#BE123C,stroke-width:2px,stroke-dasharray:6 4
    style CtrWay fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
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

### From code to running containers on AWS

```mermaid
flowchart LR
    Code["Source code<br/>+ Dockerfile"] -->|"docker build"| Image["Container image<br/>order-service:v42"]
    Image -->|"docker push"| Ecr["Amazon ECR<br/>private image registry"]
    Ecr --> Orch{"Orchestrator"}
    Orch -->|"AWS-native"| Ecs["Amazon ECS<br/>cluster · task definition · service"]
    Orch -->|"Kubernetes"| Eks["Amazon EKS<br/>managed control plane"]
    Ecs --> Cap{"Where do<br/>containers run?"}
    Eks --> Cap
    Cap -->|"you manage servers"| Ec2Nodes["EC2 instances<br/>you patch and scale"]
    Cap -->|"serverless"| Fargate["AWS Fargate<br/>no servers to manage"]
    class Code client
    class Image,Ecr storage
    class Orch,Cap edge
    class Ecs,Eks compute
    class Ec2Nodes compute
    class Fargate good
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

### What an orchestrator does for you

- **Placement** — chooses a machine with enough CPU and memory for each container.
- **Self-healing** — restarts or replaces crashed containers.
- **Scaling** — runs more copies when load rises.
- **Rolling updates** — replaces old versions with new ones gradually, without downtime.
- **Service discovery and load balancing** — lets containers find each other and registers them with a load balancer.

## On AWS

### Amazon ECS (Elastic Container Service)

AWS's own orchestrator — simple and deeply integrated with other AWS services. Four words to learn:

| ECS term | Plain meaning |
|---|---|
| **Cluster** | A logical group where your containers run |
| **Task definition** | The recipe: which image, how much CPU/memory, ports, environment variables, IAM role |
| **Task** | One running copy of that recipe (one or more containers together) |
| **Service** | Keeps *N* tasks running, replaces failed ones, connects them to a load balancer and auto-scales them |

### Amazon EKS (Elastic Kubernetes Service)

**Kubernetes** is the open-source industry standard orchestrator. EKS runs the Kubernetes **control plane** (the "brain") for you, highly available across AZs. Your teams use standard Kubernetes tools and manifests, which helps if you already know Kubernetes or run on several clouds. Depending on whether you use **managed node groups**, **self-managed nodes** or **Fargate**, you may still be responsible for the worker machines.

### AWS Fargate

Fargate is a **serverless compute engine for containers**, usable with both ECS and EKS. You say "this task needs 0.5 vCPU and 1 GB", and AWS finds capacity, runs it and patches the underlying hosts. You never see or manage an EC2 worker instance.

### Who manages what?

| | ECS on EC2 | ECS on Fargate | EKS on EC2 | EKS on Fargate |
|---|---|---|---|---|
| Orchestrator brain | AWS | AWS | AWS (managed control plane) | AWS |
| Worker servers (patching, scaling) | **You** | AWS | **You** (helped by managed node groups) | AWS |
| Learning curve | Low | **Lowest** | High (Kubernetes) | High |
| Fine control / special hardware (GPUs) | Yes | Limited | Yes | Limited |
| Cost at large steady scale | Often cheapest (Spot, Savings Plans) | Pay per task, slightly higher per unit | Like ECS on EC2 + cluster fee | Pay per pod |

**How to choose:** it depends on application complexity, how much operational work your team can take on, your Kubernetes skills and cost. A sensible default for a small team without Kubernetes experience is **ECS on Fargate**. Pick **EKS** when you need the Kubernetes ecosystem or portability. Pick **EC2 capacity** when you need GPUs, very high steady utilisation or the lowest unit cost.

## Worked example

**ShopStack** runs eight microservices (catalog, search, cart, order, payment, inventory, notification, recommendation) on **ECS with Fargate**:

1. Each service has a **Dockerfile**. GitHub Actions builds the image and pushes it to **ECR** with a version tag such as `order-service:v42`.
2. The `order-service` **task definition** asks for **0.5 vCPU and 1 GB memory**, exposes port 8080, reads its database password from Secrets Manager and runs with its own IAM task role.
3. The ECS **service** keeps at least **3 tasks** (one per AZ) behind the ALB target group, and auto-scales to 30 tasks on CPU and request count.
4. A new version rolls out with **blue/green** deployment ([Chapter 28](28-deployment-strategies.md)); if errors spike, traffic shifts back.
5. Nobody on the team patches a server, ever — Fargate handles the hosts.

## Common mistakes

> [!WARNING]
> - **Choosing Kubernetes because it is fashionable.** EKS brings power and complexity; a small team may drown in it.
> - **Huge images.** A 2 GB image slows every deployment and scale-out. Use slim base images and multi-stage builds.
> - **Storing data inside the container.** Containers are disposable; data written inside vanishes when the task is replaced. Use S3, EFS or a database.
> - **Using the `latest` tag in production.** You can no longer tell what version is running or roll back reliably.
> - **Thinking Fargate means zero responsibility.** You still own your image, its dependencies, its security patches and its configuration.

## 🎯 Interview tip

Do not just say "containers". State the trio: **image registry (ECR) → orchestrator (ECS or EKS) → capacity (Fargate or EC2)**, and justify each: "ECS on Fargate, because the team is small, we don't need Kubernetes portability, and we'd rather not manage worker nodes." Mention the trade-off: Fargate costs a little more per unit but saves engineering time.

## Key takeaways

> [!IMPORTANT]
> - Containers package code with its dependencies so it runs the same everywhere.
> - Orchestrators handle placement, healing, scaling, rolling updates and discovery.
> - **ECS** = simple AWS-native orchestration; **EKS** = managed Kubernetes.
> - **Fargate** runs containers without managing servers, for both ECS and EKS.
> - Choose based on complexity, team skills, operational effort and cost.

## Quick check

**1. What is the difference between an ECS task definition and an ECS service?**

<details><summary>Answer</summary>

A task definition is the recipe (image, CPU, memory, ports, environment, IAM role). A service keeps a chosen number of tasks from that recipe running, replaces failed ones, registers them with a load balancer and scales them.

</details>

**2. Your team wants to run containers but nobody wants to patch or scale EC2 worker instances. What do you suggest?**

<details><summary>Answer</summary>

Use AWS Fargate as the capacity provider (with ECS, or EKS if Kubernetes is required). Fargate runs the containers without exposing any worker servers to manage.

</details>

**3. Why is it a bad idea to save uploaded files inside a container's file system?**

<details><summary>Answer</summary>

Containers are temporary. When a task is replaced, scaled in or redeployed, its local file system disappears, and other copies of the service never see the file. Uploads belong in shared storage such as S3.

</details>

---
[← Previous: Load Balancers](06-load-balancers.md) · [Contents](README.md) · [Next: Serverless with AWS Lambda →](08-serverless-lambda.md)
