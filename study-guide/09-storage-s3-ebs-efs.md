# Chapter 9 · Storage: S3, EBS and EFS

**Part 2 — The AWS Toolbox** · ⏱️ ~9 min read

> [!NOTE]
> **In one line:** AWS gives you three kinds of storage — **S3** for files as objects (photos, videos, backups), **EBS** as a virtual hard disk for one server, and **EFS** as a shared folder many servers can use at once.

## The big idea

Applications produce two very different kinds of data:

- **Structured records** — users, orders, prices — which belong in a **database** ([Chapter 10](10-databases-rds-dynamodb.md)).
- **Files** — profile pictures, product photos, invoices as PDFs, videos, log files, backups.

Files need a different home. AWS offers three storage styles, and each solves a different problem:

| Style | AWS service | Think of it as | Shared by many servers? |
|---|---|---|---|
| **Object storage** | **Amazon S3** (Simple Storage Service) | An infinite online warehouse of files, each with a unique label | Yes — accessed over the internet/API |
| **Block storage** | **Amazon EBS** (Elastic Block Store) | A virtual hard disk plugged into one server | Normally no — one instance at a time |
| **File storage** | **Amazon EFS** (Elastic File System) | A shared network drive | Yes — many instances mount it together |

## Real-life analogy

> [!TIP]
> - **S3 is a cloak room with tokens.** You hand over a bag (a file), get a token (the object key), and can collect it any time by showing the token. The room never runs out of space.
> - **EBS is your laptop's own hard drive.** Fast and private, but plugged into one machine.
> - **EFS is the office shared drive.** Everyone in the team opens the same folder at the same time.

## How it works

```mermaid
flowchart TB
    subgraph Obj["Object storage · S3"]
        direction LR
        App1["Web app"] -->|"PUT / GET by key<br/>over HTTPS"| Bucket["Bucket picshare-prod-media<br/>users/42/photo-1.jpg<br/>users/42/photo-2.jpg"]
        Phone["Mobile app"] -->|"pre-signed URL"| Bucket
    end
    subgraph Blk["Block storage · EBS"]
        direction LR
        Ec2a["EC2 instance"] --- Vol["EBS volume 100 GiB<br/>OS and database files"]
        Vol -.->|"snapshot"| Snap["Snapshot backup in S3"]
    end
    subgraph Fil["File storage · EFS"]
        direction LR
        Srv1["Server 1"] --> Efs["EFS file system<br/>/shared/reports"]
        Srv2["Server 2"] --> Efs
        Srv3["Server 3"] --> Efs
    end
    class App1,Phone,Ec2a,Srv1,Srv2,Srv3 compute
    class Bucket,Vol,Snap,Efs storage
    style Obj fill:#F0FDFA,stroke:#0F766E,stroke-width:2px
    style Blk fill:#EFF6FF,stroke:#2563EB,stroke-width:2px
    style Fil fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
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

### Amazon S3 — object storage

S3 stores **objects** (a file plus metadata) inside **buckets**. Each object is found by its **key**, such as `users/42/photo-1.jpg`. A single object can be up to 5 TB, and a bucket can hold practically unlimited data.

S3 Standard is designed for **99.999999999 % durability** ("eleven nines") and **99.99 % availability**. Those two words mean different things:

- **Durability** = "will my file still exist?" Eleven nines means that if you stored 10 million objects, you could statistically expect to lose one every 10,000 years. S3 achieves this by storing copies across multiple AZs.
- **Availability** = "can I reach my file right now?" 99.99 % means it might occasionally be briefly unreachable, even though it is perfectly safe.

> [!TIP]
> **A bank vault vs bank opening hours.** Your gold in the vault is almost impossible to lose (durability), but the bank might be closed for an hour on a holiday (availability).

Other S3 features worth knowing: **versioning** (keep every old version — protection against accidental overwrite or deletion), **lifecycle policies** (move or delete objects automatically as they age), **encryption** (on by default with S3-managed keys; KMS keys for more control), **replication** to another region, **Block Public Access** and bucket policies for access control, and **pre-signed URLs** that give someone temporary permission to upload or download one specific object.

### The golden rule: files in S3, references in the database

```mermaid
flowchart LR
    subgraph Avoid["Avoid"]
        direction TB
        A1["App"] -->|"store 2 MB image as BLOB"| A2["Relational database<br/>huge, slow, expensive backups"]
    end
    subgraph Prefer["Prefer"]
        direction TB
        P1["App"] -->|"upload image"| P2["S3 object<br/>media/9f3c.jpg"]
        P1 -->|"save only the key"| P3["Database row<br/>media_key = media/9f3c.jpg"]
        P2 --> P4["CloudFront delivers it"]
    end
    class A1,P1 compute
    class A2 bad
    class P2 storage
    class P3 good
    class P4 edge
    style Avoid fill:#FFF1F2,stroke:#BE123C,stroke-width:2px,stroke-dasharray:6 4
    style Prefer fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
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

### Saving money with storage classes and lifecycle rules

Not every file is opened every day. S3 has cheaper **storage classes** for colder data, and **lifecycle policies** move objects between them automatically:

```mermaid
flowchart LR
    New["S3 Standard<br/>hot · day 0"] -->|"after 30 days"| Ia["Standard-IA<br/>infrequent access"]
    Ia -->|"after 90 days"| Gir["Glacier Instant Retrieval<br/>archive, millisecond reads"]
    Gir -->|"after 1 year"| Deep["Glacier Deep Archive<br/>cheapest, hours to restore"]
    Deep -->|"after 7 years"| Del["Delete"]
    class New good
    class Ia,Gir storage
    class Deep data
    class Del bad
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

If access patterns are unpredictable, **S3 Intelligent-Tiering** moves objects between tiers for you.

## On AWS

**Amazon EBS — block storage.** An EBS volume is a virtual disk attached to an EC2 instance in the **same Availability Zone**. It holds the operating system, application files and database files. Volume types include `gp3` (general-purpose SSD, the usual default), `io2` (high-performance SSD for demanding databases) and `st1`/`sc1` (cheaper hard-disk types for large sequential data). **Snapshots** back volumes up to S3 and can be copied to other regions.

What happens to the data?

| Event | EBS data |
|---|---|
| Instance **stopped** | Kept — the volume stays and you keep paying for it |
| Instance **terminated** | Depends on the **`DeleteOnTermination`** flag: root volumes default to *delete*; extra volumes default to *keep* |

(Some instance types also have an **instance store** — very fast local disk that is wiped when the instance stops. Use it only for temporary data.)

**Amazon EFS — shared file storage.** EFS is a managed network file system (NFS) that many EC2 instances, containers and Lambda functions can mount at the same time, across AZs. It grows and shrinks automatically, and you pay for what you store. Use it when several servers must read and write the **same files** — shared uploads for a legacy app, content management systems, machine-learning datasets.

**Side-by-side**

| | S3 | EBS | EFS |
|---|---|---|---|
| Type | Object | Block | File (NFS) |
| Access | HTTPS API, SDK, URLs | Mounted disk on one instance | Mounted folder on many instances |
| Scope | Regional (data spread across AZs) | Single AZ | Regional (multi-AZ) |
| Size | Virtually unlimited | You choose (up to 64 TiB per volume) | Grows automatically |
| Best for | Media, backups, logs, static websites, data lakes | Boot disks, databases on EC2 | Shared content across servers |

## Worked example

**PicShare** stores photos like this:

1. The app asks the API for a **pre-signed URL**; the phone uploads directly to `picshare-prod-media-originals` — the photo never passes through the API servers.
2. The `image-resizer` Lambda writes three sizes into `picshare-prod-media-derived`.
3. DynamoDB's `posts` table stores only the **keys** in its `media` map (`thumb`, `medium`, `large`), never the image bytes.
4. **CloudFront** serves the derived bucket at `img.picshare.example`, with the bucket itself kept private.
5. A lifecycle rule moves originals older than 90 days to **Glacier Instant Retrieval**, cutting their storage cost substantially while keeping them instantly readable. Versioning protects against accidental deletes, and **cross-region replication** copies media to Singapore for disaster recovery.

## Common mistakes

> [!WARNING]
> - **Storing images or videos inside the database.** Keep files in S3; store the key.
> - **Making a bucket public** to "quickly share" files. Use CloudFront with origin access control or pre-signed URLs.
> - **Confusing durability with availability.** Eleven nines of durability does not mean the object can never be briefly unreachable.
> - **Expecting EBS to move with an instance to another AZ.** Volumes live in one AZ; use snapshots to move them.
> - **Forgetting `DeleteOnTermination`.** Important data on a root volume disappears when the instance is terminated.
> - **Paying "hot" prices for cold data.** Add lifecycle policies on day one.

## 🎯 Interview tip

Whenever users upload something in your design, say these three things: "Clients upload **directly to S3 with a pre-signed URL**, the database stores **only the object key**, and **CloudFront** serves the files." It shows you know how to keep large files away from your app servers and database.

## Key takeaways

> [!IMPORTANT]
> - **S3 = object storage**, **EBS = block storage**, **EFS = shared file storage** — different problems, different tools.
> - S3 Standard: eleven nines **durability** (won't lose it), 99.99 % **availability** (can reach it).
> - Store files in S3 and references in the database.
> - Lifecycle policies and storage classes cut costs for ageing data.
> - EBS lives in one AZ and survives *stop*; *terminate* depends on `DeleteOnTermination`.

## Quick check

**1. Three web servers must read and write the same folder of uploaded documents. Which storage fits?**

<details><summary>Answer</summary>

Amazon EFS, because many instances can mount the same file system at the same time. (For new designs, S3 is usually even better for uploads, but EFS fits when the app expects a shared folder.)

</details>

**2. Explain durability vs availability in one sentence each.**

<details><summary>Answer</summary>

Durability is the likelihood that your data is not lost over time. Availability is the likelihood that you can access your data at a given moment.

</details>

**3. Why use a pre-signed URL for uploads?**

<details><summary>Answer</summary>

It lets the client upload one specific object directly to S3 for a limited time without exposing AWS credentials and without routing large files through your API servers.

</details>

---
[← Previous: Serverless with AWS Lambda](08-serverless-lambda.md) · [Contents](README.md) · [Next: Databases — RDS and DynamoDB →](10-databases-rds-dynamodb.md)
