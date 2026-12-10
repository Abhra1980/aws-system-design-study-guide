# Chapter 4 · Compute with Amazon EC2

**Part 2 — The AWS Toolbox** · ⏱️ ~8 min read

> [!NOTE]
> **In one line:** Amazon EC2 lets you rent virtual servers in the cloud by the second, choosing exactly how much CPU, memory, storage and network you need.

## The big idea

**Compute** simply means "the place where your code actually runs". In the cloud, the oldest and most flexible compute option is **Amazon EC2**, short for **Elastic Compute Cloud**. "Elastic" means you can grow or shrink it whenever you like.

An EC2 **instance** is a virtual server: a slice of a powerful physical machine in an AWS data centre that behaves like your own computer. When you launch one, you choose:

- the **operating system** (Amazon Linux, Ubuntu, Windows and others), packaged as an **AMI** (Amazon Machine Image — a ready-made template of a disk);
- the **instance type** — how many virtual CPUs (vCPUs) and how much memory;
- the **storage** — usually an EBS volume, a virtual hard disk ([Chapter 9](09-storage-s3-ebs-efs.md));
- the **network** — which private network (VPC) and subnet it lives in, and which **security group** (firewall) protects it ([Chapter 14](14-networking-vpc.md));
- an **IAM role** — the permissions the server's code gets to call other AWS services ([Chapter 16](16-security.md)).

You get full control: install anything, tune anything. The flip side is that **you** are responsible for patching the operating system, monitoring the disk and replacing the server if it fails.

## Real-life analogy

> [!TIP]
> **Renting a flat instead of building a house.** You pick the size (1 BHK or 3 BHK), move in the same day, pay rent only for the months you stay, and the landlord handles the building itself. But the furniture, cleaning and locking the door are your job. EC2 is the same: AWS runs the data centre and hardware; you run everything inside the server.

## How it works

An instance is assembled from a few parts you choose at launch:

```mermaid
flowchart LR
    Ami["AMI<br/>OS template<br/>Amazon Linux, Ubuntu"] --> Inst["EC2 instance<br/>m7g.large<br/>2 vCPU · 8 GiB"]
    Type["Instance type<br/>CPU and memory size"] --> Inst
    Ebs["EBS volume<br/>virtual hard disk"] --- Inst
    Sg["Security group<br/>allow port 443 only"] --> Inst
    Role["IAM role<br/>permissions for the code"] --> Inst
    Inst --> Subnet["Subnet in ap-south-1a<br/>inside your VPC"]
    UserData["User data script<br/>runs at first boot"] --> Inst
    class Ami,Type,UserData client
    class Inst compute
    class Ebs storage
    class Sg,Role security
    class Subnet network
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

Every instance moves through a simple life cycle. Knowing it helps you understand billing and data safety:

```mermaid
stateDiagram-v2
    [*] --> Pending: launch
    Pending --> Running: boot complete
    Running --> Stopping: stop
    Stopping --> Stopped
    Stopped --> Pending: start again
    Running --> ShuttingDown: terminate
    Stopped --> ShuttingDown: terminate
    ShuttingDown --> Terminated
    Terminated --> [*]
    classDef run fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef pause fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef gone fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    class Running run
    class Stopped,Stopping pause
    class Terminated,ShuttingDown gone
```

- **Running:** you pay for compute time (Linux instances are billed per second, with a one-minute minimum).
- **Stopped:** compute billing stops, but you still pay for the attached EBS disk. The data on it stays.
- **Terminated:** the instance is gone for good. Its root disk is usually deleted too (more in Chapter 9).

### Reading an instance type name

`m7g.large` looks cryptic but follows a pattern:

| Part | Meaning |
|---|---|
| `m` | **Family** — the balance of CPU and memory (`m` = general purpose) |
| `7` | **Generation** — higher is newer, usually faster and cheaper per unit |
| `g` | **Extra attribute** — `g` = AWS Graviton (Arm) processor; `i` = Intel; `a` = AMD |
| `large` | **Size** — `nano`, `micro`, `small`, `medium`, `large`, `xlarge`, `2xlarge`... each step roughly doubles CPU and memory |

## On AWS

**Common families**

| Family | Optimised for | Good for |
|---|---|---|
| `t` (t3, t4g) | Burstable — cheap, with CPU "credits" for short bursts | Dev servers, small websites, low steady load |
| `m` (m7g, m7i) | General purpose — balanced | Most web apps and APIs |
| `c` (c7g, c7i) | Compute — more CPU per GiB | Video encoding, high-traffic APIs, batch maths |
| `r` (r7g) | Memory — more GiB per CPU | In-memory caches, large databases |
| `g`, `p` | GPUs | Machine learning, graphics |
| `i` | Very fast local storage | Search engines, high-IO databases |

**Ways to pay**

| Pricing model | How it works | When to use |
|---|---|---|
| **On-Demand** | Pay per second, no commitment | New projects, unpredictable load |
| **Savings Plans / Reserved Instances** | Commit to 1 or 3 years of usage for a big discount | Steady, predictable baseline load |
| **Spot Instances** | Use spare AWS capacity at up to ~90 % off; AWS can reclaim it with a **2-minute warning** | Fault-tolerant work: batch jobs, image processing, CI builds |

Handy extras: **user data** scripts install your app at first boot; **Systems Manager Session Manager** lets you log in without opening SSH ports; **instance metadata** lets code discover its own region and temporary credentials.

## Worked example

Before ShopStack moved to containers, its first prototype ran on EC2:

1. Launch **one `m7g.large`** (2 vCPU, 8 GiB) with the Amazon Linux AMI in `ap-south-1a`, a 30 GiB `gp3` EBS volume, and a security group allowing HTTPS only from the load balancer.
2. A **user data** script installs the runtime and starts the app.
3. An **IAM role** lets the app read product images from S3 — no passwords or access keys stored on the server.
4. The team quickly learns the limits: when that single instance was patched and rebooted, the shop was offline for four minutes. That pain is exactly why the next chapter introduces **Auto Scaling groups** across several AZs.

A nightly report job, meanwhile, moved to **Spot Instances**: if AWS reclaims one, the job simply restarts from its last checkpoint, and the team saves around two-thirds of the cost.

## Common mistakes

> [!WARNING]
> - **Over-sizing "just in case".** A `2xlarge` running at 5 % CPU wastes money every hour. Start small, measure, then resize.
> - **Treating an instance like a pet.** Hand-configured servers that nobody can rebuild are a disaster waiting to happen. Use AMIs, user data or containers so any server can be recreated.
> - **Storing access keys on the server.** Attach an IAM role instead.
> - **Running production on one instance in one AZ.** That is a single point of failure.
> - **Using Spot for work that cannot be interrupted** (like a primary database).

## 🎯 Interview tip

When EC2 appears in your design, say *why* you chose it over containers or Lambda: "I'd use EC2 here because we need full OS control and a long-running process with steady load, and we can cover the baseline with a Savings Plan." Choosing compute is always a trade-off between **control** and **operational effort**.

## Key takeaways

> [!IMPORTANT]
> - EC2 = rentable virtual servers; you choose OS (AMI), size (instance type), disk, network and permissions.
> - Instance names encode family, generation, processor and size (`m7g.large`).
> - Stopped instances keep their EBS data; terminated instances are gone.
> - Pay On-Demand for flexibility, commit with Savings Plans for steady load, use Spot for interruptible work.
> - You own patching and recovery — which is why we pair EC2 with Auto Scaling.

## Quick check

**1. What does the `g` in `c7g.xlarge` mean?**

<details><summary>Answer</summary>

It means the instance uses an AWS Graviton (Arm-based) processor. `c` is the compute-optimised family, `7` the generation and `xlarge` the size.

</details>

**2. You stop an EC2 instance over the weekend. What do you still pay for?**

<details><summary>Answer</summary>

You stop paying for compute time, but you still pay for the attached EBS volumes (and any Elastic IP addresses not attached to a running instance).

</details>

**3. Which pricing model suits a nightly image-processing batch that can restart if interrupted?**

<details><summary>Answer</summary>

Spot Instances. They are much cheaper, and the batch job can tolerate the two-minute interruption notice by checkpointing and restarting.

</details>

---
[← Previous: Scaling Up vs Scaling Out](03-scaling-up-vs-out.md) · [Contents](README.md) · [Next: Auto Scaling Groups →](05-auto-scaling.md)
