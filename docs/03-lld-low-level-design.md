# 03 — Low-Level Design (LLD)

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

---

## Contents

1. [Purpose and conventions](#1-purpose-and-conventions)
2. [Shared building blocks](#2-shared-building-blocks)
3. [Configuration parameters and feature flags](#3-configuration-parameters-and-feature-flags)
4. [Error model and error codes](#4-error-model-and-error-codes)
5. [LinkLite](#5-linklite)
6. [PicShare](#6-picshare)
7. [ChatPulse](#7-chatpulse)
8. [ShopStack](#8-shopstack)

---

## 1. Purpose and conventions

The LLD zooms in from the [HLD](02-hld-high-level-design.md) to **modules, classes, method signatures and algorithms**. It holds enough detail for an engineer to start coding, and the LinkLite MVP was built from it.

> [!NOTE]
> **Plain English:** if the HLD is the floor plan, the LLD is the wiring diagram: which switch controls which light, and what happens when you flip it twice.

### 1.1 Code conventions

| Convention | Rule |
|---|---|
| Language (reference) | TypeScript on Node.js 20 for Lambda and Fargate services; pseudo-code below uses TypeScript-style signatures |
| Structure | **Ports and adapters**: handlers → domain services → ports (interfaces) → adapters (AWS SDK, SQL, Redis) |
| IDs | `ulid()` for posts, messages, events; `uuid()` for relational entities |
| Time | `nowIso()` returns ISO-8601 UTC; `nowEpoch()` returns epoch seconds (for DynamoDB TTL) |
| Money | Integers in minor units (`amount_cents`), never floats |
| Errors | Throw `ApiError(status, code, message)`; one middleware renders the [error envelope](#41-error-envelope) |
| Logging | Structured JSON with `request_id`, `trace_id`, `product`, `operation`; no personal data in logs |
| Config | Read once at cold start from SSM Parameter Store and Secrets Manager; see [§3](#3-configuration-parameters-and-feature-flags) |

### 1.2 Layering used by every service

```mermaid
flowchart LR
    subgraph Entry["Entry points"]
        Handlers["Lambda handlers<br/>HTTP controllers<br/>SQS consumers"]
    end
    subgraph Domain["Domain - pure business logic"]
        Services["Services<br/>LinkService, FeedService,<br/>MessageService, OrderService"]
        Rules["Models and rules<br/>validators, state machines"]
    end
    subgraph Ports["Ports - interfaces"]
        Interfaces["Repository, Cache,<br/>Publisher, PaymentProvider"]
    end
    subgraph Adapters["Adapters - AWS and third parties"]
        DbAdapters["DynamoDB and RDS"]
        CacheAdapter["ElastiCache Redis"]
        MsgAdapters["SQS, SNS, EventBridge"]
        ExtAdapters["S3, API Gateway management,<br/>payment provider"]
    end

    Handlers --> Services --> Rules
    Services --> Interfaces
    DbAdapters -.->|"implements"| Interfaces
    CacheAdapter -.->|"implements"| Interfaces
    MsgAdapters -.->|"implements"| Interfaces
    ExtAdapters -.->|"implements"| Interfaces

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

    class Handlers edge
    class Services,Rules compute
    class Interfaces security
    class DbAdapters data
    class CacheAdapter cache
    class MsgAdapters messaging
    class ExtAdapters external

    style Entry fill:#F5F3FF,stroke:#6D28D9,stroke-width:2px,stroke-dasharray:6 4
    style Domain fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
    style Ports fill:#F8FAFC,stroke:#334155,stroke-width:2px,stroke-dasharray:6 4
    style Adapters fill:#ECFDF5,stroke:#059669,stroke-width:2px,stroke-dasharray:6 4
```

Why this layering? The **domain never imports the AWS SDK**. That makes the business rules unit-testable with in-memory fakes. It is also exactly how the LinkLite MVP runs locally without AWS.

---

## 2. Shared building blocks

These utilities live in a shared internal library and are used by all four products.

### 2.1 Cache-aside with TTL jitter and request coalescing (ADR-011)

```ts
const NEGATIVE = "__none__";                          // cached "does not exist"
const inFlight = new Map<string, Promise<unknown>>(); // one loader per key per process

async function cacheAside<T>(
  key: string,
  load: () => Promise<T | null>,
  ttlS: number = CACHE_TTL_S,
): Promise<T | null> {
  // 1. Try the cache. A Redis failure must never fail the request.
  const cached = await safeRedis(() => redis.get(key));
  if (cached !== null && cached !== undefined) {
    return cached === NEGATIVE ? null : (JSON.parse(cached) as T);
  }

  // 2. Coalesce: if another request in this process is already loading, wait for it.
  const existing = inFlight.get(key);
  if (existing) return existing as Promise<T | null>;

  const loading = (async () => {
    try {
      const value = await load();                     // 3. Read the source of truth
      const ttl = value === null
        ? NEGATIVE_CACHE_TTL_S                        // short TTL for misses
        : ttlS + randomInt(0, CACHE_TTL_JITTER_S);    // jitter avoids synchronized expiry
      await safeRedis(() =>
        redis.set(key, value === null ? NEGATIVE : JSON.stringify(value), "EX", ttl));
      return value;
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, loading);
  return loading;
}

async function invalidate(key: string): Promise<void> {
  await safeRedis(() => redis.del(key));             // called after every write to the source
}
```

| Technique | Problem it prevents |
|---|---|
| TTL **jitter** | Thousands of keys created together would otherwise expire together (a mini-stampede) |
| **Negative caching** | Bots hammering random unknown keys would otherwise hit the database every time |
| **Request coalescing** | 500 concurrent misses on one hot key would otherwise become 500 database reads |
| `safeRedis` wrapper (with circuit breaker) | A cache outage becomes "slower", not "down" |

### 2.2 Token-bucket rate limiter (Redis, atomic Lua)

```ts
// KEYS[1] = bucket key, ARGV = capacity, refillPerSec, nowMs
const TOKEN_BUCKET_LUA = `
local capacity = tonumber(ARGV[1])
local refill   = tonumber(ARGV[2])
local now      = tonumber(ARGV[3])
local state    = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens   = tonumber(state[1]) or capacity
local ts       = tonumber(state[2]) or now
tokens = math.min(capacity, tokens + ((now - ts) / 1000) * refill)
local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', KEYS[1], math.ceil((capacity / refill) * 1000))
return { allowed, math.floor(tokens) }
`;

interface RateDecision { allowed: boolean; remaining: number; retryAfterS: number; }

class RedisTokenBucket implements RateLimiter {
  constructor(private capacity: number, private refillPerSec: number) {}

  async take(subject: string): Promise<RateDecision> {
    const [allowed, remaining] = await redis.eval(
      TOKEN_BUCKET_LUA, 1, `rl:${subject}`, this.capacity, this.refillPerSec, Date.now());
    return {
      allowed: allowed === 1,
      remaining,
      retryAfterS: allowed === 1 ? 0 : Math.ceil(1 / this.refillPerSec),
    };
  }
}
```

The script runs **atomically inside Redis**, so two servers can never both spend the last token. Subjects are `user:{id}` for signed-in callers and `ip:{addr}` for anonymous ones. AWS WAF rate-based rules sit in front as a coarse first line of defence.

### 2.3 Retries with exponential back-off and full jitter

```ts
async function retry<T>(
  fn: () => Promise<T>,
  { attempts = RETRY_MAX_ATTEMPTS, baseMs = RETRY_BASE_MS, maxMs = 2000 } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= attempts || !isRetryable(err)) throw err;   // 4xx, validation: never retry
      const cap = Math.min(maxMs, baseMs * 2 ** attempt);
      await sleep(Math.random() * cap);                          // "full jitter"
    }
  }
}
```

Only **idempotent** operations are retried automatically. Anything that moves money or stock is retried only with an idempotency key.

### 2.4 Circuit breaker

```ts
type BreakerState = "CLOSED" | "OPEN" | "HALF_OPEN";

class CircuitBreaker {
  private state: BreakerState = "CLOSED";
  private failures = 0;
  private openedAt = 0;

  constructor(
    private name: string,
    private failureThreshold = CB_FAILURE_THRESHOLD,  // 5
    private openMs = CB_OPEN_MS,                      // 30 000
    private timeoutMs = HTTP_TIMEOUT_MS,              // 2 000
  ) {}

  async call<T>(fn: () => Promise<T>, fallback?: () => T): Promise<T> {
    if (this.state === "OPEN") {
      if (Date.now() - this.openedAt < this.openMs) {
        if (fallback) return fallback();               // graceful degradation
        throw new ApiError(503, "DEPENDENCY_UNAVAILABLE", this.name);
      }
      this.state = "HALF_OPEN";                        // allow one trial request
    }
    try {
      const result = await withTimeout(fn(), this.timeoutMs);
      this.failures = 0;
      this.state = "CLOSED";
      return result;
    } catch (err) {
      this.failures++;
      if (this.state === "HALF_OPEN" || this.failures >= this.failureThreshold) {
        this.state = "OPEN";
        this.openedAt = Date.now();
        metrics.increment("circuit_open", { dependency: this.name });
      }
      throw err;
    }
  }
}
```

```mermaid
stateDiagram-v2
    [*] --> CLOSED
    CLOSED --> CLOSED : call succeeds
    CLOSED --> OPEN : 5 consecutive failures
    OPEN --> OPEN : calls rejected fast or fallback
    OPEN --> HALF_OPEN : 30 s cool-down passed
    HALF_OPEN --> CLOSED : trial call succeeds
    HALF_OPEN --> OPEN : trial call fails

    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    classDef warn fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    class CLOSED good
    class OPEN bad
    class HALF_OPEN warn
```

Breakers wrap every **synchronous** dependency: Redis, the payment provider, the SageMaker endpoint and internal HTTP calls. Fallbacks: cache miss → read the database; recommendations → a static "popular products" list; payment provider → the order stays `PENDING` and the shopper is asked to retry.

### 2.5 Idempotent consumer wrapper (SQS)

```ts
// Every SQS consumer processes a batch and reports partial failures,
// so one bad message never forces the whole batch to be retried.
async function consume<E>(
  batch: SQSEvent,
  handle: (event: E, meta: { eventId: string }) => Promise<void>,
): Promise<SQSBatchResponse> {
  const failures: { itemIdentifier: string }[] = [];
  for (const record of batch.Records) {
    const envelope = JSON.parse(JSON.parse(record.body).Message);  // SNS → SQS envelope
    try {
      await handle(envelope.data as E, { eventId: envelope.event_id });
    } catch (err) {
      log.warn("consumer_failed", { eventId: envelope.event_id, err });
      failures.push({ itemIdentifier: record.messageId });          // retried; DLQ after 5 receives
    }
  }
  return { batchItemFailures: failures };
}
```

Handlers themselves must be idempotent. They use **conditional writes** ("only if status is X"), **unique keys** (`idempotency_key`, `(post_id, user_id)`) or **natural keys** (feed item SK `created_at#post_id`), so processing the same event twice changes nothing.

---

## 3. Configuration parameters and feature flags

Parameters live in SSM Parameter Store under `/<product>/<env>/<NAME>`. Secrets live in Secrets Manager. Services read them at cold start and refresh every 5 minutes.

### 3.1 Tunables

| Parameter | Product | Default | Meaning |
|---|---|---|---|
| `ID_BLOCK_SIZE` | LinkLite | `1000` | IDs reserved per allocator call |
| `SHORT_CODE_LENGTH` | LinkLite | `7` | Base62 characters per generated code |
| `MAX_URL_LENGTH` | LinkLite | `2048` | Longest accepted destination URL |
| `DEFAULT_REDIRECT_TYPE` | LinkLite | `302` | Redirect status when the owner does not choose |
| `CACHE_TTL_S` | All | `3600` | Base cache TTL for hot keys |
| `CACHE_TTL_JITTER_S` | All | `300` | Random extra TTL (0 to this value) |
| `NEGATIVE_CACHE_TTL_S` | All | `60` | TTL for cached "not found" |
| `CREATE_LIMIT_PER_MIN_USER` | LinkLite | `100` | Token-bucket capacity per signed-in user |
| `CREATE_LIMIT_PER_MIN_IP` | LinkLite | `10` | Token-bucket capacity per anonymous IP |
| `CELEBRITY_THRESHOLD` | PicShare | `100000` | Followers above which an author switches to pull fan-out |
| `CELEBRITY_HYSTERESIS` | PicShare | `90000` | Followers below which a celebrity switches back to push |
| `FEED_PAGE_SIZE` | PicShare | `20` | Posts per feed page |
| `FEED_CACHE_TTL_S` | PicShare | `60` | Assembled feed page cache TTL |
| `FEED_ITEM_TTL_DAYS` | PicShare | `30` | Lifetime of a pushed feed item |
| `FANOUT_BATCH_SIZE` | PicShare | `1000` | Followers read per fan-out page |
| `UPLOAD_URL_TTL_S` | PicShare, ChatPulse | `900` | Validity of a pre-signed upload URL |
| `MAX_UPLOAD_MB` | PicShare | `20` | Largest accepted photo |
| `IMAGE_SIZES` | PicShare | `thumb:150,medium:640,large:1080` | Derived widths in pixels |
| `MAX_MESSAGE_CHARS` | ChatPulse | `4096` | Longest text message |
| `MAX_GROUP_MEMBERS` | ChatPulse | `256` | Largest group conversation |
| `DEDUP_TTL_S` | ChatPulse | `86400` | How long a `client_msg_id` is remembered |
| `WS_KEEPALIVE_S` | ChatPulse | `300` | Client keep-alive interval (idle timeout is 10 min) |
| `PRESENCE_TTL_S` | ChatPulse | `360` | Lifetime of `online:{user_id}` without activity |
| `PENDING_DELIVERY_TTL_DAYS` | ChatPulse | `30` | Lifetime of an undelivered-message record |
| `DELIVERY_CONCURRENCY` | ChatPulse | `25` | Parallel post-to-connection calls per message |
| `RESERVATION_TTL_MIN` | ShopStack | `15` | How long stock is held for an unpaid order |
| `RESERVATION_SWEEP_S` | ShopStack | `60` | How often expired holds are released |
| `OUTBOX_POLL_MS` | ShopStack | `200` | Outbox relay polling interval |
| `OUTBOX_BATCH` | ShopStack | `100` | Rows published per relay cycle |
| `WEBHOOK_TOLERANCE_S` | ShopStack | `300` | Maximum age of a signed webhook |
| `GUEST_CART_TTL_DAYS` | ShopStack | `7` | Guest cart lifetime |
| `MAX_RECEIVE_COUNT` | All | `5` | SQS receives before a message moves to the DLQ |
| `CB_FAILURE_THRESHOLD` | All | `5` | Consecutive failures that open a circuit |
| `CB_OPEN_MS` | All | `30000` | Circuit cool-down before a trial call |
| `HTTP_TIMEOUT_MS` | All | `2000` | Default timeout for synchronous dependencies |
| `RETRY_MAX_ATTEMPTS` | All | `3` | Automatic retry attempts for idempotent calls |
| `RETRY_BASE_MS` | All | `100` | Base delay for exponential back-off |

### 3.2 Feature flags

| Flag | Product | Default (`prod`) | Purpose |
|---|---|---|---|
| `FF_CUSTOM_ALIAS` | LinkLite | on | Allow custom aliases |
| `FF_PERMANENT_REDIRECTS` | LinkLite | off | Allow owners to choose 301 |
| `FF_COMMENTS` | PicShare | on | Comment endpoints |
| `FF_TYPING_INDICATORS` | ChatPulse | on | Relay typing events |
| `FF_GROUP_CHATS` | ChatPulse | on | Allow conversations with more than 2 members |
| `FF_GUEST_CART` | ShopStack | on | Allow carts without sign-in |
| `FF_RECOMMENDATIONS` | ShopStack | off at launch | Call the SageMaker endpoint |

---

## 4. Error model and error codes

### 4.1 Error envelope

Every REST error uses the same JSON shape. WebSocket errors use the same fields in a frame of type `error`.

```json
{
  "error": {
    "code": "ALIAS_TAKEN",
    "message": "The alias 'diwali-sale' is already in use.",
    "request_id": "01JF3Z8Q4M2W7Y5T9K6R1N0B3C"
  }
}
```

### 4.2 Error codes

| HTTP | Code | Product | When |
|---|---|---|---|
| 400 | `VALIDATION_FAILED` | All | Body or query fails schema validation |
| 401 | `UNAUTHENTICATED` | All | Missing, expired or invalid JWT |
| 403 | `FORBIDDEN` | All | Authenticated but not allowed (e.g. not the owner) |
| 404 | `NOT_FOUND` | All | Generic unknown resource |
| 429 | `RATE_LIMITED` | All | Token bucket empty; `Retry-After` header set |
| 500 | `INTERNAL_ERROR` | All | Unexpected failure (logged with `request_id`) |
| 503 | `DEPENDENCY_UNAVAILABLE` | All | Circuit open or a critical dependency is down |
| 422 | `INVALID_URL` | LinkLite | Bad scheme, too long, private host or block-listed |
| 400 | `INVALID_ALIAS` | LinkLite | Alias not 4–30 chars of `[A-Za-z0-9_-]` |
| 409 | `ALIAS_TAKEN` | LinkLite | Alias already exists |
| 404 | `LINK_NOT_FOUND` | LinkLite | Unknown short code |
| 410 | `LINK_EXPIRED` | LinkLite | `expires_at` has passed |
| 410 | `LINK_DISABLED` | LinkLite | Owner disabled the link |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | PicShare | Not JPEG, PNG, HEIC or WebP |
| 413 | `UPLOAD_TOO_LARGE` | PicShare | Above `MAX_UPLOAD_MB` |
| 404 | `UPLOAD_NOT_FOUND` | PicShare | Unknown or expired `upload_id` |
| 409 | `UPLOAD_ALREADY_USED` | PicShare | The upload is already attached to another post |
| 422 | `CAPTION_TOO_LONG` | PicShare | Caption above 2,200 characters |
| 400 | `CANNOT_FOLLOW_SELF` | PicShare | Follow request targets the caller |
| 404 | `POST_NOT_FOUND` | PicShare | Unknown or deleted post |
| WS | `NOT_A_MEMBER` | ChatPulse | Sender is not in the conversation |
| WS | `MESSAGE_TOO_LARGE` | ChatPulse | Body above `MAX_MESSAGE_CHARS` |
| WS | `DUPLICATE_IN_FLIGHT` | ChatPulse | Same `client_msg_id` is still being stored; retry shortly |
| 404 | `CONVERSATION_NOT_FOUND` | ChatPulse | Unknown conversation |
| 422 | `GROUP_TOO_LARGE` | ChatPulse | Above `MAX_GROUP_MEMBERS` |
| 400 | `MISSING_IDEMPOTENCY_KEY` | ShopStack | `POST /v1/orders` without `Idempotency-Key` |
| 422 | `CART_EMPTY` | ShopStack | Order requested with an empty cart |
| 404 | `PRODUCT_NOT_FOUND` | ShopStack | Unknown product or SKU |
| 409 | `INSUFFICIENT_STOCK` | ShopStack | Cart quantity above currently available stock (pre-check) |
| 409 | `ORDER_NOT_CANCELLABLE` | ShopStack | Order already `SHIPPED`, `DELIVERED` or `CANCELLED` |
| 401 | `INVALID_WEBHOOK_SIGNATURE` | ShopStack | Webhook signature or timestamp check failed |

---

## 5. LinkLite

### 5.1 Modules

```text
linklite/
├── src/handlers/   create-link.ts  redirect.ts  get-link.ts  list-links.ts
│                   disable-link.ts  get-stats.ts  click-aggregator.ts
├── src/domain/     link-service.ts  short-code-generator.ts  id-range-allocator.ts
│                   base62.ts  url-validator.ts  link.ts
├── src/ports/      link-repository.ts  link-cache.ts  click-publisher.ts  rate-limiter.ts
├── src/adapters/   dynamo-link-repository.ts  redis-link-cache.ts
│                   sqs-click-publisher.ts  redis-token-bucket.ts
└── test/           unit (in-memory fakes) and integration (DynamoDB Local)
```

### 5.2 Classes

```mermaid
classDiagram
    direction LR
    class CreateLinkHandler {
        -linkService LinkService
        -rateLimiter RateLimiter
        +handle(event) HttpResponse
    }
    class RedirectHandler {
        -linkService LinkService
        -clickPublisher ClickPublisher
        +handle(event) HttpResponse
    }
    class LinkService {
        -repo LinkRepository
        -cache LinkCache
        -codes ShortCodeGenerator
        -validator UrlValidator
        +createLink(req, ownerId) Link
        +resolve(shortCode) Link
        +disable(shortCode, ownerId) void
        +listByOwner(ownerId, cursor, limit) LinkPage
    }
    class ShortCodeGenerator {
        -allocator IdRangeAllocator
        +nextCode() string
        +permute(id) bigint
    }
    class IdRangeAllocator {
        -blockSize bigint
        -cursor bigint
        -blockEnd bigint
        +nextId() bigint
        -reserveBlock() void
    }
    class Base62 {
        +encode(n, width) string
        +decode(code) bigint
    }
    class UrlValidator {
        -blocklist DomainBlocklist
        +validate(rawUrl) string
    }
    class LinkRepository {
        <<interface>>
        +get(shortCode) Link
        +putIfAbsent(link) boolean
        +disable(shortCode, ownerId) void
    }
    class LinkCache {
        <<interface>>
        +get(shortCode) Link
        +set(link, ttlSeconds) void
        +invalidate(shortCode) void
    }
    class ClickPublisher {
        <<interface>>
        +publish(click) void
    }
    class RateLimiter {
        <<interface>>
        +take(subject) RateDecision
    }
    class Link {
        +shortCode string
        +longUrl string
        +ownerId string
        +createdAt string
        +expiresAt number
        +redirectType number
        +isActive boolean
    }
    class DynamoLinkRepository
    class RedisLinkCache
    class SqsClickPublisher
    class RedisTokenBucket

    CreateLinkHandler --> LinkService
    CreateLinkHandler --> RateLimiter
    RedirectHandler --> LinkService
    RedirectHandler --> ClickPublisher
    LinkService --> ShortCodeGenerator
    LinkService --> UrlValidator
    LinkService --> LinkRepository
    LinkService --> LinkCache
    LinkService ..> Link
    ShortCodeGenerator --> IdRangeAllocator
    ShortCodeGenerator ..> Base62
    LinkRepository <|.. DynamoLinkRepository
    LinkCache <|.. RedisLinkCache
    ClickPublisher <|.. SqsClickPublisher
    RateLimiter <|.. RedisTokenBucket
```

### 5.3 Short-code generation: ID ranges, permutation and Base62 (ADR-005)

```ts
const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const BASE = 62n;
const CODE_LENGTH = 7;
const SPACE = BASE ** BigInt(CODE_LENGTH);     // 3,521,614,606,208 possible codes
const MULTIPLIER = 2_654_435_761n;            // odd and not divisible by 31 → coprime with 62^7
const OFFSET = 1_234_567_891n;                // secret-ish constant from Parameter Store

/** Base62-encode n, left-padded with '0' to a fixed width. */
function encode(n: bigint, width = CODE_LENGTH): string {
  let out = "";
  do {
    out = ALPHABET[Number(n % BASE)] + out;
    n /= BASE;
  } while (n > 0n);
  return out.padStart(width, "0");
}

function decode(code: string): bigint {
  let n = 0n;
  for (const ch of code) n = n * BASE + BigInt(ALPHABET.indexOf(ch));
  return n;
}

/**
 * Affine permutation of [0, SPACE): every id maps to exactly one code and back.
 * Because gcd(MULTIPLIER, 62^7) = 1, no two ids can ever share a code.
 * Neighbouring ids (41, 42, 43…) become unrelated-looking codes.
 */
function permute(id: bigint): bigint {
  return (id * MULTIPLIER + OFFSET) % SPACE;
}

class IdRangeAllocator {
  private cursor = 0n;
  private blockEnd = 0n;
  constructor(private ddb: DynamoDBClient, private blockSize = BigInt(ID_BLOCK_SIZE)) {}

  /** One Lambda instance handles one request at a time, so no lock is needed here. */
  async nextId(): Promise<bigint> {
    if (this.cursor >= this.blockEnd) await this.reserveBlock();
    return this.cursor++;
  }

  /** Atomically move the global counter forward by one block (no two instances overlap). */
  private async reserveBlock(): Promise<void> {
    const res = await this.ddb.updateItem({
      TableName: TABLE_ID_RANGES,                         // logical table: id_ranges
      Key: { counter_name: { S: "links" } },
      UpdateExpression: "ADD next_value :size",
      ExpressionAttributeValues: { ":size": { N: this.blockSize.toString() } },
      ReturnValues: "UPDATED_NEW",
    });
    this.blockEnd = BigInt(res.Attributes!.next_value.N!);
    this.cursor = this.blockEnd - this.blockSize;
  }
}

class ShortCodeGenerator {
  constructor(private allocator: IdRangeAllocator) {}
  async nextCode(): Promise<string> {
    return encode(permute(await this.allocator.nextId()));
  }
}
```

> [!NOTE]
> **Plain English:** a central counter hands each server a "book of 1,000 tickets". The server hands out tickets from its own book without asking anyone, and the scramble step makes ticket 42 and ticket 43 look completely unrelated. If a server crashes, the unused tickets in its book are simply skipped. Gaps are harmless.

The permutation makes codes look random; it is **not** encryption. Link privacy never depends on codes being unguessable.

### 5.4 Creating a link

```ts
async createLink(req: CreateLinkRequest, ownerId: string | null): Promise<Link> {
  const longUrl = this.validator.validate(req.long_url);            // throws INVALID_URL
  const base = {
    long_url: longUrl,
    owner_id: ownerId,
    created_at: nowIso(),
    expires_at: req.expires_at ? toEpoch(req.expires_at) : undefined, // DynamoDB TTL attribute
    redirect_type: req.redirect_type === 301 && flags.FF_PERMANENT_REDIRECTS ? 301 : 302,
    is_active: true,
  };

  if (req.custom_alias) {
    if (!flags.FF_CUSTOM_ALIAS) throw new ApiError(400, "VALIDATION_FAILED", "Aliases disabled");
    if (!/^[A-Za-z0-9_-]{4,30}$/.test(req.custom_alias)) throw new ApiError(400, "INVALID_ALIAS");
    const created = await this.repo.putIfAbsent({ ...base, short_code: req.custom_alias });
    if (!created) throw new ApiError(409, "ALIAS_TAKEN");
    return toLink(req.custom_alias, base);
  }

  // Generated codes cannot collide with each other; the retry only guards against
  // a custom alias that happens to occupy a 7-character generated code.
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = await this.codes.nextCode();
    if (await this.repo.putIfAbsent({ ...base, short_code: code })) return toLink(code, base);
  }
  throw new ApiError(500, "INTERNAL_ERROR", "Code generation failed");
}

// DynamoLinkRepository.putIfAbsent → PutItem with
//   ConditionExpression: "attribute_not_exists(short_code)"
//   returns false on ConditionalCheckFailedException
```

### 5.5 URL validation

```ts
validate(raw: string): string {
  if (raw.length > MAX_URL_LENGTH) throw invalid("URL too long");
  let url: URL;
  try { url = new URL(raw); } catch { throw invalid("Not a URL"); }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw invalid("Scheme not allowed");
  if (url.username || url.password) throw invalid("Credentials in URL not allowed");
  if (isPrivateOrReservedHost(url.hostname)) throw invalid("Private address");
  //   localhost, 127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16,
  //   169.254.0.0/16 (cloud metadata), ::1, fc00::/7
  if (url.hostname === SHORT_DOMAIN) throw invalid("Redirect loop");
  if (this.blocklist.contains(registrableDomain(url.hostname))) throw invalid("Blocked domain");
  return url.toString();                                             // normalised form
}
```

### 5.6 Redirect hot path

```ts
async handle(event: ApiGatewayEvent): Promise<HttpResponse> {
  const code = event.pathParameters.short_code;
  const link = await cacheAside(`link:${code}`, () => this.repo.get(code));   // §2.1

  if (!link) return errorPage(404, "LINK_NOT_FOUND");
  if (!link.is_active) return errorPage(410, "LINK_DISABLED");
  if (link.expires_at && link.expires_at <= nowEpoch()) return errorPage(410, "LINK_EXPIRED");

  // Best effort: a click-queue problem must never break or slow the redirect.
  await withTimeout(
    this.clicks.publish({
      short_code: code,
      clicked_at: nowIso(),
      country: event.headers["cloudfront-viewer-country"],
      referrer: event.headers["referer"],
    }),
    50,
  ).catch((err) => log.warn("click_publish_failed", { code, err }));

  return {
    statusCode: link.redirect_type,                                  // 302 by default
    headers: {
      Location: link.long_url,
      "Cache-Control": link.redirect_type === 301 ? "public, max-age=86400" : "no-store",
    },
  };
}
```

When a link is disabled, the service writes to DynamoDB and then **invalidates** `link:{code}`. Expiry needs no invalidation because the expiry check runs on every request, even on a cache hit.

### 5.7 Click aggregation

```ts
async function clickAggregator(batch: SQSEvent): Promise<SQSBatchResponse> {
  // Turn up to 10 events into one update per (short_code, date).
  const groups = groupBy(batch.Records, (r) => {
    const c = JSON.parse(r.body) as ClickEvent;
    return `${c.short_code}|${c.clicked_at.slice(0, 10)}`;
  });
  const failures: string[] = [];
  for (const [key, records] of groups) {
    const [code, date] = key.split("|");
    try {
      await ddb.updateItem({
        TableName: TABLE_LINK_DAILY_STATS,
        Key: { short_code: { S: code }, date: { S: date } },
        UpdateExpression: "ADD clicks :n",                         // countries/referrers maps updated similarly
        ExpressionAttributeValues: { ":n": { N: String(records.length) } },
      });
    } catch {
      failures.push(...records.map((r) => r.messageId));
    }
  }
  return { batchItemFailures: failures.map((id) => ({ itemIdentifier: id })) };
}
```

> [!WARNING]
> `ADD` is not idempotent, so a redelivered batch can over-count by a few clicks. That is acceptable for **analytics**. It would never be acceptable for money or stock, and those paths use conditional writes instead (see §8).

---

## 6. PicShare

### 6.1 Modules (one ECS service each, plus one Lambda)

| Module | Key classes | Exposes |
|---|---|---|
| `user-service` | `UserService`, `UserRepository` (RDS) | `GET /v1/users/{id}` |
| `social-graph-service` | `SocialGraphService`, `FollowRepository` (RDS) | `PUT/DELETE /v1/users/{id}/follow`; internal `followersOf`, `followedCelebrities` |
| `post-service` | `UploadService`, `PostService`, `LikeService`, `CommentService`, `MediaReadyHandler` | `/v1/uploads`, `/v1/posts…`, internal `POST /internal/media-ready` |
| `feed-service` | `FeedService`, `FeedItemRepository`, `FeedCache` | `GET /v1/feed` |
| `fan-out workers` | `FanoutWorker` | SQS consumer of `picshare-feed-fanout` |
| `image-resizer` | Lambda `handler` | S3 `ObjectCreated` on `media-originals` |

### 6.2 Classes

```mermaid
classDiagram
    direction LR
    class UploadService {
        -s3 S3Presigner
        -uploads UploadRepository
        +createUpload(userId, contentType, sizeBytes) UploadTicket
    }
    class PostService {
        -posts PostRepository
        -uploads UploadRepository
        -events EventPublisher
        +createPost(userId, uploadId, caption) Post
        +markMediaReady(uploadId, media) void
        +deletePost(userId, postId) void
        -markReady(postId, media) void
    }
    class LikeService {
        +like(userId, postId) void
        +unlike(userId, postId) void
    }
    class FeedService {
        -feedItems FeedItemRepository
        -posts PostRepository
        -graph SocialGraphClient
        -cache FeedCache
        +getFeed(userId, cursor, limit) FeedPage
        -mergeByTime(lists, limit) FeedItem
    }
    class FanoutWorker {
        -graph SocialGraphClient
        -users UserRepository
        -feedItems FeedItemRepository
        -cache FeedCache
        +handle(postReadyEvent) void
    }
    class SocialGraphService {
        -follows FollowRepository
        -users UserRepository
        +follow(followerId, followeeId) void
        +unfollow(followerId, followeeId) void
        +followersOf(userId, after, limit) IdPage
        +followedCelebrities(userId) string
    }
    class PostRepository {
        <<interface>>
        +put(post) void
        +get(postId) Post
        +batchGet(postIds) Post
        +byAuthor(authorId, before, limit) Post
        +transitionStatus(postId, fromStatus, toStatus, media) boolean
    }
    class FeedItemRepository {
        <<interface>>
        +query(userId, before, limit) FeedItem
        +batchPut(items) void
    }
    class Post {
        +postId string
        +authorId string
        +caption string
        +media MediaKeys
        +status string
        +likeCount number
        +commentCount number
        +createdAt string
    }
    class FeedPage {
        +items Post
        +nextCursor string
    }

    PostService --> PostRepository
    PostService --> UploadService
    FeedService --> FeedItemRepository
    FeedService --> PostRepository
    FeedService --> SocialGraphService
    FanoutWorker --> SocialGraphService
    FanoutWorker --> FeedItemRepository
    LikeService --> PostRepository
    PostRepository ..> Post
    FeedService ..> FeedPage
```

### 6.3 Pre-signed upload

```ts
async createUpload(userId: string, contentType: string, sizeBytes: number): Promise<UploadTicket> {
  if (!["image/jpeg", "image/png", "image/heic", "image/webp"].includes(contentType))
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE");
  if (sizeBytes > MAX_UPLOAD_MB * 1024 * 1024) throw new ApiError(413, "UPLOAD_TOO_LARGE");

  const uploadId = ulid();
  const key = `originals/${userId}/${uploadId}`;
  // A pre-signed POST policy with content-length-range enforces the size limit inside S3 itself.
  const form = await createPresignedPost(s3, {
    Bucket: ORIGINALS_BUCKET,
    Key: key,
    Conditions: [["content-length-range", 1, MAX_UPLOAD_MB * 1024 * 1024],
                 ["eq", "$Content-Type", contentType]],
    Expires: UPLOAD_URL_TTL_S,
  });
  await this.uploads.put({
    upload_id: uploadId, user_id: userId, s3_key: key, content_type: contentType,
    status: "PENDING", expires_at: nowEpoch() + 86_400,                 // TTL cleans abandoned uploads
  });
  return { upload_id: uploadId, upload_url: form.url, fields: form.fields, expires_in: UPLOAD_URL_TTL_S };
}
```

### 6.4 Post creation and "media ready", race-free

The client may create the post **before** or **after** resizing finishes. Both orders must end with exactly one `post.ready` event.

```ts
async createPost(userId: string, uploadId: string, caption: string): Promise<Post> {
  if (caption.length > 2200) throw new ApiError(422, "CAPTION_TOO_LONG");
  const postId = ulid();
  // Atomically claim the upload for this post and create the post in PROCESSING.
  await ddb.transactWriteItems([
    updateUpload(uploadId, "SET post_id = :p",
                 "attribute_not_exists(post_id) AND user_id = :u"),   // UPLOAD_ALREADY_USED on failure
    putPost({ post_id: postId, author_id: userId, caption, status: "PROCESSING",
              like_count: 0, comment_count: 0, created_at: nowIso() }),
  ]);
  await this.events.publish("post.created", { post_id: postId, author_id: userId });
  const upload = await this.uploads.get(uploadId, { consistent: true });
  if (upload.status === "UPLOADED") await this.markReady(postId, upload.media);  // resizing already done
  return { post_id: postId, status: "PROCESSING" };
}

async markMediaReady(uploadId: string, media: MediaKeys): Promise<void> {   // called by image-resizer
  const upload = await this.uploads.update(uploadId,
    "SET #s = :uploaded, media = :m", { returnValues: "ALL_NEW" });
  if (upload.post_id) await this.markReady(upload.post_id, media);         // post already exists
}

private async markReady(postId: string, media: MediaKeys): Promise<void> {
  // Conditional: only the first caller wins, so post.ready is published exactly once.
  const won = await this.posts.transitionStatus(postId, "PROCESSING", "READY", media);
  if (won) {
    const post = await this.posts.get(postId);
    await this.events.publish("post.ready", {
      post_id: postId, author_id: post.author_id, created_at: post.created_at,
    });
  }
}
```

### 6.5 Image resizer (Lambda)

```ts
export async function handler(event: S3Event): Promise<void> {
  for (const record of event.Records) {
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, " "));  // originals/{user}/{upload}
    const [, userId, uploadId] = key.split("/");
    const original = await s3.getObjectBytes(ORIGINALS_BUCKET, key);
    if (!looksLikeImage(original)) {                       // check magic bytes, not the file name
      await postService.markUploadFailed(uploadId);
      continue;
    }
    const media: MediaKeys = {};
    for (const [name, width] of [["thumb", 150], ["medium", 640], ["large", 1080]] as const) {
      const out = await sharp(original)
        .rotate()                                           // respect camera orientation
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 80 })                              // metadata (incl. GPS) is stripped
        .toBuffer();
      const outKey = `derived/${userId}/${uploadId}/${name}.webp`;
      await s3.putObject(DERIVED_BUCKET, outKey, out, {
        ContentType: "image/webp",
        CacheControl: "public, max-age=31536000, immutable", // CDN can cache forever
      });
      media[name] = outKey;
    }
    await postService.markMediaReady(uploadId, media);      // idempotent (see §6.4)
  }
}
```

### 6.6 Fan-out worker (push side of the hybrid feed, ADR-009)

```ts
async handle(evt: PostReadyEvent): Promise<void> {
  const author = await this.users.get(evt.author_id);
  if (author.is_celebrity) return;                           // pull at read time instead

  let cursor = evt.resume_cursor;                            // set when a large fan-out is continued
  const deadline = Date.now() + 60_000;
  do {
    const page = await this.graph.followersOf(evt.author_id, cursor, FANOUT_BATCH_SIZE); // read replica
    const sk = `${evt.created_at}#${evt.post_id}`;           // natural key → retries overwrite, never duplicate
    await this.feedItems.batchPut(page.ids.map((userId) => ({
      user_id: userId, sk, author_id: evt.author_id,
      ttl: nowEpoch() + FEED_ITEM_TTL_DAYS * 86_400,
    })));                                                    // chunks of 25, retrying unprocessed items
    await this.cache.invalidateFirstPages(page.ids);         // feed:{user}:head
    cursor = page.next;

    if (cursor && Date.now() > deadline) {                   // checkpoint long fan-outs
      await fanoutQueue.send({ ...evt, resume_cursor: cursor });
      return;
    }
  } while (cursor);
}
```

`is_celebrity` is maintained by `social-graph-service`. It becomes `true` when `follower_count` rises above `CELEBRITY_THRESHOLD` (100,000) and returns to `false` only below `CELEBRITY_HYSTERESIS` (90,000). The gap stops accounts that hover near the line from flip-flopping.

### 6.7 Feed read (merge of push and pull)

```ts
async getFeed(userId: string, cursor: string | null, limit = FEED_PAGE_SIZE): Promise<FeedPage> {
  const cacheKey = `feed:${userId}:${cursor ?? "head"}`;
  return cacheAside(cacheKey, async () => {
    const before = cursor ? decodeCursor(cursor) : MAX_SORT_KEY;           // "created_at#post_id"

    const [pushed, celebs] = await Promise.all([
      this.feedItems.query(userId, before, limit),                         // fan-out-on-write items
      this.graph.followedCelebrities(userId),                              // cached list of ids
    ]);
    const pulled = await Promise.all(
      celebs.map((c) => this.posts.byAuthor(c, before, limit)),           // GSI author_id-created_at
    );

    const merged = mergeByTime([pushed, ...pulled.map(toFeedItems)], limit) // k-way merge, newest first
      .filter(uniqueBy((i) => i.post_id));                                  // a post may appear in both lists
    const posts = (await this.posts.batchGet(merged.map((i) => i.post_id)))
      .filter((p) => p.status === "READY");                                 // hides deleted posts

    const last = merged[merged.length - 1];
    return {
      items: posts,
      next_cursor: merged.length === limit ? encodeCursor(`${last.created_at}#${last.post_id}`) : null,
    };
  }, FEED_CACHE_TTL_S);
}
```

> [!TIP]
> **Why deleting a post is cheap:** the post is marked `DELETED`, and the feed read filters it out when it hydrates posts. Nobody has to delete millions of feed items. They expire through their 30-day TTL, and the 60-second feed cache means the post disappears from feeds within a minute.

### 6.8 Idempotent likes

```ts
async like(userId: string, postId: string): Promise<void> {
  try {
    await ddb.transactWriteItems([
      putLike({ post_id: postId, user_id: userId, created_at: nowIso() },
              "attribute_not_exists(user_id)"),                 // second tap → condition fails
      updatePost(postId, "ADD like_count :one"),
    ]);
  } catch (err) {
    if (isConditionFailure(err)) return;                        // already liked: success, no change
    throw err;
  }
}
```

---

## 7. ChatPulse

### 7.1 Modules (Lambda functions behind API Gateway)

| Function | Trigger | Key classes |
|---|---|---|
| `ws-authorizer` | `$connect` REQUEST authorizer | `JwtVerifier` (Cognito JWKS, cached) |
| `ws-connect` / `ws-disconnect` | `$connect`, `$disconnect` | `ConnectionRegistry`, `PresenceService` |
| `ws-send` | `sendMessage` route | `MessageService`, `DeliveryService`, `DedupStore` |
| `ws-ack` | `ack` route | `ReceiptService` |
| `ws-typing` | `typing` route | `TypingRelay` (a 5 s Redis key throttles repeats; nothing durable is stored) |
| `rest-api` | REST routes | `ConversationService`, `HistoryService`, `SyncService`, `MediaService` |
| `push-sender` | SQS `chatpulse-offline-push` | `PushNotifier` (SNS mobile push) |

The keep-alive frame the client sends every `WS_KEEPALIVE_S` (300 s) goes to the `$default` route, which uses an API Gateway **mock integration**. The connection stays open, and no Lambda runs for it.

### 7.2 Classes

```mermaid
classDiagram
    direction LR
    class SendMessageHandler {
        -messages MessageService
        -poster ConnectionPoster
        +handle(event) WsResponse
    }
    class MessageService {
        -conversations ConversationRepository
        -messageRepo MessageRepository
        -dedup DedupStore
        -delivery DeliveryService
        +send(senderId, req) SendAck
    }
    class DeliveryService {
        -registry ConnectionRegistry
        -poster ConnectionPoster
        -pending PendingDeliveryRepository
        -offlineQueue OfflinePushQueue
        +deliver(conversation, message) void
    }
    class ConnectionRegistry {
        -table ConnectionsTable
        +register(connectionId, userId) void
        +unregister(connectionId) void
        +connectionsOf(userId) Connection
    }
    class ConnectionPoster {
        +post(connectionId, frame) PostResult
    }
    class DedupStore {
        +claim(senderId, clientMsgId) DedupResult
        +complete(senderId, clientMsgId, messageId) void
        +release(senderId, clientMsgId) void
    }
    class PresenceService {
        +markOnline(userId, connectionId) void
        +markOffline(userId, connectionId) void
        +touch(userId) void
        +isOnline(userId) boolean
    }
    class ReceiptService {
        +ack(userId, messageId, status) void
    }
    class SyncService {
        +sync(userId, since, limit) SyncPage
    }
    class Message {
        +conversationId string
        +messageId string
        +senderId string
        +clientMsgId string
        +body string
        +mediaKey string
        +createdAt string
        +status string
    }

    SendMessageHandler --> MessageService
    SendMessageHandler --> ConnectionPoster
    MessageService --> DedupStore
    MessageService --> DeliveryService
    DeliveryService --> ConnectionRegistry
    DeliveryService --> ConnectionPoster
    ReceiptService --> ConnectionPoster
    SyncService ..> Message
    MessageService ..> Message
    PresenceService ..> ConnectionRegistry
```

### 7.3 Connect and disconnect

```ts
async onConnect(evt: WsEvent): Promise<WsResponse> {
  const userId = evt.requestContext.authorizer.user_id;        // set by ws-authorizer after JWT check
  const connectionId = evt.requestContext.connectionId;
  await this.registry.register(connectionId, userId);           // connections: PK connection_id, ttl 24 h
  await this.presence.markOnline(userId, connectionId);         // SADD online:{user} + EXPIRE PRESENCE_TTL_S
  return { statusCode: 200 };
}

async onDisconnect(evt: WsEvent): Promise<WsResponse> {
  const conn = await this.registry.unregister(evt.requestContext.connectionId);
  if (conn) {
    await this.presence.markOffline(conn.user_id, conn.connection_id);  // SREM; SET lastseen:{user}
  }
  return { statusCode: 200 };
}
```

`$disconnect` is best effort, so stale connections are also cleaned up whenever posting to them returns `410 Gone` (see §7.5). Delivery decisions use the `connections` table, which is the source of truth. Redis presence only drives the "online / last seen" indicator.

### 7.4 Sending a message (store-before-ack, idempotent)

```ts
async send(senderId: string, req: SendMessageRequest): Promise<SendAck> {
  if (!req.body && !req.media_key) throw new WsError("VALIDATION_FAILED");
  if (req.body && req.body.length > MAX_MESSAGE_CHARS) throw new WsError("MESSAGE_TOO_LARGE");

  const conv = await this.conversations.get(req.conversation_id);
  if (!conv) throw new WsError("CONVERSATION_NOT_FOUND");
  if (!conv.member_ids.has(senderId)) throw new WsError("NOT_A_MEMBER");

  // 1. Claim the client_msg_id (SET NX). A retry of a stored message returns the original id.
  const claim = await this.dedup.claim(senderId, req.client_msg_id);
  if (claim.kind === "DUPLICATE") return { message_id: claim.messageId, status: "SENT" };
  if (claim.kind === "IN_FLIGHT") throw new WsError("DUPLICATE_IN_FLIGHT");

  // 2. Store durably BEFORE acknowledging.
  const msg: Message = {
    conversation_id: conv.conversation_id,
    message_id: ulid(),                                         // time-sortable → per-conversation order
    sender_id: senderId,
    client_msg_id: req.client_msg_id,
    body: req.body,
    media_key: req.media_key,
    created_at: nowIso(),
    status: "SENT",
  };
  try {
    await this.messageRepo.put(msg, "attribute_not_exists(message_id)");
    await this.dedup.complete(senderId, req.client_msg_id, msg.message_id);
  } catch (err) {
    await this.dedup.release(senderId, req.client_msg_id);      // allow a clean retry
    throw err;
  }
  await this.conversations.touch(conv.conversation_id, msg.created_at);   // last_message_at
  await this.presence.touch(senderId);

  // 3. Deliver. Failures here never undo the send: recipients can always sync.
  await this.delivery.deliver(conv, msg).catch((err) => log.error("delivery_failed", { err }));
  return { message_id: msg.message_id, status: "SENT" };       // handler posts the ack frame to the sender
}

// DedupStore (Redis):
//   claim    → SET dedup:{sender}:{client_msg_id} "IN_FLIGHT" NX EX DEDUP_TTL_S
//              if not set: GET → "IN_FLIGHT" means IN_FLIGHT, any other value is the stored message_id
//   complete → SET dedup:{sender}:{client_msg_id} {message_id} XX EX DEDUP_TTL_S
//   release  → DEL dedup:{sender}:{client_msg_id}
```

### 7.5 Delivering a message

```ts
async deliver(conv: Conversation, msg: Message): Promise<void> {
  const recipients = [...conv.member_ids].filter((id) => id !== msg.sender_id);

  await mapWithConcurrency(recipients, DELIVERY_CONCURRENCY, async (userId) => {
    // Record "not yet delivered" first. It is removed only when the recipient's app acks,
    // so a message pushed to a socket but never processed is still returned by /v1/sync.
    await this.pending.put({
      recipient_id: userId, message_id: msg.message_id,
      conversation_id: msg.conversation_id,
      ttl: nowEpoch() + PENDING_DELIVERY_TTL_DAYS * 86_400,
    });

    let pushedLive = false;
    for (const conn of await this.registry.connectionsOf(userId)) {   // GSI user_id-index
      const res = await this.poster.post(conn.connection_id, { type: "message", data: msg });
      if (res === "OK") pushedLive = true;
      if (res === "GONE") await this.registry.unregister(conn.connection_id);   // stale connection
    }

    if (!pushedLive) {
      await this.offlineQueue.send({                              // SQS chatpulse-offline-push
        type: "message.undelivered",
        recipient_id: userId,
        conversation_id: msg.conversation_id,
        message_id: msg.message_id,
        sender_id: msg.sender_id,
      });
    }
  });
}
```

### 7.6 Receipts and sync

```ts
async ack(userId: string, messageId: string, conversationId: string, status: "DELIVERED" | "READ") {
  await this.pending.delete(userId, messageId);                   // no longer "undelivered"
  // Status only moves forward: SENT → DELIVERED → READ (conditional update).
  const allowedFrom = status === "DELIVERED" ? ["SENT"] : ["SENT", "DELIVERED"];
  const updated = await this.messageRepo.transitionStatus(conversationId, messageId, allowedFrom, status);
  if (status === "READ") await this.members.setLastRead(userId, conversationId, messageId);
  if (updated) await this.notifySender(updated.sender_id, { type: "receipt", message_id: messageId, status });
}

async sync(userId: string, since: string | null, limit = 100): Promise<SyncPage> {
  const pending = await this.pending.query(userId, { after: since, limit });   // SK = message_id (ULID)
  const messages = await this.messageRepo.batchGet(
    pending.map((p) => ({ conversation_id: p.conversation_id, message_id: p.message_id })));
  return { messages: sortById(messages), next_since: pending.at(-1)?.message_id ?? null };
}
```

For **group** conversations, per-member read state lives in `conversation_members.last_read_message_id`. The message-level `status` reflects the first recipient's ack, and group receipt details come from the members table.

### 7.7 Message status state machine

```mermaid
stateDiagram-v2
    [*] --> SENDING : user taps send
    SENDING --> SENT : server stored message and acked
    SENDING --> SENDING : retry with same client_msg_id
    SENT --> DELIVERED : recipient app acks delivery
    SENT --> READ : read ack arrives first
    DELIVERED --> READ : recipient opens the chat
    READ --> [*]

    note right of SENDING
        Client-side only state.
        The server never stores SENDING.
    end note

    classDef client fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef sent fill:#FDBA74,stroke:#C2410C,stroke-width:2px,color:#431407
    classDef delivered fill:#93C5FD,stroke:#1D4ED8,stroke-width:2px,color:#172554
    classDef read fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    class SENDING client
    class SENT sent
    class DELIVERED delivered
    class READ read
```

---

## 8. ShopStack

### 8.1 Modules

| Service | Key classes | Consumes | Publishes |
|---|---|---|---|
| `catalog-service` | `CatalogService`, `ProductRepository`, `ProductCache` | — | `catalog.product_updated` (EventBridge) |
| `search-service` | `SearchService`, `ProductIndexer` | `catalog.product_updated` | — |
| `cart-service` | `CartService`, `CartRepository` (DynamoDB) | — | — |
| `order-service` | `OrderController`, `OrderService`, `OrderStateMachine`, `OrderEventsConsumer`, `OutboxRelay` | `inventory.*`, `payment.*` (queue `shopstack-order-updates-queue`) | `order.placed`, `order.confirmed`, `order.cancelled` |
| `inventory-service` | `InventoryService`, `ReservationRepository`, `ReservationSweeper`, `OutboxRelay` | `order.placed`, `order.confirmed`, `order.cancelled` | `inventory.reserved`, `inventory.released` |
| `payment-service` | `PaymentService`, `PaymentProvider` (port), `WebhookVerifier`, `OutboxRelay` | `order.placed`, `inventory.reserved`, `order.cancelled` | `payment.succeeded`, `payment.failed` |
| `notification-service` | `NotificationService`, `EmailSender` (SES) | `order.confirmed`, `order.cancelled` | — |
| `recommendation-service` | `RecommendationService` (circuit breaker → SageMaker) | — | — |

Every service that publishes events owns an `outbox` table **in its own schema** and runs its own relay. The pattern is identical everywhere (ADR-015).

### 8.2 Classes

```mermaid
classDiagram
    direction LR
    class OrderController {
        -orders OrderService
        +post(request) HttpResponse
        +get(orderId) HttpResponse
        +cancel(orderId) HttpResponse
    }
    class OrderService {
        -db SqlClient
        -cart CartClient
        -catalog CatalogClient
        -stateMachine OrderStateMachine
        +placeOrder(cmd, idempotencyKey) OrderReceipt
        +cancel(customerId, orderId) Order
        +getOrder(customerId, orderId) Order
    }
    class OrderStateMachine {
        +canTransition(fromStatus, toStatus) boolean
        +transition(tx, orderId, fromStatus, toStatus, reason) boolean
    }
    class OrderEventsConsumer {
        -orders OrderService
        -stateMachine OrderStateMachine
        +onInventoryReserved(evt) void
        +onInventoryReleased(evt) void
        +onPaymentSucceeded(evt) void
        +onPaymentFailed(evt) void
    }
    class OutboxRelay {
        -db SqlClient
        -sns SnsClient
        +runOnce() number
    }
    class InventoryService {
        -db SqlClient
        +reserve(orderId, items) ReservationResult
        +commit(orderId) void
        +release(orderId, reason) void
    }
    class ReservationSweeper {
        +sweepExpired() number
    }
    class PaymentService {
        -db SqlClient
        -provider PaymentProvider
        -verifier WebhookVerifier
        +createPayment(orderPlacedEvt) Payment
        +handleWebhook(rawBody, headers) HttpResponse
        +refundIfPaid(orderId) void
    }
    class PaymentProvider {
        <<interface>>
        +createPayment(amountCents, currency, orderId, idempotencyKey) ProviderPayment
        +refund(providerRef, idempotencyKey) ProviderRefund
        +cancel(providerRef) void
    }
    class WebhookVerifier {
        +verify(rawBody, signatureHeader, timestamp) boolean
    }
    class Order {
        +orderId string
        +customerId string
        +status string
        +totalCents number
        +currency string
        +idempotencyKey string
        +createdAt string
    }

    OrderController --> OrderService
    OrderService --> OrderStateMachine
    OrderEventsConsumer --> OrderStateMachine
    OrderEventsConsumer --> OrderService
    PaymentService --> PaymentProvider
    PaymentService --> WebhookVerifier
    InventoryService ..> ReservationSweeper
    OrderService ..> Order
    OutboxRelay ..> OrderService
```

### 8.3 Placing an order: idempotency plus the transactional outbox (ADR-013, ADR-015)

```ts
async placeOrder(cmd: PlaceOrderCommand, idempotencyKey: string): Promise<OrderReceipt> {
  if (!idempotencyKey) throw new ApiError(400, "MISSING_IDEMPOTENCY_KEY");

  // 1. Same key seen before? Return the original result: never a second order.
  const existing = await this.db.one(
    "SELECT order_id, status FROM orders WHERE idempotency_key = $1", [idempotencyKey]);
  if (existing) return { order_id: existing.order_id, status: existing.status };

  // 2. Build the order from the server-side cart and server-side prices (never client prices).
  const cart = await this.cart.get(cmd.customer_id);
  if (cart.items.length === 0) throw new ApiError(422, "CART_EMPTY");
  const prices = await this.catalog.pricesFor(cart.items.map((i) => i.sku));
  const lines = cart.items.map((i) => ({ sku: i.sku, qty: i.qty, unit_price_cents: prices[i.sku] }));
  const total = lines.reduce((sum, l) => sum + l.qty * l.unit_price_cents, 0);
  const orderId = uuid();

  // 3. One transaction: the order, its lines, its history and the event to publish.
  const created = await this.db.tx(async (tx) => {
    const row = await tx.oneOrNone(
      `INSERT INTO orders (order_id, customer_id, status, total_cents, currency,
                           shipping_address_id, idempotency_key, created_at, updated_at)
       VALUES ($1, $2, 'PENDING', $3, $4, $5, $6, now(), now())
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING order_id`,
      [orderId, cmd.customer_id, total, cart.currency, cmd.shipping_address_id, idempotencyKey]);
    if (!row) return null;                                      // lost a race with a concurrent retry

    await tx.batchInsert("order_items", lines.map((l) => ({ order_id: orderId, ...l })));
    await tx.insert("order_status_history",
      { history_id: uuid(), order_id: orderId, from_status: null, to_status: "PENDING",
        reason: "placed", changed_at: "now()" });
    await tx.insert("outbox", {
      event_id: ulid(), aggregate_type: "order", aggregate_id: orderId,
      event_type: "order.placed",
      payload: { order_id: orderId, customer_id: cmd.customer_id, items: lines,
                 total_cents: total, currency: cart.currency, idempotency_key: idempotencyKey },
      created_at: "now()",
    });
    return row;
  });

  if (!created) {                                               // concurrent duplicate: return the winner
    const winner = await this.db.one(
      "SELECT order_id, status FROM orders WHERE idempotency_key = $1", [idempotencyKey]);
    return { order_id: winner.order_id, status: winner.status };
  }
  return { order_id: orderId, status: "PENDING" };              // controller responds 202 Accepted
}
```

```ts
class OutboxRelay {
  /** Runs every OUTBOX_POLL_MS. Safe to run on several tasks at once (SKIP LOCKED). */
  async runOnce(): Promise<number> {
    return this.db.tx(async (tx) => {
      const rows = await tx.many(
        `SELECT event_id, event_type, payload FROM outbox
          WHERE published_at IS NULL
          ORDER BY created_at
          LIMIT $1
          FOR UPDATE SKIP LOCKED`, [OUTBOX_BATCH]);
      for (const r of rows) {
        await this.sns.publish({
          TopicArn: ORDER_EVENTS_TOPIC_ARN,                     // shopstack-order-events
          Message: JSON.stringify({ event_id: r.event_id, event_type: r.event_type,
                                    occurred_at: nowIso(), data: r.payload }),
          MessageAttributes: { event_type: { DataType: "String", StringValue: r.event_type } },
        });
      }
      await tx.none("UPDATE outbox SET published_at = now() WHERE event_id = ANY($1)",
                    [rows.map((r) => r.event_id)]);
      return rows.length;
    });
  }
}
```

If the relay crashes after publishing but before marking rows as published, those events are published **again**. That is why every consumer de-duplicates by `event_id` or uses conditional writes.

### 8.4 Order state machine

```mermaid
stateDiagram-v2
    [*] --> PENDING : POST /v1/orders accepted
    PENDING --> PAYMENT_PROCESSING : inventory.reserved
    PENDING --> CANCELLED : out of stock or customer cancels
    PAYMENT_PROCESSING --> CONFIRMED : payment.succeeded verified
    PAYMENT_PROCESSING --> PAYMENT_FAILED : payment.failed
    PAYMENT_PROCESSING --> CANCELLED : customer cancels or hold expires
    PAYMENT_FAILED --> PAYMENT_PROCESSING : customer retries payment
    PAYMENT_FAILED --> CANCELLED : hold expires after 15 min
    CONFIRMED --> SHIPPED : carrier picks up
    CONFIRMED --> CANCELLED : cancelled before shipping and refunded
    SHIPPED --> DELIVERED : carrier delivery scan
    DELIVERED --> [*]
    CANCELLED --> [*]

    classDef wait fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef pay fill:#C4B5FD,stroke:#6D28D9,stroke-width:2px,color:#2E1065
    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef move fill:#93C5FD,stroke:#1D4ED8,stroke-width:2px,color:#172554
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    class PENDING wait
    class PAYMENT_PROCESSING pay
    class CONFIRMED,DELIVERED good
    class SHIPPED move
    class PAYMENT_FAILED,CANCELLED bad
```

```ts
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING:            ["PAYMENT_PROCESSING", "CANCELLED"],
  PAYMENT_PROCESSING: ["CONFIRMED", "PAYMENT_FAILED", "CANCELLED"],
  PAYMENT_FAILED:     ["PAYMENT_PROCESSING", "CANCELLED"],
  CONFIRMED:          ["SHIPPED", "CANCELLED"],
  SHIPPED:            ["DELIVERED"],
  DELIVERED:          [],
  CANCELLED:          [],
};

/** Compare-and-set: succeeds only if the order is still in `from`. Returns false if someone else moved it. */
async transition(tx: Tx, orderId: string, from: OrderStatus, to: OrderStatus, reason: string) {
  if (!TRANSITIONS[from].includes(to)) throw new Error(`Illegal transition ${from} -> ${to}`);
  const res = await tx.result(
    "UPDATE orders SET status = $3, updated_at = now() WHERE order_id = $1 AND status = $2",
    [orderId, from, to]);
  if (res.rowCount === 0) return false;
  await tx.insert("order_status_history", { history_id: uuid(), order_id: orderId,
    from_status: from, to_status: to, reason, changed_at: "now()" });
  if (to === "CONFIRMED" || to === "CANCELLED") {
    await tx.insert("outbox", outboxEvent(`order.${to.toLowerCase()}`, orderId, { reason }));
  }
  return true;
}
```

### 8.5 How the order-service reacts to events

| Event received | Order status | Action |
|---|---|---|
| `inventory.reserved` | `PENDING` | → `PAYMENT_PROCESSING` |
| `inventory.released` (reason `OUT_OF_STOCK`) | `PENDING` | → `CANCELLED` (reason `OUT_OF_STOCK`) → `order.cancelled` (payment-service voids or refunds) |
| `inventory.released` (reason `EXPIRED`) | `PAYMENT_PROCESSING` or `PAYMENT_FAILED` | → `CANCELLED` (reason `RESERVATION_EXPIRED`) |
| `payment.succeeded` | `PAYMENT_PROCESSING` or `PAYMENT_FAILED` | → `CONFIRMED` → `order.confirmed` |
| `payment.succeeded` | `PENDING` (reservation result not seen yet) | Throw `NotReadyYet` → message becomes visible again after the visibility timeout and is retried in order |
| `payment.succeeded` | `CANCELLED` | Re-publish `order.cancelled` (reason `PAID_AFTER_CANCEL`) → payment-service refunds |
| `payment.failed` | `PAYMENT_PROCESSING` | → `PAYMENT_FAILED` (customer may retry while the hold lasts) |
| Any event already applied | any | No-op: the compare-and-set update matches zero rows |

### 8.6 Inventory: reserve without overselling (ADR-014)

```ts
async reserve(orderId: string, items: OrderLine[]): Promise<ReservationResult> {
  // Idempotent: if this order already holds stock, just re-announce it.
  const existing = await this.db.manyOrNone(
    "SELECT sku FROM inventory_reservations WHERE order_id = $1 AND status = 'HELD'", [orderId]);
  if (existing.length > 0) return this.announce("inventory.reserved", orderId);

  return this.db.tx(async (tx) => {
    // Lock rows in a fixed order (by SKU) so two orders can never deadlock each other.
    for (const item of [...items].sort((a, b) => a.sku.localeCompare(b.sku))) {
      const res = await tx.result(
        `UPDATE inventory
            SET available_qty = available_qty - $2,
                reserved_qty  = reserved_qty  + $2,
                updated_at    = now()
          WHERE sku = $1 AND available_qty >= $2`,          // the whole "no oversell" rule
        [item.sku, item.qty]);
      if (res.rowCount === 0) {
        throw new OutOfStock(item.sku);                     // rolls back every earlier line
      }
      await tx.insert("inventory_reservations", {
        reservation_id: uuid(), order_id: orderId, sku: item.sku, qty: item.qty,
        status: "HELD", expires_at: `now() + interval '${RESERVATION_TTL_MIN} minutes'`,
      });
    }
    await tx.insert("outbox", outboxEvent("inventory.reserved", orderId, { items }));
    return { status: "RESERVED" };
  }).catch(async (err) => {
    if (!(err instanceof OutOfStock)) throw err;            // real failure → SQS retry → DLQ
    await this.db.insert("outbox",
      outboxEvent("inventory.released", orderId, { reason: "OUT_OF_STOCK", sku: err.sku }));
    return { status: "OUT_OF_STOCK" };
  });
}
```

> [!IMPORTANT]
> The `WHERE available_qty >= $2` condition does the real work. The database checks it and changes the row in **one atomic step**. If two shoppers race for the last unit, one update changes a row and the other changes zero rows. No application-level lock is needed.

| Operation | Trigger | SQL effect | Reservation status |
|---|---|---|---|
| Reserve | `order.placed` | `available -= q`, `reserved += q` | `HELD` (expires in 15 min) |
| Commit | `order.confirmed` | `reserved -= q` (stock leaves the warehouse) | `COMMITTED` |
| Release | `order.cancelled` or sweeper | `available += q`, `reserved -= q` | `RELEASED` |
| Restock | `order.cancelled` after commit, before shipping | `available += q` | `RELEASED` |

```ts
class ReservationSweeper {                                   // runs every RESERVATION_SWEEP_S
  async sweepExpired(): Promise<number> {
    return this.db.tx(async (tx) => {
      const expired = await tx.many(
        `SELECT reservation_id, order_id, sku, qty FROM inventory_reservations
          WHERE status = 'HELD' AND expires_at < now()
          LIMIT 500 FOR UPDATE SKIP LOCKED`);
      for (const r of expired) {
        await tx.none(`UPDATE inventory SET available_qty = available_qty + $2,
                              reserved_qty = reserved_qty - $2, updated_at = now() WHERE sku = $1`,
                      [r.sku, r.qty]);
        await tx.none("UPDATE inventory_reservations SET status = 'RELEASED' WHERE reservation_id = $1",
                      [r.reservation_id]);
      }
      for (const orderId of unique(expired.map((r) => r.order_id))) {
        await tx.insert("outbox", outboxEvent("inventory.released", orderId, { reason: "EXPIRED" }));
      }
      return expired.length;
    });
  }
}
```

**Edge case:** if `order.confirmed` arrives for a reservation the sweeper has already released (a payment that completed in the final seconds), inventory tries to reserve again. If stock is gone, it publishes `inventory.released` (`OUT_OF_STOCK`), and the order is cancelled and refunded automatically.

```mermaid
stateDiagram-v2
    [*] --> HELD : conditional update succeeded
    HELD --> COMMITTED : order.confirmed
    HELD --> RELEASED : order.cancelled or hold expired
    COMMITTED --> RELEASED : cancelled before shipping, stock returned
    COMMITTED --> [*] : shipped
    RELEASED --> [*]

    classDef wait fill:#FCD34D,stroke:#B45309,stroke-width:2px,color:#451A03
    classDef good fill:#BEF264,stroke:#4D7C0F,stroke-width:2px,color:#1A2E05
    classDef bad fill:#FDA4AF,stroke:#BE123C,stroke-width:2px,color:#4C0519
    class HELD wait
    class COMMITTED good
    class RELEASED bad
```

### 8.7 Payments: create, verify the webhook, refund

```ts
async createPayment(evt: OrderPlacedEvent): Promise<void> {
  // Unique idempotency_key → a redelivered order.placed cannot create a second payment row.
  const row = await this.db.oneOrNone(
    `INSERT INTO payments (payment_id, order_id, provider, amount_cents, currency,
                           status, idempotency_key, created_at)
     VALUES ($1, $2, $3, $4, $5, 'INITIATED', $6, now())
     ON CONFLICT (idempotency_key) DO NOTHING RETURNING payment_id`,
    [uuid(), evt.order_id, PROVIDER_NAME, evt.total_cents, evt.currency, evt.idempotency_key]);
  if (!row) return;                                           // already created

  // The provider also de-duplicates on the same key, so a retried HTTP call never charges twice.
  const p = await this.breaker.call(() => this.provider.createPayment(
    evt.total_cents, evt.currency, evt.order_id, evt.idempotency_key));
  await this.db.none("UPDATE payments SET provider_ref = $2 WHERE payment_id = $1",
                     [row.payment_id, p.provider_ref]);
}

async handleWebhook(rawBody: string, headers: Record<string, string>): Promise<HttpResponse> {
  // 1. Verify: HMAC-SHA256 over "timestamp.rawBody" with the secret from Secrets Manager,
  //    constant-time compare, and reject anything older than WEBHOOK_TOLERANCE_S (replay protection).
  if (!this.verifier.verify(rawBody, headers["x-provider-signature"], headers["x-provider-timestamp"]))
    return { statusCode: 401, body: errorBody("INVALID_WEBHOOK_SIGNATURE") };

  const evt = JSON.parse(rawBody) as ProviderEvent;
  const newStatus = evt.type === "payment.succeeded" ? "SUCCEEDED" : "FAILED";

  // 2. Apply once: only an INITIATED payment can change. A duplicate webhook matches zero rows.
  await this.db.tx(async (tx) => {
    const res = await tx.result(
      "UPDATE payments SET status = $2 WHERE provider_ref = $1 AND status = 'INITIATED' RETURNING order_id",
      [evt.provider_ref, newStatus]);
    if (res.rowCount === 0) return;
    await tx.insert("outbox", outboxEvent(
      newStatus === "SUCCEEDED" ? "payment.succeeded" : "payment.failed",
      res.rows[0].order_id, { provider_ref: evt.provider_ref }));
  });

  // 3. Answer fast; all follow-up work happens asynchronously from the outbox.
  return { statusCode: 200, body: "" };
}

async refundIfPaid(orderId: string): Promise<void> {           // on order.cancelled
  const pay = await this.db.oneOrNone("SELECT * FROM payments WHERE order_id = $1", [orderId]);
  if (!pay) return;
  if (pay.status === "INITIATED") return this.provider.cancel(pay.provider_ref);
  if (pay.status === "SUCCEEDED") {
    await this.provider.refund(pay.provider_ref, `refund:${pay.payment_id}`);  // idempotent refund
    await this.db.none("UPDATE payments SET status = 'REFUNDED' WHERE payment_id = $1 AND status = 'SUCCEEDED'",
                       [pay.payment_id]);
  }
}
```

> [!WARNING]
> **Common mistake:** treating "message placed on the payment queue" or "redirected to the payment page" as "paid". An order becomes `CONFIRMED` **only** after a verified, signed webhook moves the payment to `SUCCEEDED`.

### 8.8 Cart and product page notes

| Operation | Implementation detail |
|---|---|
| Add to cart | `PutItem carts {cart_owner_id, sku, qty, price_cents_snapshot, added_at, ttl}`; `ttl` set only for guest carts (7 days) |
| Merge guest cart at sign-in | Query guest items → `TransactWriteItems` into the customer cart (sum quantities) → delete guest items |
| Price changes | Order uses **current** catalog prices; if the total differs from the cart snapshot the client shows the change before confirming |
| Product page | `cacheAside("product:{id}", loadFromRds, CACHE_TTL_S)`; `catalog-service` invalidates on update and publishes `catalog.product_updated` |
| Search index freshness | `ProductIndexer` consumes `catalog.product_updated` from EventBridge and upserts the OpenSearch document (typically within seconds) |
| Recommendations | Circuit breaker around the SageMaker endpoint; fallback to a cached "popular in category" list |

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md): names, numbers and decisions
- [02-hld-high-level-design.md](02-hld-high-level-design.md): the big picture this document refines
- [04-data-architecture-and-erd.md](04-data-architecture-and-erd.md): data models behind these classes
- [05-database-schema-dictionary.md](05-database-schema-dictionary.md): every column and index
- [06-api-specification.md](06-api-specification.md): request and response contracts
- [08-sequence-diagrams.md](08-sequence-diagrams.md): the same flows as step-by-step sequences
- [10-event-driven-and-messaging.md](10-event-driven-and-messaging.md): event catalogue and queue settings
- [17-resilience-and-scaling-patterns.md](17-resilience-and-scaling-patterns.md): patterns used in §2
- [../mvp/linklite/README.md](../mvp/linklite/README.md): the LinkLite MVP implementation
