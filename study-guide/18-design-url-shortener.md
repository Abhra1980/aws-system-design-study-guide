# Chapter 18 · Design 1 — LinkLite, a URL Shortener

**Part 3 — Designing Real Systems** · ⏱️ ~15 min read

> [!NOTE]
> **In one line:** LinkLite turns a long web address into a 7-character code and sends anyone who clicks it to the right place in a few milliseconds — a small product that teaches read-heavy design, caching, ID generation and serverless on AWS.

A URL shortener sounds tiny, which is exactly why it is the classic first design exercise. The feature list fits on a sticky note, but the scale (billions of clicks) forces you to think about caching, unique IDs, abuse and multi-region availability.

> [!TIP]
> **Real-life analogy:** LinkLite is a **coat-check counter**. You hand over a bulky coat (the long URL) and get a small numbered token (the short code). Anyone holding the token can get the coat back instantly. The counter must never give two people the same token, must find coats very fast even when there is a queue out the door, and must refuse to store anything dangerous.

## 1. Requirements

### Functional — what it must do

1. A user submits a long URL and receives a short link, e.g. `https://lnk.example/aZ3kQ9x`.
2. Anyone opening the short link is **redirected** to the original URL.
3. Optional **custom alias** (`lnk.example/diwali-sale`) and optional **expiry date**.
4. The owner can list, disable and view **daily click statistics** for their links.

### Non-functional — how well it must do it

| Quality | Target (from the canonical reference) |
|---|---|
| Redirect success rate | **99.95 %** over 30 days |
| Redirect latency (server-side) | p99 ≤ **100 ms** |
| Create-link latency | p99 ≤ **300 ms** |
| Codes | Unique, short (7 chars), **not guessable** in sequence |
| Disaster recovery | Active-active across two regions, RTO ≤ 5 min, RPO ≤ 1 min |
| Safety | Block malicious/spam links, rate-limit creators |

## 2. Back-of-envelope estimates

Rough maths tells us which parts of the design deserve attention.

| What | Calculation | Result |
|---|---|---|
| Redirects per second (average) | 100,000,000 ÷ 86,400 s | **≈ 1,160 /s** |
| Redirects per second (peak, ×10) | 1,160 × 10 | **≈ 12,000 /s** |
| New links per second | 1,000,000 ÷ 86,400 | **≈ 12 /s** |
| Read : write ratio | 100 M ÷ 1 M | **100 : 1** → read-heavy |
| Storage today | 100 M links × 0.5 KB | **≈ 50 GB** |
| Storage growth | 1 M/day × 365 × 0.5 KB | **≈ 180 GB per year** |
| Cache size (80/20 rule) | 20 % of 100 M × 0.5 KB | **≈ 10 GB** of hot links |
| Code space with 7 Base62 chars | 62⁷ | **≈ 3.5 trillion** codes |
| How long 7 chars last | 3.5 trillion ÷ 365 M per year | **≈ 9,600 years** |
| Lambda concurrency at peak | 12,000 req/s × 0.03 s average duration | **≈ 360** concurrent executions |

**What the numbers tell us:** writes are trivial; reads are everything. The design must make the redirect path *fast and cheap*, which means a cache in front of the database, and a database that does single-key lookups at any scale. The whole data set (50 GB) is small — we are not fighting storage, we are fighting **request rate**.

## 3. High-level architecture

```mermaid
flowchart LR
    Visitor["👤 Visitor clicks<br/>lnk.example/aZ3kQ9x"]
    Creator["🧑‍💻 Creator<br/>app.lnk.example"]
    subgraph Edge["Edge"]
        R53["Route 53<br/>latency routing"]
        CF["CloudFront<br/>+ AWS WAF"]
        Ag["API Gateway (REST)<br/>throttling"]
    end
    subgraph Region["ap-south-1 (Mumbai) — private subnets"]
        Create["Lambda<br/>create-link"]
        Redirect["Lambda<br/>redirect"]
        Redis[("ElastiCache Redis<br/>hot links, cache-aside")]
        Agg["Lambda<br/>click-aggregator"]
    end
    subgraph Data["Managed data"]
        Links[("DynamoDB<br/>links")]
        Ranges[("DynamoDB<br/>id_ranges")]
        Stats[("DynamoDB<br/>link_daily_stats")]
        Queue["SQS<br/>linklite-click-events"]
    end
    Web["S3 + CloudFront<br/>static web app"]
    Visitor --> R53 --> CF --> Ag
    Creator --> Web
    Creator -->|"POST /v1/links"| CF
    Ag -->|"GET /{short_code}"| Redirect
    Ag -->|"POST /v1/links"| Create
    Redirect --> Redis
    Redirect -->|"cache miss"| Links
    Redirect -.->|"link.clicked"| Queue
    Create --> Ranges
    Create --> Links
    Queue --> Agg --> Stats
    class Visitor,Creator client
    class R53,CF,Ag edge
    class Create,Redirect,Agg compute
    class Redis cache
    class Links,Ranges,Stats data
    class Queue messaging
    class Web storage
    style Edge fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style Region fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,stroke-dasharray:6 4
    style Data fill:#F0FDF4,stroke:#15803D,stroke-width:2px,stroke-dasharray:6 4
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

**Why these pieces?**

| Component | Why it is here |
|---|---|
| **Route 53** | DNS; latency-based routing sends each visitor to the nearest healthy region |
| **CloudFront + WAF** | TLS termination close to the user, bot and abuse filtering, caching of static assets and permanent (301) redirects |
| **API Gateway** | Managed HTTP front door with throttling and request validation |
| **Lambda** | No servers to manage; scales from zero to thousands of concurrent executions; pay per request |
| **ElastiCache for Redis** | Sub-millisecond lookups of hot links; absorbs ~90 % of reads |
| **DynamoDB** | Single-digit-millisecond key-value lookups at any scale — a perfect fit for "code → URL" |
| **SQS + aggregator** | Click counting happens *after* the redirect, so analytics never slows a visitor down |

The user path, in one line: **user → CloudFront → API Gateway → Lambda → (Redis →) DynamoDB**.

## 4. Deep dive A — generating short codes

We need codes that are **unique**, **short** and **hard to guess**. Three common approaches:

| Approach | How | Problem |
|---|---|---|
| Hash the URL (e.g. first 7 chars of MD5) | Same URL → same code | Collisions must be detected and resolved; two users shortening the same URL share a code |
| Random 7 chars + "does it exist?" check | Generate, then conditional insert | Works, but every create risks a retry, and checks get more frequent as the table fills |
| **Counter + Base62 (chosen)** | Unique number → Base62 text | Sequential numbers are guessable → fix with a permutation |

**LinkLite's approach (ADR-005):**

```mermaid
flowchart TB
    Start["create-link Lambda<br/>needs a new ID"]
    HasBlock{"Unused IDs left<br/>in my block?"}
    Reserve["UpdateItem on id_ranges<br/>ADD next_value 1000<br/>(atomic, no collisions)"]
    Block["Block reserved<br/>e.g. 1,234,000 to 1,234,999"]
    Take["Take next ID<br/>e.g. 1,234,567"]
    Perm["Permutation<br/>(ID × P) mod 62⁷<br/>scrambles the order"]
    B62["Base62 encode<br/>0-9 a-z A-Z"]
    Pad["Left-pad to 7 chars<br/>aZ3kQ9x"]
    Save["PutItem into links<br/>condition: code does not exist"]
    Start --> HasBlock
    HasBlock -->|"no"| Reserve --> Block --> Take
    HasBlock -->|"yes"| Take
    Take --> Perm --> B62 --> Pad --> Save
    class Start,Take,Perm,B62,Pad compute
    class HasBlock client
    class Reserve,Block,Save data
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

1. **Counter ranges.** Each Lambda instance reserves a block of **1,000 IDs** with one atomic DynamoDB `UpdateItem … ADD next_value 1000` on the `id_ranges` table. Two instances can never receive the same block, so there are **no collisions** and no "does it exist?" retries. If an instance dies with unused IDs, we simply skip them — with 3.5 trillion codes, waste does not matter.
2. **Permutation.** Raw counters (1, 2, 3…) would let anyone guess every link. We multiply by a large constant `P` and take the remainder modulo 62⁷. Because `P` shares no factor with 62⁷ (it is odd and not a multiple of 31), this is a **one-to-one shuffle** — unique in, unique out — and reversible with a modular inverse.
3. **Base62.** We write the number using 62 symbols: `0–9` (values 0–9), `a–z` (10–35) and `A–Z` (36–61).

**Base62 by hand.** Encode 11,157:
- 11,157 ÷ 62 = 179, remainder **59** → `X`
- 179 ÷ 62 = 2, remainder **55** → `T`
- 2 ÷ 62 = 0, remainder **2** → `2`
- Read remainders bottom-up: `2TX` → padded to 7 chars: `00002TX`.

**Custom aliases** (4–30 chars of `[A-Za-z0-9_-]`) skip the counter and use a conditional put (`attribute_not_exists(short_code)`) — if someone already owns `diwali-sale`, the API returns `409 Conflict`.

## 5. Deep dive B — the redirect path

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Visitor
        participant B as Browser
    end
    box rgb(237,233,254) Edge
        participant CF as CloudFront and WAF
        participant AG as API Gateway
    end
    box rgb(255,237,213) Compute
        participant L as Redirect Lambda
    end
    box rgb(254,226,226) Cache
        participant R as ElastiCache Redis
    end
    box rgb(220,252,231) Data
        participant D as DynamoDB links
    end
    box rgb(252,231,243) Messaging
        participant Q as SQS click events
    end
    B->>CF: GET lnk.example/aZ3kQ9x
    CF->>AG: Forward request (302 answers are not cached)
    AG->>L: Invoke with short_code aZ3kQ9x
    L->>R: GET link aZ3kQ9x
    alt Cache hit (about 90 percent)
        R-->>L: long_url, redirect_type
    else Cache miss
        R-->>L: not found
        L->>D: GetItem short_code aZ3kQ9x
        D-->>L: long_url, expires_at, is_active
        L->>R: SET with TTL 24h plus random jitter
    end
    L-)Q: link.clicked event (fire and forget, batched)
    L-->>AG: 302 Found, Location long_url
    AG-->>CF: 302
    CF-->>B: 302, browser opens the destination
```

**302 or 301? (ADR-006)** A **301 Moved Permanently** is cached by browsers and CloudFront — very fast, but later clicks never reach us, so we cannot count them, expire them or disable a link that turns malicious. LinkLite returns **302 Found** by default and lets the owner choose 301 for links that never change.

**Missing or dead links:** unknown code → `404`; expired or disabled → `410 Gone`. Negative results are also cached for a short time (e.g. 60 s) so a bot hammering random codes cannot overload DynamoDB.

**Disabling a link** sets `is_active = false` in DynamoDB **and deletes the Redis key**, so the change takes effect immediately rather than when the TTL runs out.

## 6. Deep dive C — click analytics without slowing redirects

Counting clicks synchronously would add a database write to every redirect. Instead the redirect Lambda drops a tiny `link.clicked` message onto **SQS** and moves on. The `click-aggregator` Lambda reads messages in batches of up to 10, groups them by `short_code` and date, and does **one** `UpdateItem … ADD clicks :n` per group on `link_daily_stats`. Because SQS standard queues can deliver a message more than once, counts are "very close" rather than perfect — acceptable for marketing stats (and exactly-once would cost far more).

## 7. Deep dive D — keeping bad actors out

| Threat | Defence |
|---|---|
| Spam bots creating millions of links | AWS WAF **rate-based rules**, API Gateway throttling per API key, sign-in required for bulk creation |
| Phishing / malware destinations | Validate scheme (`http`/`https` only), max length 2,048, block private IPs and `localhost`, check the domain against a threat blocklist; owners and visitors can report a link → disabled with `410` |
| Enumerating codes | Permuted codes are not sequential; negative caching plus WAF limits on 404 rates |
| Redirect loops | Refuse long URLs pointing back to `lnk.example` |

## 8. Data model

```mermaid
erDiagram
    LINKS {
        string short_code PK "7-char Base62"
        string long_url
        string owner_id "GSI partition key"
        string created_at "GSI sort key"
        number expires_at "TTL, epoch seconds"
        number redirect_type "301 or 302"
        boolean is_active
    }
    LINK_DAILY_STATS {
        string short_code PK
        string date PK "sort key YYYY-MM-DD"
        number clicks
        map countries
        map referrers
    }
    ID_RANGES {
        string counter_name PK
        number next_value
    }
    LINKS ||--o{ LINK_DAILY_STATS : "counted in"
```

Every access is a **single-key lookup** (`GetItem` by `short_code`) or a query by owner (`owner_id-created_at-index` GSI) — exactly what DynamoDB is built for. There are no joins, so a relational database would add cost without adding value (ADR-004). DynamoDB **TTL** deletes expired links automatically for free.

## 9. Going global — active-active

```mermaid
flowchart TB
    Users["🌍 Visitors worldwide"]
    R53["Route 53<br/>latency-based routing<br/>+ health checks"]
    subgraph Mumbai["ap-south-1 Mumbai"]
        StackA["CloudFront → API GW → Lambda<br/>+ Redis"]
        TableA[("DynamoDB global table<br/>links replica")]
    end
    subgraph Singapore["ap-southeast-1 Singapore"]
        StackB["CloudFront → API GW → Lambda<br/>+ Redis"]
        TableB[("DynamoDB global table<br/>links replica")]
    end
    Users --> R53
    R53 -->|"nearest healthy"| StackA
    R53 -->|"nearest healthy"| StackB
    StackA --> TableA
    StackB --> TableB
    TableA <-->|"replication, usually under 1 s"| TableB
    class Users client
    class R53 edge
    class StackA,StackB compute
    class TableA,TableB data
    style Mumbai fill:#EFF6FF,stroke:#2563EB,stroke-width:2px
    style Singapore fill:#ECFDF5,stroke:#059669,stroke-width:2px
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

Both regions serve traffic all the time. If Mumbai fails its health checks, Route 53 stops sending visitors there within minutes (**RTO ≤ 5 min**), and because DynamoDB global tables replicate continuously, at most a few seconds of new links could be missing (**RPO ≤ 1 min**). Each region allocates IDs from its **own counter name** (e.g. `links-aps1`, `links-apse1` mapped to disjoint ranges) so the two regions can never hand out the same code.

## 10. Scaling and failure scenarios

| What happens if… | Effect on users | How the design copes |
|---|---|---|
| A link goes viral (1 M clicks/hour) | None | It stays hot in Redis; 301 links can also be cached at CloudFront edges |
| A Redis node fails | Redirects a few ms slower | Lambda falls back to DynamoDB on cache errors; Multi-AZ replica is promoted |
| DynamoDB throttles | Possible errors on cache misses | On-demand capacity mode, retries with exponential backoff, the cache absorbs ~90 % of reads |
| A bad Lambda version is deployed | Errors for a few users | Canary release: 5 % of traffic for 10 minutes, automatic rollback on alarm (ADR-021) |
| SQS is slow or unavailable | None — redirects still work | Click events are best-effort with a short timeout; stats may lag |
| The Mumbai region is down | Short blip for Mumbai users | Route 53 shifts traffic to Singapore (active-active) |
| A bot floods random codes | None for real users | WAF rate rules, negative caching of 404s |

## 11. Trade-offs we accepted

- **302 over 301** — a little slower and more traffic for us, in exchange for analytics and the power to kill bad links.
- **Counter ranges over random codes** — needs a tiny coordination table, but zero collision retries.
- **Approximate click counts** — at-least-once SQS delivery can double-count rarely; fine for analytics, not for billing.
- **Serverless over containers** — great for spiky, request-driven traffic; at very high *constant* load, ECS on Fargate could become cheaper (ADR-007), and the code would move with little change.
- **Cache staleness** — a 24-hour TTL is safe only because disable/delete actively removes the cache key.

## 🎯 Interview tip

Start by saying **"this is read-heavy, about 100 reads per write"** — it shows you let numbers drive the design. Then explain short-code generation in three crisp steps (unique number → scramble → Base62), and volunteer the 301-versus-302 trade-off before you are asked. Interviewers love candidates who raise abuse prevention without prompting.

## Key takeaways

> [!IMPORTANT]
> - Estimate first: **12,000 redirects/s at peak vs 12 creates/s** makes this a caching problem.
> - Path: **CloudFront → API Gateway → Lambda → Redis → DynamoDB**, with analytics pushed off to **SQS**.
> - Short codes = **counter ranges + permutation + Base62**, 7 characters ≈ 3.5 trillion codes, no collisions.
> - **302** by default keeps analytics and lets you disable links; 301 is opt-in.
> - **DynamoDB global tables + Route 53 latency routing** give active-active resilience.

## Quick check

1. Why does LinkLite reserve IDs in blocks of 1,000 instead of asking the database for one ID at a time?
2. A link turns out to be a phishing page. What two things must happen so visitors stop being redirected immediately?
3. Why is click counting done through SQS instead of inside the redirect Lambda?

<details><summary>Answer</summary>

1. One atomic `UpdateItem` per 1,000 links means 1,000× fewer coordination calls, while still guaranteeing no two instances ever get the same ID.
2. Set `is_active = false` in DynamoDB (so the redirect returns `410 Gone`) **and** delete the Redis cache key so the old URL is not served until the TTL expires. (If it had been a 301, browsers that cached it could still follow it — another reason for 302.)
3. So the visitor's redirect never waits for an analytics write; SQS absorbs bursts and the aggregator batches many clicks into a few database updates.

</details>

---
[← Previous: Monitoring and Observability](17-monitoring-observability.md) · [Contents](README.md) · [Next: Design 2 — PicShare, a Photo-Sharing App →](19-design-photo-sharing-app.md)
