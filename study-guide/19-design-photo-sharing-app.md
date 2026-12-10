# Chapter 19 · Design 2 — PicShare, a Photo-Sharing App

**Part 3 — Designing Real Systems** · ⏱️ ~16 min read

> [!NOTE]
> **In one line:** PicShare lets people upload photos and scroll a personalised feed; the design hinges on sending heavy images straight to S3, resizing them in the background, delivering them through a CDN, and building feeds with a smart mix of "push" and "pull".

> [!TIP]
> **Real-life analogy:** Think of a **newspaper delivery service**. For most writers, a copy of every new article is dropped into each subscriber's letterbox the moment it is printed (**push**). But a superstar columnist with ten million readers would jam every delivery van in the city — so their column is kept at the newsstand, and each reader picks it up when they come to read (**pull**). Your morning paper is a mix of both.

## 1. Requirements

### Functional

1. Upload a photo with a caption; it appears in followers' feeds.
2. Follow and unfollow other users.
3. Like and comment on posts.
4. Scroll a **home feed** of recent posts from people you follow, newest first, with infinite scrolling.
5. View a user's profile and their posts.

### Non-functional

| Quality | Target (from the canonical reference) |
|---|---|
| Feed API latency | p95 ≤ **300 ms** |
| Upload → visible in followers' feeds | p95 ≤ **10 s** |
| API availability | **99.9 %** |
| Durability of photos | Never lose an uploaded original (S3: designed for 99.999999999 %) |
| Disaster recovery | Pilot light, RTO ≤ 2 h, RPO ≤ 15 min |

## 2. Back-of-envelope estimates

| What | Calculation | Result |
|---|---|---|
| Uploads per second (average) | 2,000,000 ÷ 86,400 | **≈ 23 /s** (peak ≈ 300 /s) |
| New original storage per day | 2 M × 2 MB | **≈ 4 TB/day** (≈ 1.5 PB/year) |
| Resized copies per day | 2 M × (15 KB + 100 KB + 300 KB) | **≈ 0.8 TB/day** |
| Feed loads per second | 200,000,000 ÷ 86,400 | **≈ 2,300 /s** (peak ≈ 10,000 /s) |
| Feed fan-out writes (push) | 2 M posts × 200 followers avg ÷ 86,400 | **≈ 4,600 writes/s** |
| One celebrity post (push) | 1 post × 10,000,000 followers | **10 M writes** for a single photo |
| Image bytes served | 200 M feed loads × 10 images × ~100 KB | **≈ 200 TB/day** → must come from a CDN |

**What the numbers tell us:**
- Photos are **big** and must never pass through our API servers — they go straight to S3.
- Image *delivery* is the biggest bandwidth cost → **CloudFront** with a high cache-hit ratio.
- Feed **reads** dominate (10,000/s at peak), so feeds must be precomputed or cached.
- A single celebrity post would create 10 million writes — pure push will not work for them.

## 3. High-level architecture

```mermaid
flowchart LR
    App["📱 PicShare app"]
    subgraph Edge["Edge"]
        R53["Route 53"]
        Img["CloudFront<br/>img.picshare.example"]
        Waf["AWS WAF"]
    end
    subgraph Vpc["VPC — private app subnets"]
        Alb["ALB"]
        UserSvc["user-service"]
        PostSvc["post-service"]
        FeedSvc["feed-service"]
        GraphSvc["social-graph-service"]
        Fanout["fan-out workers<br/>(ECS)"]
        Redis[("ElastiCache Redis<br/>feed pages, 60 s")]
    end
    subgraph Media["Media pipeline"]
        Orig["S3 media-originals"]
        Resizer["Lambda<br/>image-resizer"]
        Derived["S3 media-derived<br/>thumb / medium / large"]
    end
    subgraph Stores["Databases"]
        Rds[("RDS PostgreSQL<br/>users, follows<br/>Multi-AZ + 2 replicas")]
        Ddb[("DynamoDB<br/>uploads, posts, feed_items,<br/>likes, comments")]
    end
    Sns["SNS<br/>picshare-post-events"]
    FanQ["SQS<br/>picshare-feed-fanout"]
    NotifQ["SQS<br/>picshare-notifications"]
    App --> R53 --> Waf --> Alb
    App -->|"pre-signed PUT"| Orig
    App -->|"GET images"| Img --> Derived
    Alb --> UserSvc
    Alb --> PostSvc
    Alb --> FeedSvc
    Alb --> GraphSvc
    UserSvc --> Rds
    GraphSvc --> Rds
    PostSvc --> Ddb
    FeedSvc --> Redis
    FeedSvc --> Ddb
    Orig -->|"ObjectCreated"| Resizer --> Derived
    Resizer --> Ddb
    PostSvc --> Sns
    Resizer --> Sns
    Sns --> FanQ --> Fanout --> Ddb
    Sns --> NotifQ
    class App client
    class R53,Img,Waf edge
    class Alb network
    class UserSvc,PostSvc,FeedSvc,GraphSvc,Fanout,Resizer compute
    class Redis cache
    class Orig,Derived storage
    class Rds,Ddb data
    class Sns,FanQ,NotifQ messaging
    style Edge fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style Vpc fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Media fill:#F0FDFA,stroke:#0F766E,stroke-width:2px,stroke-dasharray:6 4
    style Stores fill:#F0FDF4,stroke:#15803D,stroke-width:2px,stroke-dasharray:6 4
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

| Component | Job |
|---|---|
| **ALB + ECS Fargate** services | Long-running APIs (`user-service`, `post-service`, `feed-service`, `social-graph-service`) that scale on CPU and request count |
| **S3 (two buckets)** | `picshare-prod-media-originals` keeps exactly what users uploaded; `picshare-prod-media-derived` keeps resized copies |
| **Lambda `image-resizer`** | Triggered by each new upload; perfect for short, bursty, event-driven work |
| **CloudFront** | Serves images from edge locations close to users |
| **RDS PostgreSQL** | Users and the follow graph — relational data with unique usernames and constraints |
| **DynamoDB** | Posts, feeds, likes and comments — huge volume, simple key-based access (ADR-010) |
| **ElastiCache for Redis** | Caches assembled feed pages for 60 s |
| **SNS → SQS** | Decouples "a post is ready" from "update feeds" and "notify followers" |

## 4. Deep dive A — the upload pipeline

The golden rule (ADR-008): **images never go through our servers and never into a database.** The database stores only the S3 **key** (the file's address).

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant A as PicShare app
    end
    box rgb(255,237,213) Services
        participant P as post-service
        participant Z as image-resizer Lambda
    end
    box rgb(204,251,241) Storage
        participant O as S3 originals
        participant V as S3 derived
    end
    box rgb(220,252,231) Data
        participant D as DynamoDB
    end
    box rgb(252,231,243) Messaging
        participant N as SNS post events
    end
    A->>P: POST /v1/uploads (image/jpeg, 2 MB)
    P->>D: Put uploads item, status PENDING, TTL
    P-->>A: upload_id and pre-signed PUT URL (valid 5 min)
    A->>O: PUT photo directly to S3
    A->>P: POST /v1/posts with upload_id and caption
    P->>D: Put posts item, status PROCESSING
    P-->>A: 202 Accepted, post_id, PROCESSING
    rect rgb(240,253,250)
        O-)Z: ObjectCreated event
        Z->>O: Read original
        Z->>V: Write thumb 150px, medium 640px, large 1080px
        Z->>D: Update post media keys, status READY
        Z-)N: Publish post.ready
    end
    Note over A,N: Followers see the post after fan-out, target p95 under 10 s
```

- A **pre-signed URL** is a temporary, signed web address that lets the app upload **one specific file** to **one specific S3 key** for a few minutes — without ever holding AWS credentials.
- The upload request is validated *before* the URL is issued: allowed types (JPEG, PNG, HEIC), max size, and per-user rate limits.
- **Whichever finishes second flips the post to READY**: if the resizer completes before `POST /v1/posts` arrives, the post is created as READY straight away.
- Abandoned uploads expire automatically (DynamoDB TTL on `uploads` + an S3 lifecycle rule on unclaimed originals).

**Why three sizes?** A feed thumbnail (150 px, ~15 KB) is twenty times smaller than the large version (1080 px, ~300 KB). Sending the right size for each screen saves bandwidth, speeds up scrolling and cuts CloudFront costs.

## 5. Deep dive B — building the feed

### Push versus pull

```mermaid
flowchart TB
    subgraph Push["Fan-out on WRITE (push)"]
        Author1["Asha posts<br/>(800 followers)"]
        Work1["Fan-out worker"]
        F1["Feed of follower 1"]
        F2["Feed of follower 2"]
        F3["… feed of follower 800"]
        Author1 --> Work1
        Work1 --> F1
        Work1 --> F2
        Work1 --> F3
        ReadFast["Reading = one quick query ✅"]
    end
    subgraph Pull["Fan-out on READ (pull)"]
        Reader["Ravi opens his feed"]
        Q1["Posts of account A"]
        Q2["Posts of account B"]
        Q3["… posts of account Z"]
        Merge["Merge and sort<br/>at request time"]
        Reader --> Q1 --> Merge
        Reader --> Q2 --> Merge
        Reader --> Q3 --> Merge
        WriteCheap["Posting = one write ✅<br/>Reading = many queries ❌"]
    end
    class Author1,Reader client
    class Work1,Merge compute
    class F1,F2,F3,Q1,Q2,Q3 data
    class ReadFast,WriteCheap good
    style Push fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
    style Pull fill:#FFF7ED,stroke:#EA580C,stroke-width:2px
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

| | Push (fan-out on write) | Pull (fan-out on read) |
|---|---|---|
| Work happens when… | Someone **posts** | Someone **reads** |
| Feed read speed | Very fast — one query | Slower — many queries and a merge |
| Cost of one post | One write per follower | One write |
| Breaks down for… | Celebrities (10 M writes per post) | Users who follow thousands of accounts |

### PicShare's answer: hybrid fan-out (ADR-009)

- Authors with **≤ 100,000 followers** → **push**. When `post.ready` arrives, fan-out workers page through the author's followers (from `follows`) and write a small `feed_items` row (`user_id`, `created_at#post_id`, `author_id`) for each — only a reference, never the photo or caption.
- Authors with **> 100,000 followers** (`is_celebrity = true`) → **pull**. Nothing is fanned out; their recent posts are fetched at read time.

```mermaid
flowchart TB
    Open["Ravi opens the app<br/>GET /v1/feed"]
    Cache{"Feed page in Redis?<br/>(60 s TTL)"}
    Hit["Return cached page ✅"]
    Pushed["Query feed_items<br/>PK = Ravi, newest 50<br/>(pushed posts)"]
    Celebs["Which celebrities does Ravi follow?<br/>(social-graph, cached)"]
    Pulled["Query posts GSI author_id-created_at<br/>latest posts of each celebrity"]
    MergeSort["Merge both lists<br/>sort by time, take 20"]
    Hydrate["BatchGetItem posts<br/>captions, media keys, counts"]
    Store["Save page in Redis<br/>return with next cursor"]
    Open --> Cache
    Cache -->|"yes"| Hit
    Cache -->|"no"| Pushed
    Cache -->|"no"| Celebs --> Pulled
    Pushed --> MergeSort
    Pulled --> MergeSort
    MergeSort --> Hydrate --> Store
    class Open client
    class Cache,Hit,Store cache
    class Pushed,Pulled,Hydrate data
    class Celebs,MergeSort compute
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

Details that make it robust:
- `feed_items` rows carry a **30-day TTL**, so feeds do not grow forever; older history comes from a slower path.
- Fan-out messages are **idempotent**: writing the same `feed_items` key twice just overwrites it, so SQS re-deliveries are harmless.
- Pagination uses an opaque **cursor** (the last `created_at#post_id` seen), never page numbers — new posts arriving mid-scroll do not cause duplicates.
- **Likes** are idempotent too: `PUT /v1/posts/{post_id}/like` does a conditional put on `likes` (`post_id`, `user_id`); only a *new* like increments `like_count`.

## 6. Data model

```mermaid
erDiagram
    USERS ||--o{ FOLLOWS : "follows"
    USERS ||--o{ POSTS : "authors"
    POSTS ||--o{ FEED_ITEMS : "referenced by"
    POSTS ||--o{ LIKES : "receives"
    POSTS ||--o{ COMMENTS : "receives"
    USERS {
        uuid user_id PK
        string username UK
        string display_name
        int follower_count
        boolean is_celebrity
    }
    FOLLOWS {
        uuid follower_id PK
        uuid followee_id PK
        timestamp created_at
    }
    POSTS {
        string post_id PK "ULID"
        uuid author_id "GSI partition key"
        string caption
        map media "thumb, medium, large keys"
        string status
        int like_count
    }
    FEED_ITEMS {
        uuid user_id PK
        string created_at_post_id PK "sort key"
        uuid author_id
        number ttl
    }
    LIKES {
        string post_id PK
        uuid user_id PK
    }
    COMMENTS {
        string post_id PK
        string created_at_comment_id PK "sort key"
        uuid author_id
        string text
    }
```

`USERS` and `FOLLOWS` live in **RDS PostgreSQL** (unique usernames, "who follows whom" queries both ways, counts). Everything high-volume lives in **DynamoDB**, keyed so that every screen is one or two queries.

## 7. Scaling and failure scenarios

| What happens if… | Effect | How the design copes |
|---|---|---|
| A celebrity with 10 M followers posts | Nothing unusual | Pull path — no fan-out storm |
| Upload spike (festival night, 10× normal) | Slightly slower "ready" time | S3 and Lambda scale automatically; SQS buffers fan-out work; workers auto-scale on queue depth |
| `image-resizer` fails on a corrupt file | That one post shows `FAILED` | Lambda retries, then sends the event to a DLQ for inspection; user is told to re-upload |
| Fan-out workers fall behind | Posts appear in feeds later | Alarm on SQS age of oldest message; scale out workers; feed read still works |
| Redis is down | Feeds slower, still correct | feed-service queries DynamoDB directly; Redis is an optimisation, not the source of truth |
| RDS primary fails | 1–2 min of follow/profile errors | Multi-AZ automatic failover; reads served from replicas meanwhile |
| Whole region down | Outage until recovery | **Pilot light** in Singapore: data is replicated (S3 CRR, RDS cross-region replica, DynamoDB global table for `posts`), compute is started with Terraform → RTO ≤ 2 h, RPO ≤ 15 min |

## 8. Trade-offs we accepted

- **Hybrid fan-out** is more code than pure push or pull, but it is the only option that handles both everyday users and celebrities.
- **Eventual consistency:** a new post may take a few seconds to reach followers' feeds. Users barely notice; the system stays fast.
- **Two databases** (RDS + DynamoDB) mean two things to operate, but each does the job it is best at.
- **Storing three sizes** costs ~20 % extra storage and saves far more in bandwidth.
- **Pilot light DR** keeps standby cost low; the price is a longer recovery (2 h) — acceptable for a social app, not for payments.

## 🎯 Interview tip

The feed is the heart of this question. Walk through **push**, then **pull**, state the weakness of each with a number ("10 million writes for one celebrity post"), and only *then* propose **hybrid** with a concrete threshold (100,000 followers). Also say early: *"Clients upload directly to S3 with pre-signed URLs — images never touch my servers."* That one sentence prevents a whole class of follow-up questions.

## Key takeaways

> [!IMPORTANT]
> - Images go **client → S3 via pre-signed URL**; the database stores only S3 keys.
> - An **S3 event → Lambda** creates thumb (150 px), medium (640 px) and large (1080 px) copies; **CloudFront** delivers them.
> - **Push** is fast to read but explodes for celebrities; **pull** is cheap to write but slow to read; **hybrid** with a 100,000-follower threshold gets the best of both.
> - **RDS** for the follow graph, **DynamoDB** for posts/feeds/likes/comments, **Redis** for hot feed pages.
> - SNS → SQS decouples posting from fan-out and notifications.

## Quick check

1. Why should the app upload photos directly to S3 instead of sending them to `post-service`?
2. A user with 50,000 followers posts. Push or pull? And for a user with 2 million followers?
3. If Redis goes down, is the feed broken? Why or why not?

<details><summary>Answer</summary>

1. Uploads are large; passing them through API servers wastes CPU, memory and bandwidth and makes the service a bottleneck. Pre-signed URLs let S3 (which scales almost infinitely) do the heavy lifting without exposing credentials.
2. 50,000 ≤ 100,000 → **push**. 2 million > 100,000 → **pull** (celebrity path).
3. No. Redis is only a cache; `feed-service` falls back to DynamoDB. Feeds become slower, not wrong.

</details>

---
[← Previous: Design 1 — LinkLite, a URL Shortener](18-design-url-shortener.md) · [Contents](README.md) · [Next: Design 3 — ChatPulse, a Real-Time Chat App →](20-design-chat-app.md)
