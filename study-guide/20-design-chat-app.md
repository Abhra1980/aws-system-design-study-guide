# Chapter 20 · Design 3 — ChatPulse, a Real-Time Chat App

**Part 3 — Designing Real Systems** · ⏱️ ~16 min read

> [!NOTE]
> **In one line:** ChatPulse keeps an always-open WebSocket line to every online phone so messages arrive almost instantly, stores every message durably before confirming it, and parks messages for offline users until they come back.

> [!TIP]
> **Real-life analogy:** Ordinary web requests are like **sending letters** — every exchange needs a new envelope, and the server can never write to you first. A **WebSocket** is like a **phone call that stays connected**: once the line is open, either side can talk at any moment. When your friend's phone is switched off, the message goes to **voicemail** (stored for later) and they get a **missed-call notification** (push notification) so they know to check.

## 1. Requirements

### Functional

1. One-to-one and group conversations.
2. Messages appear on the recipient's screen almost instantly when they are online.
3. Messages sent to offline users are delivered when they reconnect, plus a push notification.
4. Message status ticks: **sent → delivered → read**.
5. Typing indicators and online/last-seen presence.
6. Photos, videos and documents as attachments.

### Non-functional

| Quality | Target (from the canonical reference) |
|---|---|
| Online delivery latency | p95 ≤ **500 ms** |
| Lost acknowledged messages | **0** — once the sender sees "sent", the message is safe |
| WebSocket connect success | **99.95 %** |
| Ordering | Messages in a conversation shown in a consistent order |
| Duplicates | Never shown twice, even when the network retries |
| Disaster recovery | Warm standby, RTO ≤ 15 min, RPO ≤ 1 min |

## 2. Back-of-envelope estimates

| What | Calculation | Result |
|---|---|---|
| Messages per second (average) | 500,000,000 ÷ 86,400 | **≈ 5,800 /s** |
| Messages per second (peak) | given | **≈ 25,000 /s** |
| Concurrent connections | given | **3,000,000** |
| Heartbeats (one per minute per connection) | 3,000,000 ÷ 60 | **≈ 50,000 /s** — presence alone is a big workload |
| Storage per day | 500 M × ~0.5 KB (text + metadata) | **≈ 250 GB/day** (≈ 90 TB/year) |
| DynamoDB writes at peak | 25,000 messages + ~30 % offline "pending" rows | **≈ 32,500 writes/s** |
| A 100-member group message | 1 write + 99 deliveries | fan-out multiplies delivery work |

**What the numbers tell us:** we are not serving web pages — we are keeping **millions of open connections** and moving **tens of thousands of small messages per second**. We need a connection layer that scales to millions of sockets, a write-optimised message store, and cheap ephemeral storage for presence (heartbeats must not hit the main database).

## 3. Why not plain HTTP?

```mermaid
flowchart LR
    subgraph Polling["❌ Short polling"]
        P1["App: any new messages?"]
        P2["Server: no"]
        P3["App (2 s later): any new?"]
        P4["Server: no … no … yes"]
        P1 --> P2 --> P3 --> P4
    end
    subgraph Socket["✅ WebSocket"]
        W1["App opens one connection"]
        W2["Line stays open"]
        W3["Server pushes the message<br/>the moment it arrives"]
        W1 --> W2 --> W3
    end
    class P1,P2,P3,P4 bad
    class W1,W2,W3 good
    style Polling fill:#FFF1F2,stroke:#BE123C,stroke-width:2px
    style Socket fill:#F7FEE7,stroke:#4D7C0F,stroke-width:2px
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

Polling wastes millions of empty requests and still adds seconds of delay. A **WebSocket** starts as a normal HTTPS request, then "upgrades" into a long-lived, two-way connection. Each message is a tiny frame on an already-open line.

## 4. High-level architecture

```mermaid
flowchart TB
    Alice["📱 Alice"]
    Bob["📱 Bob"]
    subgraph Edge["Edge"]
        WsApi["API Gateway WebSocket API<br/>wss://ws.chatpulse.example"]
        RestApi["API Gateway HTTP API<br/>api.chatpulse.example/v1"]
        Cdn["CloudFront<br/>media"]
    end
    subgraph Fns["Lambda handlers"]
        Conn["$connect /<br/>$disconnect"]
        Send["sendMessage"]
        Ack["ack / typing"]
        Sync["sync, history,<br/>conversations"]
    end
    Cognito["Cognito<br/>JWT check"]
    subgraph Stores["Data"]
        Conns[("DynamoDB<br/>connections")]
        Convs[("DynamoDB<br/>conversations")]
        Msgs[("DynamoDB<br/>messages")]
        Pend[("DynamoDB<br/>pending_deliveries")]
        Presence[("ElastiCache Redis<br/>presence, typing")]
        Media["S3<br/>media"]
    end
    subgraph Offline["Offline delivery"]
        Queue["SQS<br/>chatpulse-offline-push"] --> Pusher["push-sender<br/>Lambda"] --> Push["SNS<br/>mobile push"] --> Apns["Apple / Google<br/>push services"]
    end
    Alice <-->|"WebSocket"| WsApi
    Bob <-->|"WebSocket"| WsApi
    Alice -->|"HTTPS"| RestApi
    WsApi --> Conn
    WsApi --> Send
    WsApi --> Ack
    RestApi --> Sync
    Conn --> Cognito
    Conn --> Conns
    Send --> Convs
    Send --> Msgs
    Send --> Pend
    Send -.->|"recipient online:<br/>@connections POST"| WsApi
    Send -->|"recipient offline"| Queue
    Ack --> Presence
    Sync --> Pend
    Sync --> Msgs
    Cdn --> Media
    class Alice,Bob client
    class WsApi,RestApi,Cdn edge
    class Conn,Send,Ack,Sync,Pusher compute
    class Conns,Msgs,Pend,Convs data
    class Presence cache
    class Media storage
    class Queue,Push messaging
    class Apns external
    class Cognito security
    style Edge fill:#FAF5FF,stroke:#7C3AED,stroke-width:2px
    style Fns fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
    style Stores fill:#F0FDF4,stroke:#15803D,stroke-width:2px,stroke-dasharray:6 4
    style Offline fill:#FDF2F8,stroke:#BE185D,stroke-width:2px,stroke-dasharray:6 4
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

**Why API Gateway WebSocket APIs (ADR-012)?** AWS holds the millions of open sockets for us. Each socket gets a `connection_id`; any Lambda can send a message to any connected user simply by calling the `@connections` management API with that ID. That neatly solves the hardest chat problem — *"Bob is connected to some other server; how do I reach him?"* — without us running a single server.

**Photos and files** never travel through the socket. The app asks the HTTP API for a pre-signed S3 URL, uploads straight to S3, then sends a normal message that carries only the `media_key`. Friends download the file through CloudFront.

## 5. Deep dive A — sending and delivering a message

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Clients
        participant A as Alice app
        participant B as Bob app
    end
    box rgb(237,233,254) Edge
        participant W as WebSocket API
    end
    box rgb(255,237,213) Compute
        participant S as sendMessage Lambda
    end
    box rgb(220,252,231) Data
        participant M as messages table
        participant C as connections table
        participant P as pending_deliveries
    end
    box rgb(252,231,243) Messaging
        participant Q as SQS offline push
    end
    A->>W: sendMessage conversation_id, client_msg_id, body
    W->>S: Invoke route sendMessage
    S->>M: Seen this client_msg_id before?
    alt Duplicate retry
        M-->>S: Yes, existing message_id
        S-->>A: Ack again with the same message_id
    else New message
        S->>M: Put message, new ULID message_id
        S-->>A: Ack message_id, status SENT (one tick)
        S->>C: Query user_id-index for Bob
        alt Bob is online
            C-->>S: connection_id of Bob
            S->>W: POST @connections for Bob
            W-->>B: New message frame
            B->>W: ack message_id DELIVERED
            W-->>A: Status update DELIVERED (two ticks)
        else Bob is offline or connection is stale
            C-->>S: none, or POST returns 410 Gone
            S->>P: Put pending row for Bob, TTL 30 days
            S-)Q: message.undelivered
            Note over Q: push-sender Lambda then SNS mobile push to Bob
        end
    end
```

Key points, in plain words:

1. **Store first, then acknowledge.** The sender sees "sent" only *after* the message is safely in DynamoDB. That is how we promise zero lost acknowledged messages.
2. **Idempotency.** Every message carries a `client_msg_id` created on the phone. If a weak network makes the phone resend, the server recognises the ID and replies with the original `message_id` instead of storing a copy.
3. **Stale connections.** If Bob's phone dropped off without saying goodbye, the `@connections` call fails with `410 Gone`. We delete that connection row and treat Bob as offline.
4. **Group chats** repeat the online/offline step for each member; very large groups hand the fan-out to SQS workers so the sender's request stays fast.

## 6. Deep dive B — coming back online

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant B as Bob app
    end
    box rgb(237,233,254) Edge
        participant W as WebSocket API
        participant R as REST API
    end
    box rgb(255,237,213) Compute
        participant L as Lambda handlers
    end
    box rgb(220,252,231) Data
        participant C as connections
        participant P as pending_deliveries
        participant M as messages
    end
    B->>W: Connect with JWT
    W->>L: $connect
    L->>C: Put connection_id to Bob, TTL 24h
    L-->>B: Connected
    B->>R: GET /v1/sync since last message_id
    R->>L: sync handler
    L->>P: Query PK recipient_id Bob
    P-->>L: 12 pending message_ids
    L->>M: BatchGet the 12 messages
    L-->>B: 12 messages in order
    B->>W: ack DELIVERED for each
    W->>L: ack handler
    L->>P: Delete delivered pending rows
```

The order matters: **register the connection first, then sync**. Any message sent during the sync is pushed live, and anything already pending comes through the sync — so nothing slips through the gap. Bob's app de-duplicates by `message_id` in case the same message arrives both ways.

## 7. Deep dive C — ticks, ordering and duplicates

```mermaid
stateDiagram-v2
    [*] --> SENDING : user taps send
    SENDING --> SENT : server stored it and acked
    SENDING --> SENDING : network retry with same client_msg_id
    SENT --> DELIVERED : recipient device acked
    DELIVERED --> READ : recipient opened the chat
    READ --> [*]
    classDef pending fill:#FCD34D,stroke:#B45309,color:#451A03
    classDef done fill:#BEF264,stroke:#4D7C0F,color:#1A2E05
    classDef stored fill:#86EFAC,stroke:#15803D,color:#052E16
    class SENDING pending
    class SENT stored
    class DELIVERED stored
    class READ done
```

| Concern | ChatPulse's approach |
|---|---|
| **Ordering** | Server assigns a **ULID** `message_id` — a unique ID whose first part is a timestamp, so sorting by ID sorts by time. Messages are stored under the conversation (`PK conversation_id`, `SK message_id`) and read back in order. Server clocks differ by a few milliseconds at most; for chat that is "good enough". Strict ordering would need a per-conversation counter — more write contention, so we do not pay for it. |
| **Delivery guarantee** | **At-least-once**: we may deliver twice, never zero times. |
| **Duplicates** | Server dedupes on `client_msg_id`; client dedupes on `message_id`. |
| **Presence** | Heartbeats update a Redis key with a 60–90 s TTL. Key exists → online; expired → "last seen". Typing indicators go straight through and are **never stored**. |
| **Media** | Pre-signed upload to S3; the message carries only `media_key`; recipients download through CloudFront. |

## 8. Data model

```mermaid
erDiagram
    CONVERSATIONS ||--o{ CONVERSATION_MEMBERS : "has"
    CONVERSATIONS ||--o{ MESSAGES : "contains"
    MESSAGES ||--o{ PENDING_DELIVERIES : "awaits"
    CONNECTIONS {
        string connection_id PK
        string user_id "GSI user_id-index"
        string connected_at
        number ttl "24 hours"
    }
    CONVERSATIONS {
        string conversation_id PK
        string type "DIRECT or GROUP"
        string title
        set member_ids
        string last_message_at
    }
    CONVERSATION_MEMBERS {
        string user_id PK
        string conversation_id PK "sort key"
        string last_read_message_id
        boolean muted
    }
    MESSAGES {
        string conversation_id PK
        string message_id PK "ULID sort key"
        string sender_id
        string client_msg_id
        string body
        string media_key
        string status
    }
    PENDING_DELIVERIES {
        string recipient_id PK
        string message_id PK "sort key"
        string conversation_id
        number ttl "30 days"
    }
```

## 9. Scaling beyond the managed WebSocket service

At very large scale (beyond roughly a million concurrent connections per region), cost per connection-minute and service quotas may push us to run our own connection layer — the documented alternative in ADR-012:

```mermaid
flowchart LR
    Phones["📱 Millions of phones"]
    Nlb["NLB<br/>long-lived TCP/TLS"]
    subgraph Fleet["ECS Fargate WebSocket gateway fleet"]
        G1["gateway-1<br/>holds Alice"]
        G2["gateway-2<br/>holds Bob"]
        G3["gateway-N"]
    end
    Registry[("Redis<br/>user to gateway registry<br/>+ pub/sub channels")]
    Svc["message-service"]
    Ddb[("DynamoDB<br/>messages")]
    Phones --> Nlb
    Nlb --> G1
    Nlb --> G2
    Nlb --> G3
    G1 -->|"Alice sends"| Svc --> Ddb
    Svc -->|"where is Bob?"| Registry
    Registry -->|"publish to gateway-2 channel"| G2
    G2 -->|"push frame"| Phones
    class Phones client
    class Nlb network
    class G1,G2,G3,Svc compute
    class Registry cache
    class Ddb data
    style Fleet fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,stroke-dasharray:6 4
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

Each gateway records "user → my node" in Redis and subscribes to its own pub/sub channel. To reach Bob, the message service looks up Bob's gateway and publishes to that channel. This is exactly the job API Gateway does for us in the managed design — now we own it.

## 10. Scaling and failure scenarios

| What happens if… | Effect | How the design copes |
|---|---|---|
| Recipient is offline | No live delivery | `pending_deliveries` + push notification; sync on reconnect |
| Phone loses signal mid-send | Retry | Same `client_msg_id` → no duplicate stored |
| A stale `connection_id` | `410 Gone` on send | Delete connection row, fall back to offline path |
| Lambda throttled during a spike | Slower sends | Reserved concurrency for `sendMessage`; client retries with backoff |
| Redis (presence) is down | "Online" dots may be wrong | Presence is cosmetic; message delivery does not depend on it |
| Hot group (10,000 members) | Sender would wait for 10,000 deliveries | Hand group fan-out to SQS workers in batches |
| Mumbai region down | Brief disconnect, reconnect elsewhere | **Warm standby** in Singapore with DynamoDB global tables; Route 53 failover; RTO ≤ 15 min, RPO ≤ 1 min |

## 11. Trade-offs we accepted

- **Managed WebSockets** trade some per-connection cost and quota limits for zero servers to run.
- **At-least-once + de-duplication** is far simpler and cheaper than exactly-once delivery.
- **Time-based ordering** (ULID) instead of strict sequence numbers — tiny chance of two near-simultaneous messages swapping, in exchange for no write hot-spot.
- **Presence is best-effort** — stored only in Redis with TTLs, never in the main database.
- **Message retention** — DynamoDB holds recent history; very old messages can be exported to S3 to control storage costs.

## 🎯 Interview tip

Structure your answer around **three paths**: *online delivery*, *offline delivery* and *reconnect sync*. Then volunteer the three classic follow-ups before you are asked: **ordering** (ULID per conversation), **duplicates** (`client_msg_id` + client de-dupe) and **routing across servers** (managed `@connections`, or a Redis registry + pub/sub if you run your own fleet).

## Key takeaways

> [!IMPORTANT]
> - **WebSockets** keep a two-way line open, so the server can push messages instantly.
> - **API Gateway WebSocket API + Lambda + DynamoDB** gives a serverless chat backend; `@connections` reaches any user by `connection_id`.
> - **Store before you acknowledge** — that is how "sent" means "safe".
> - Offline users get **`pending_deliveries` + push notifications**, and pull the rest with `GET /v1/sync` after reconnecting.
> - Handle **ordering** (ULID), **duplicates** (`client_msg_id`) and **presence** (Redis TTL) explicitly.

## Quick check

1. Why does the server write the message to DynamoDB *before* sending the "sent" acknowledgement?
2. Bob's phone was in airplane mode for two hours. How does he receive the 12 messages he missed?
3. The same message arrives at the server twice because of a network retry. How do we avoid storing it twice?

<details><summary>Answer</summary>

1. If the server crashed after acknowledging but before storing, the message would be lost even though Alice saw "sent". Storing first guarantees an acknowledged message is durable.
2. They were saved in `pending_deliveries` (and a push notification was sent). When Bob reconnects, his app registers the connection, calls `GET /v1/sync`, receives the 12 messages, acks them, and the pending rows are deleted.
3. Each message carries a `client_msg_id` generated on the phone. The server checks it and, if already seen, returns the original `message_id` instead of creating a new message.

</details>

---
[← Previous: Design 2 — PicShare, a Photo-Sharing App](19-design-photo-sharing-app.md) · [Contents](README.md) · [Next: Design 4 — ShopStack, an E-commerce Platform →](21-design-ecommerce.md)
