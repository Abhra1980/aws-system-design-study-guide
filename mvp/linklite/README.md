# LinkLite: URL Shortener MVP

> **Version:** 1.0 · December 2026

LinkLite turns a long web address into a short one like `https://lnk.example/aZ3kQ9x`, then sends anyone who opens the short link to the original page **in milliseconds**. It also counts the clicks.

This folder holds a **working, minimal version (MVP)** of the LinkLite system designed in this repository. It runs on your laptop with **zero dependencies** (just Node.js), and the same code deploys to AWS as **API Gateway + Lambda + DynamoDB + SQS**.

| Read the design | Where |
|---|---|
| Plain-English chapter on designing a URL shortener | [`../../study-guide/18-design-url-shortener.md`](../../study-guide/18-design-url-shortener.md) |
| Names, tables, endpoints (the single source of truth) | [`../../docs/_canonical-reference.md`](../../docs/_canonical-reference.md) §3 |
| Full architecture | [`../../docs/02-hld-high-level-design.md`](../../docs/02-hld-high-level-design.md) |

---

## 1. Quick start (about 30 seconds)

You need **Node.js 20 or newer**. There is nothing to install.

```bash
cd mvp/linklite
npm start          # http://localhost:3000  (data saved in ./data)
npm test           # 65 automated tests
npm run dev        # restarts automatically when you edit code
```

Open **http://localhost:3000**. Paste a long URL, optionally choose a custom alias, an expiry or a 301/302 redirect, and click **Shorten it**. The *My links* table shows click counts. *Stats* draws a 14-day chart with the top countries and referrers. *Disable* soft-deletes a link, after which it returns **410 Gone**.

---

## 2. How it works

### On your laptop

```mermaid
flowchart LR
  User["Browser / curl"] -->|"POST /v1/links<br/>GET /{code}"| Server["node:http server<br/>src/server.js"]
  Server --> Limiter["Token-bucket<br/>rate limiter"]
  Server --> Service["LinkService<br/>business rules"]
  Service -->|"cache-aside"| Cache["In-memory TTL + LRU cache<br/>(stands in for ElastiCache)"]
  Service --> Repo["File repository<br/>./data/linklite-db.json"]
  Service -->|"publish link.clicked"| Queue["In-process click queue<br/>(stands in for SQS)"]
  Queue -->|"batched counters"| Repo

  class User client
  class Server,Service compute
  class Limiter edge
  class Cache cache
  class Repo data
  class Queue messaging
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

### On AWS (`template.yaml`)

```mermaid
flowchart LR
  User["Browser / mobile app"] --> Api["API Gateway<br/>HTTP API"]
  Api --> Fn["Lambda: linklite-api<br/>(same code as local)"]
  Fn -->|"GetItem / PutItem<br/>conditional"| Links["DynamoDB<br/>links"]
  Fn -->|"ADD next_value<br/>(blocks of 1,000)"| Ranges["DynamoDB<br/>id_ranges"]
  Fn -->|"SendMessage<br/>link.clicked"| Sqs["SQS<br/>click-events"]
  Sqs -->|"batch of 100"| Agg["Lambda:<br/>click-aggregator"]
  Sqs -.->|"after 5 failures"| Dlq["SQS DLQ"]
  Agg -->|"ADD clicks"| Stats["DynamoDB<br/>link_daily_stats"]
  Fn -.-> Cw["CloudWatch logs,<br/>alarms + X-Ray"]
  Dlq -.-> Cw

  class User client
  class Api edge
  class Fn,Agg compute
  class Links,Ranges,Stats data
  class Sqs,Dlq messaging
  class Cw observe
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

### What happens on a redirect

1. **Validate** the code format. Anything odd returns 404 straight away.
2. **Check the cache.** On a *hit* we answer without touching the database. On a *miss* we read DynamoDB (or the file) and remember the result. If 100 requests miss the same code at the same moment, only **one** database read happens (request coalescing). Unknown codes are remembered briefly as "not found" (negative caching), so random-code floods don't hammer the database.
3. **Check the rules.** A disabled link returns **410** `LINK_DISABLED`. An expired link returns **410** `LINK_EXPIRED`.
4. **Publish a `link.clicked` event** and respond immediately with **302** (or **301**). The event is counted later by the aggregator, so the redirect never waits for analytics.

### How a short code is made

```text
counter block (1,000 IDs reserved with ONE atomic database "ADD")
   id = 1042
        │  permute: (2176477521915 × id + 1311768467294) mod 62^7   ← reversible, hides the order
        ▼
   2,0xx,xxx,xxx,xxx
        │  Base62 (0-9 a-z A-Z), padded to 7 characters
        ▼
   "aZ3kQ9x"   → 62^7 ≈ 3.5 trillion possible codes
```

* **Counter ranges** mean every server gets a private block of 1,000 numbers from one atomic database update. That makes collisions impossible, and the database is called only once per 1,000 links.
* The **permutation** is a one-to-one shuffle (the multiplier shares no factor with 62⁷, and the code can undo it), so consecutive links don't get guessable codes like `0000001`, `0000002`. It hides the order but is **not** encryption.
* **Custom aliases** (4–30 characters, `A-Z a-z 0-9 _ -`) are saved with a *conditional write*. If the alias already exists, the API returns **409** `ALIAS_TAKEN`.

---

## 3. API

All JSON errors share one envelope: `{"error": {"code", "message", "request_id"}}`. Every response carries an `X-Request-Id` header. Calls under `/v1` are rate-limited per client and return `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`. When you go over the limit you get **429** with `Retry-After`.

> **Identity in the MVP:** the `X-User-Id` header stands in for a signed-in user. In the full design this comes from an **Amazon Cognito JWT**. On Lambda, the adapter already reads the JWT `sub` claim when a Cognito authorizer is attached.

| Method | Path | What it does | Success |
|---|---|---|---|
| `POST` | `/v1/links` | Create a short link `{long_url, custom_alias?, expires_at?, redirect_type?}` | `201` |
| `GET` | `/{short_code}` | Redirect (`HEAD` also works and isn't counted) | `302` / `301` |
| `GET` | `/v1/links?limit=&cursor=&include_stats=true` | List my links, newest first | `200` |
| `GET` | `/v1/links/{short_code}` | Link details (owner only) | `200` |
| `DELETE` | `/v1/links/{short_code}` | Disable a link (soft delete) | `200` |
| `GET` | `/v1/links/{short_code}/stats?from=YYYY-MM-DD&to=YYYY-MM-DD` | Daily clicks, top countries and referrers | `200` |
| `GET` | `/healthz` | Health check | `200` |

```bash
BASE=http://localhost:3000

# 1. Create a short link
curl -s -X POST $BASE/v1/links \
  -H 'Content-Type: application/json' -H 'X-User-Id: demo' \
  -d '{"long_url":"https://www.example.com/docs/getting-started?ref=readme"}'
# {"short_code":"Xk3P0qa","short_url":"http://localhost:3000/Xk3P0qa","redirect_type":302,"status":"active",...}

# 2. Custom alias, permanent redirect and an expiry date
curl -s -X POST $BASE/v1/links -H 'Content-Type: application/json' -H 'X-User-Id: demo' \
  -d '{"long_url":"https://www.example.com/sale","custom_alias":"spring-sale","redirect_type":301,"expires_at":"2027-03-31T23:59:59Z"}'

# 3. Follow it (shows the 302 and its Location header)
curl -si $BASE/Xk3P0qa | head -5

# 4. My links with 30-day click counts
curl -s "$BASE/v1/links?include_stats=true" -H 'X-User-Id: demo'

# 5. Daily stats
curl -s "$BASE/v1/links/Xk3P0qa/stats" -H 'X-User-Id: demo'

# 6. Disable it, after which redirects return 410 Gone
curl -s -X DELETE $BASE/v1/links/Xk3P0qa -H 'X-User-Id: demo'
curl -si $BASE/Xk3P0qa | head -1      # HTTP/1.1 410 Gone
```

| Status | `error.code` | When |
|---|---|---|
| 400 | `INVALID_URL`, `URL_BLOCKED`, `INVALID_ALIAS`, `ALIAS_RESERVED`, `INVALID_EXPIRY`, `INVALID_REDIRECT_TYPE`, `INVALID_JSON`, `INVALID_LIMIT`, `INVALID_CURSOR`, `INVALID_DATE_RANGE`, `INVALID_USER_ID` | Bad input |
| 401 | `UNAUTHENTICATED` | Management call without an identity |
| 403 | `FORBIDDEN` | Not your link |
| 404 | `NOT_FOUND` | Unknown code or route |
| 405 | `METHOD_NOT_ALLOWED` | Wrong HTTP method (see the `Allow` header) |
| 409 | `ALIAS_TAKEN` | Custom alias already in use |
| 410 | `LINK_DISABLED`, `LINK_EXPIRED` | Link exists but can't be used |
| 413 | `PAYLOAD_TOO_LARGE` | Body over 16 KB |
| 429 | `RATE_LIMITED` | Too many requests (see `Retry-After`) |

**Safety checks on `long_url`:** only `http`/`https` is allowed. The API rejects `javascript:`, `data:` and `file:` links, URLs longer than 2,048 characters, and embedded `user:password@` credentials. It also blocks internal destinations: `localhost`, private, link-local and metadata IPs (including tricks like `http://2130706433/`), `.local` and single-word hosts. Links back to LinkLite itself are rejected to prevent redirect loops, and the optional `BLOCKLIST` adds your own banned domains.

---

## 4. Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Local HTTP port |
| `HOST` | `127.0.0.1` | Interface to bind (`0.0.0.0` inside a container) |
| `BASE_URL` | `http://localhost:<PORT>` | Public prefix for short links. Empty means "use the request's host" (Lambda default) |
| `STORAGE` | `file` (`dynamodb` on Lambda) | `file`, `memory` or `dynamodb` |
| `DATA_DIR` | `./data` | Where the file repository keeps `linklite-db.json` |
| `ID_BLOCK_SIZE` | `1000` | IDs reserved per counter update |
| `CACHE_TTL_S` | `3600` | Cache lifetime for a resolved link (±10 % jitter) |
| `NEGATIVE_CACHE_TTL_S` | `30` | How long "code not found" is remembered |
| `CACHE_MAX_ENTRIES` | `10000` | LRU size |
| `RATE_LIMIT_PER_MIN` | `60` | Token-bucket size per client for `/v1` calls |
| `CLICK_FLUSH_MS` | `1000` | How often the in-process click queue writes counters |
| `CLICK_QUEUE_URL` | *(empty)* | When set, clicks go to this SQS queue instead |
| `BLOCKLIST` | *(empty)* | Comma-separated blocked domains (subdomains included) |
| `LOG_REQUESTS` | `true` | One JSON log line per request |
| `LINKS_TABLE` / `ID_RANGES_TABLE` / `STATS_TABLE` | `linklite-dev-…` | DynamoDB table names |
| `AWS_REGION` | `ap-south-1` | Region for the AWS SDK |

---

## 5. Deploy to AWS

You need the AWS SAM CLI and credentials for a **non-production** account.

```bash
cd mvp/linklite
sam build
sam deploy --guided        # choose a stack name, Stage=dev, region ap-south-1
```

The stack creates the following resources, all named `linklite-<stage>-<component>`:

* **HTTP API** with route throttling (200 req/s, burst 500), sending `/` and `/{proxy+}` to the API Lambda.
* **Two Lambda functions** on Node.js 20 / arm64 with X-Ray tracing. They need **no bundled dependencies**, because the runtime already ships AWS SDK v3.
* **DynamoDB tables:** `links` (GSI `owner_id-created_at-index`, TTL on `expires_at`, PITR), `id-ranges` and `link-daily-stats`, all on-demand and encrypted.
* **SQS** `click-events` with a DLQ (`maxReceiveCount = 5`), plus CloudWatch alarms for "DLQ not empty" and "API errors".
* **Least-privilege IAM.** Each function can call only the exact DynamoDB and SQS actions it needs.

Short links resolve at the `ApiUrl` output (`https://<id>.execute-api.ap-south-1.amazonaws.com/<code>`). Delete everything with `sam delete`.

---

## 6. MVP vs. the full design

| Concern | Full design (docs) | This MVP | Why it's fine for now |
|---|---|---|---|
| Edge | Route 53 → CloudFront + WAF → API Gateway **REST** | API Gateway **HTTP API** with route throttling | Cheaper and simpler. Add CloudFront/WAF with a custom domain later |
| Cache | ElastiCache for Redis shared by all instances (cache-aside) | In-process TTL + LRU cache per instance | Same cache-aside logic. A disabled link may live on another warm instance for up to `CACHE_TTL_S` (lower it, or add Redis) |
| Identity | Amazon Cognito JWT | `X-User-Id` header (JWT `sub` already supported in the Lambda adapter) | Keeps local use friction-free |
| Rate limiting | WAF rate-based rules + API Gateway throttling + app limits | HTTP API throttling + per-instance token bucket | Per-instance buckets are approximate across instances |
| Analytics | SQS → aggregator, exact counts | Same flow. At-least-once delivery may rarely double-count | Each event carries `event_id`, ready for de-duplication |
| Resilience / DR | Multi-region active-active (DynamoDB global tables, Route 53 latency routing) | Single region, PITR on tables | A later phase in the roadmap |
| Network | VPC-attached Lambdas for Redis access | No VPC needed (DynamoDB/SQS are public AWS endpoints) | Fewer moving parts |
| Abuse | URL reputation scanning, malicious-link reports | Static safety checks + blocklist | Good baseline |
| DynamoDB TTL | Expired links deleted automatically | Same (they return 410 until TTL removes them, then 404) | — |

---

## 7. Project structure

```text
mvp/linklite/
├── package.json            # "type": "module", no dependencies
├── template.yaml           # AWS SAM: HTTP API, 2 Lambdas, 3 DynamoDB tables, SQS + DLQ, alarms
├── public/
│   └── index.html          # single-page UI (no frameworks)
├── src/
│   ├── server.js           # local node:http server + graceful shutdown
│   ├── lambda.js           # API Gateway v2 handler + SQS click aggregator
│   ├── app.js              # routes, error envelope, rate limiting, request IDs, logging
│   ├── config.js           # environment variables
│   ├── linkService.js      # business rules: create / resolve / list / disable / stats
│   ├── base62.js           # 0-9a-zA-Z encoding
│   ├── permutation.js      # reversible ID shuffle over [0, 62^7)
│   ├── idAllocator.js      # counter-range allocator (blocks of 1,000)
│   ├── urlValidator.js     # scheme / private-IP / loop / blocklist checks
│   ├── cache.js            # TTL + LRU cache, jitter, coalescing, negative caching
│   ├── rateLimiter.js      # token bucket
│   ├── clickQueue.js       # in-process queue, aggregation, SQS publisher
│   ├── errors.js           # AppError -> HTTP status + code
│   ├── http/router.js      # tiny pattern router
│   └── repositories/
│       ├── index.js            # picks memory | file | dynamodb
│       ├── memoryRepository.js
│       ├── fileRepository.js   # atomic JSON snapshots in ./data
│       └── dynamoRepository.js # AWS SDK v3, conditional writes, atomic ADD
└── test/                   # node:test, 65 tests (unit + HTTP integration + Lambda adapter)
```

## 8. Tests

```bash
npm test
```

| Suite | What it proves |
|---|---|
| `base62`, `permutation` | Encoding round-trips. The shuffle is one-to-one and reversible across the whole 62⁷ space |
| `idAllocator` | 2,500 concurrent requests get unique IDs from exactly 3 block reservations. Two "servers" never overlap |
| `urlValidator` | Unsafe schemes, private/metadata IPs, credentials, loops and blocklisted domains are rejected |
| `cache` | TTL, jitter, LRU eviction, coalescing (50 misses → 1 load), negative caching, safe invalidation |
| `rateLimiter` | Burst, refill and `Retry-After` maths |
| `clickQueue` | Events batch into per-day aggregates. Failed writes are retried, not lost |
| `linkService` | 409 alias conflict, 410 expired/disabled, 403 non-owner, pagination, stats, restart-safe IDs |
| `dynamoRepository` | Conditional put → 409, atomic `ADD` for ID blocks, GSI query, nested-map counters |
| `server` (integration) | Real HTTP: create → 302 redirect → stats → disable → 410, error envelope, 413/405/401, 429 |
| `lambda` | API Gateway v2 event mapping, Cognito `sub`, SQS partial-batch failures |

---

*The hands-on companion to the AWS System Design study guide in this repository.*
