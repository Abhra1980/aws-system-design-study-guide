# Chapter 25 · Resilience Patterns and Rate Limiting

**Part 4 — Advanced Concepts** · ⏱️ ~11 min read

> [!NOTE]
> **In one line:** In distributed systems something is always failing somewhere, so we use timeouts, smart retries, circuit breakers, bulkheads and fallbacks to stop one failure from spreading — and rate limiting to stop any one client from overwhelming everyone else.

## The big idea

In a system with dozens of services, databases and third-party APIs, failure is not a rare event — it is the **normal background**. A database gets slow for a minute. A payment provider times out. A deployment has a bug. The question is not *"will things fail?"* but *"when one thing fails, does everything else fail with it?"*

Resilience patterns are the seatbelts and circuit breakers of software. They make failures **small, short and contained**.

## Real-life analogy

> [!TIP]
> - **Timeout:** you wait 10 minutes for a friend at a café, then leave — you don't wait all day.
> - **Retry with backoff:** a busy phone line — you call again after 1 minute, then 2, then 4, rather than redialling every second.
> - **Circuit breaker:** the electrical breaker in your home. When a faulty appliance keeps shorting, the breaker trips and cuts power to that circuit so the whole house doesn't catch fire. Later you flip it back on carefully to test.
> - **Bulkhead:** a ship is divided into watertight compartments, so one leak floods only one compartment, not the whole ship.
> - **Graceful degradation:** when the restaurant's tandoor breaks, they still serve everything else on the menu.
> - **Rate limiting:** a theme-park ride lets in a fixed number of people per minute, however long the queue.

## How it works

### 1. Timeouts — never wait forever

Every network call needs a **timeout**. Without one, a slow dependency makes your threads or Lambda invocations pile up, waiting, until *you* run out of capacity too. That is how a slow database turns into a site-wide outage — a **cascading failure**. Set timeouts based on the dependency's normal latency (for example, a few times its p99), not on "infinity".

### 2. Retries with exponential backoff and jitter

Many failures are **transient** (a brief network blip, a throttle). Retrying helps — but retrying *badly* (instantly, forever, all clients at once) turns a small problem into a self-inflicted attack.

| Attempt | Exponential delay (base 100 ms, ×2) | With "full jitter" (random between 0 and the delay) |
|---|---|---|
| 1st retry | 100 ms | 0–100 ms |
| 2nd retry | 200 ms | 0–200 ms |
| 3rd retry | 400 ms | 0–400 ms |
| 4th retry | 800 ms | 0–800 ms |
| 5th retry | 1,600 ms (cap at 5 s) | 0–1,600 ms → then give up |

Rules: retry only **idempotent** operations (or use an idempotency key, as ShopStack's payments do), limit the number of attempts, and add **jitter** so thousands of clients do not retry in lock-step. The AWS SDKs already do this for AWS API calls.

### 3. Circuit breaker — stop calling a broken service

```mermaid
stateDiagram-v2
    [*] --> CLOSED
    CLOSED --> CLOSED : calls succeed
    CLOSED --> OPEN : failures exceed threshold (e.g. 50 percent of last 20 calls)
    OPEN --> OPEN : calls fail fast, fallback used
    OPEN --> HALF_OPEN : cool-down timer ends (e.g. 30 s)
    HALF_OPEN --> CLOSED : trial calls succeed
    HALF_OPEN --> OPEN : a trial call fails
    classDef ok fill:#BEF264,stroke:#4D7C0F,color:#1A2E05
    classDef broken fill:#FDA4AF,stroke:#BE123C,color:#4C0519
    classDef testing fill:#FCD34D,stroke:#B45309,color:#451A03
    class CLOSED ok
    class OPEN broken
    class HALF_OPEN testing
```

- **Closed** (normal): requests flow through; failures are counted.
- **Open** (tripped): requests **fail immediately** without calling the sick service — giving it room to recover and keeping our own threads free. A fallback answer is used.
- **Half-open** (testing): after a cool-down, a few trial requests go through. Success → close the circuit. Failure → open again.

Example: ShopStack's `recommendation-service` wraps its SageMaker calls in a circuit breaker. When the endpoint struggles, the breaker opens and the product page shows cached bestsellers instead of waiting.

### 4. Bulkheads — contain the damage

```mermaid
flowchart TB
    Req["Incoming requests"]
    subgraph NoBulk["❌ One shared pool"]
        Pool1["100 worker threads<br/>shared by all calls"]
        Slow1["Slow SageMaker calls<br/>grab all 100 threads"]
        Down1["Checkout also stalls 💥"]
        Pool1 --> Slow1 --> Down1
    end
    subgraph Bulk["✅ Separate pools (bulkheads)"]
        PoolA["Checkout pool<br/>60 threads"]
        PoolB["Recommendations pool<br/>20 threads"]
        PoolC["Search pool<br/>20 threads"]
        OkA["Checkout keeps working ✅"]
        SlowB["Only recommendations<br/>are affected"]
        PoolA --> OkA
        PoolB --> SlowB
    end
    Req --> Pool1
    Req --> PoolA
    Req --> PoolB
    Req --> PoolC
    class Req client
    class Pool1,Slow1,Down1 bad
    class PoolA,PoolC,OkA good
    class PoolB,SlowB cache
    style NoBulk fill:#FFF1F2,stroke:#BE123C,stroke-width:2px
    style Bulk fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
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

Bulkheads can be thread pools, connection pools, separate ECS services, separate SQS queues, or **reserved Lambda concurrency** per function (ChatPulse reserves concurrency for `sendMessage` so a burst of `typing` events cannot starve it).

### 5. Graceful degradation and dead-letter queues

- **Graceful degradation:** when a non-critical feature breaks, return a simpler answer instead of an error — cached bestsellers instead of personalised picks, last known feed instead of a fresh one, approximate click counts instead of exact.
- **Dead-letter queues (DLQs):** a message that keeps failing (a "poison message") is moved aside after a set number of attempts (`maxReceiveCount = 5` in this package), so it stops blocking the queue. An alarm fires; engineers fix the bug and **replay** it.
- **Load shedding:** when truly overloaded, reject low-priority work early (e.g. analytics) to protect high-priority work (e.g. checkout).

### 6. Rate limiting — fair use for everyone

Rate limiting caps how many requests a client may send in a period — for example **100 requests per minute per user**. Over the limit, the server answers **`429 Too Many Requests`** with a `Retry-After` header. It protects back-ends from overload, abuse and runaway scripts, and keeps one noisy customer from hurting everyone else.

**Token bucket** — the most popular algorithm (API Gateway throttling uses it):

```mermaid
flowchart LR
    Refill["Refill:<br/>tokens added at a steady rate<br/>(e.g. 100 per minute)"]
    Bucket["🪣 Bucket<br/>capacity 100 tokens<br/>(the allowed burst)"]
    Req["Request arrives"]
    Check{"Token available?"}
    Allow["Take 1 token<br/>✅ allow"]
    Deny["❌ 429 Too Many Requests<br/>Retry-After"]
    Refill --> Bucket
    Req --> Check
    Bucket --> Check
    Check -->|"yes"| Allow
    Check -->|"no"| Deny
    class Refill messaging
    class Bucket cache
    class Req client
    class Check network
    class Allow good
    class Deny bad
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

| Algorithm | How it works | Pros | Cons |
|---|---|---|---|
| **Token bucket** | Tokens refill steadily; each request spends one; bucket size = allowed burst | Allows short bursts, smooth average; cheap | Two numbers to tune (rate and burst) |
| **Leaky bucket** | Requests join a queue that drains at a fixed rate | Perfectly smooth output | Bursts wait or are dropped; adds latency |
| **Fixed window counter** | Count requests per calendar minute; reset at :00 | Simplest | **Boundary burst:** 100 at 12:00:59 + 100 at 12:01:00 = 200 in 2 seconds |
| **Sliding window** (log or counter) | Count over the *last* 60 s, not the calendar minute | Accurate, no boundary burst | Log version stores timestamps (memory); counter version is an estimate |

**Sliding window counter in numbers:** limit 100/min. Last minute had 80 requests; this minute has 30 so far, and we are 25 % into it. Estimated count = 30 + 80 × 0.75 = **90** → allowed. Ten more and the user hits the limit.

## On AWS

| Pattern | AWS building blocks |
|---|---|
| Timeouts and retries | AWS SDK retry modes (`standard`, `adaptive`) with backoff and jitter; client timeouts in code |
| Circuit breaker / bulkhead | In code (resilience libraries), separate ECS services, **reserved concurrency** for Lambda, separate SQS queues |
| DLQ | SQS redrive policy (`maxReceiveCount`), Lambda on-failure destinations, SNS subscription DLQs |
| Health and self-healing | ALB/NLB health checks, Auto Scaling replacement, ECS service restarts, Route 53 health checks |
| Rate limiting | **API Gateway throttling** and **usage plans** (token bucket per API key), **AWS WAF rate-based rules** (per IP over a rolling window), app-level counters in **ElastiCache for Redis** |
| Chaos testing | **AWS Fault Injection Service** to rehearse failures safely |

## Worked example

LinkLite protects its create-link API in three layers:
1. **WAF rate-based rule** blocks any single IP that sends an abnormal burst — stops crude bots at the edge.
2. **API Gateway usage plan**: each API key gets a token bucket (say 10 requests/s with a burst of 50).
3. **Application check in Redis**: signed-in free users may create **100 links per day** (a sliding-window counter keyed by `owner_id`).

Note that API Gateway throttling is a best-effort protection, not a precise billing meter, which is why the per-user business limit lives in the application.

## Common mistakes

> [!WARNING]
> - **No timeouts** — one slow dependency silently exhausts every thread.
> - **Immediate, unlimited retries** — a "retry storm" that keeps a struggling service down.
> - **Retrying non-idempotent operations** (like "charge card") without an idempotency key → duplicates.
> - **Retries at every layer** — 3 retries × 3 layers = 27 calls for one user click.
> - **No DLQ** — poison messages block queues or vanish silently.
> - **Rate limits only at the edge** — internal callers and per-user business limits also need protection.

## 🎯 Interview tip

For any dependency in your diagram, say: *"Calls have a timeout, retries are capped with exponential backoff and jitter, there's a circuit breaker with a fallback, and failed async messages go to a DLQ with an alarm."* For rate limiting, name the **algorithm** (token bucket), the **key** (user or API key), the **store** (Redis or API Gateway) and the **response** (`429` + `Retry-After`).

## Key takeaways

> [!IMPORTANT]
> - Failure is normal; resilience patterns keep it **small and contained**.
> - **Timeouts** + **capped retries with exponential backoff and jitter** (only for idempotent work).
> - **Circuit breakers** fail fast and recover gently; **bulkheads** isolate resources; **graceful degradation** keeps core features alive; **DLQs** catch poison messages.
> - **Rate limiting** (token bucket, leaky bucket, fixed or sliding window) protects back-ends and keeps usage fair; answer `429`.
> - On AWS: API Gateway throttling, WAF rate-based rules, SQS DLQs, reserved Lambda concurrency, AWS SDK retries.

## Quick check

1. What is the purpose of the HALF_OPEN state in a circuit breaker?
2. Why add jitter to exponential backoff?
3. What weakness of the fixed window counter does a sliding window fix?

<details><summary>Answer</summary>

1. To **test carefully** whether the failing service has recovered by letting a few trial requests through, before fully closing the circuit.
2. So that many clients that failed at the same moment don't all retry at exactly the same moments, which would create synchronised spikes.
3. The **boundary burst** — with fixed windows, a client can send a full quota at the end of one window and another full quota at the start of the next.

</details>

---
[← Previous: Caching Strategies in Depth](24-caching-strategies.md) · [Contents](README.md) · [Next: Disaster Recovery →](26-disaster-recovery.md)
