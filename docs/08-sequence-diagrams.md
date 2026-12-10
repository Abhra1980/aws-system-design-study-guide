# Sequence Diagrams — the 9 Critical Flows

> **Version:** 1.0 · **Last updated:** December 2026 · **Status:** Baseline
> Part of the [AWS System Design documentation package](00-index.md) · Single source of truth: [_canonical-reference.md](_canonical-reference.md)

A sequence diagram reads like a comic strip: each vertical line is a participant, each arrow is a message, and **time flows downwards**. Where the [data flow diagrams](07-data-flow-diagrams.md) show *where data goes*, these show *who talks to whom, in what order, and what happens when something fails*.

Colour key for participant groups: 🟨 client · 🟪 edge · 🟧 compute · 🟩 data · 🩷 messaging · ⬛ external. Shaded bands mark the phases of each flow. Solid arrows are synchronous calls; arrows with an open head (`-)`) are asynchronous messages.

---

## Table of contents

| # | Flow | Product |
|---|---|---|
| 1 | [Create a short link](#1-linklite--create-a-short-link) | LinkLite |
| 2 | [Redirect with cache hit or miss, plus async click event](#2-linklite--redirect-cache-hit-vs-miss-and-click-analytics) | LinkLite |
| 3 | [Upload via pre-signed URL and image processing](#3-picshare--upload-via-pre-signed-url-and-image-processing) | PicShare |
| 4 | [Publish a post with hybrid fan-out](#4-picshare--publish-a-post-with-hybrid-fan-out) | PicShare |
| 5 | [Read the home feed](#5-picshare--read-the-home-feed) | PicShare |
| 6 | [Connect and send to an online recipient](#6-chatpulse--connect-and-send-to-an-online-recipient) | ChatPulse |
| 7 | [Offline recipient, push and sync](#7-chatpulse--offline-recipient-push-notification-and-sync) | ChatPulse |
| 8 | [Place an order — happy path to CONFIRMED](#8-shopstack--place-an-order-happy-path) | ShopStack |
| 9 | [Duplicate request, payment failure and cancellation](#9-shopstack--duplicate-request-payment-failure-and-cancellation) | ShopStack |

---

## 1. LinkLite — create a short link

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant U as Link creator app
    end
    box rgb(237,233,254) Edge
        participant CF as CloudFront and WAF
        participant GW as API Gateway
    end
    box rgb(255,237,213) Compute
        participant FN as create-link Lambda
    end
    box rgb(220,252,231) Data
        participant IR as DynamoDB id_ranges
        participant LK as DynamoDB links
        participant RC as ElastiCache Redis
    end

    rect rgb(237,233,254)
        U->>CF: POST /v1/links with long_url and Bearer token
        CF->>GW: Forward after WAF rate and bot rules
        GW->>GW: Verify JWT, throttle, validate body schema
        GW->>FN: Invoke with claims and body
    end
    rect rgb(255,237,213)
        FN->>FN: Check URL format, scheme, private hosts and block list
        opt Local block of ids used up
            FN->>IR: UpdateItem ADD next_value 1000
            IR-->>FN: New range, for example 418253000 to 418253999
        end
        FN->>FN: Take next id, permute, Base62 encode to 7 chars
    end
    rect rgb(220,252,231)
        FN->>LK: PutItem if attribute_not_exists short_code
        alt Stored
            LK-->>FN: OK
            FN->>RC: SET link code with TTL 24h plus jitter
            FN-->>GW: 201 with short_code and short_url
            GW-->>U: 201 Created https://lnk.example/aZ3kQ9x
        else Custom alias already taken
            LK-->>FN: ConditionalCheckFailed
            FN-->>GW: 409 ALIAS_TAKEN
            GW-->>U: 409 ALIAS_TAKEN
        end
    end
```

**What's happening, step by step**

1. The request passes the edge: CloudFront terminates TLS, WAF drops abusive traffic, API Gateway checks the token and the body shape — the Lambda never sees malformed or anonymous requests.
2. The function validates the destination (only `http`/`https`, no private IPs like `10.x` or `169.254.x`, not on the malicious-URL list).
3. It takes the next number from its **pre-reserved block of 1,000 IDs** — a database round-trip is needed only once per 1,000 links.
4. The number is scrambled by a reversible permutation (so codes are not guessable in sequence) and Base62-encoded into 7 characters.
5. A conditional `PutItem` guarantees no two links ever share a code. The cache is primed so the very first click is fast.

**Failure notes:** a Lambda instance that dies with unused IDs simply wastes them (harmless — 3.5 trillion codes exist). If DynamoDB throttles, the SDK retries with exponential backoff; an `Idempotency-Key` makes the client's own retry safe.

---

## 2. LinkLite — redirect (cache hit vs miss) and click analytics

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant V as Visitor browser
    end
    box rgb(237,233,254) Edge
        participant CF as CloudFront
        participant GW as API Gateway
    end
    box rgb(255,237,213) Compute
        participant RD as redirect Lambda
        participant AG as click-aggregator Lambda
    end
    box rgb(220,252,231) Data
        participant RC as ElastiCache Redis
        participant LK as DynamoDB links
        participant ST as DynamoDB link_daily_stats
    end
    box rgb(252,231,243) Messaging
        participant Q as SQS linklite-click-events
    end

    V->>CF: GET https://lnk.example/aZ3kQ9x
    alt Permanent 301 link already cached at the edge
        CF-->>V: 301 from edge cache, origin not called
    else Not cached at the edge
        CF->>GW: Forward request
        GW->>RD: Invoke with short_code
        RD->>RC: GET link aZ3kQ9x
        alt Cache hit, about 95 percent of requests
            RC-->>RD: long_url and redirect_type
        else Cache miss
            RC-->>RD: nil
            RD->>LK: GetItem short_code aZ3kQ9x
            LK-->>RD: Item with long_url, is_active, expires_at
            RD->>RD: Check active and not expired
            RD->>RC: SET with TTL 24h plus or minus 10 percent
        end
        par Respond to the visitor
            RD-->>GW: 302 Location long_url
            GW-->>CF: 302
            CF-->>V: 302 Found, browser follows Location
        and Record the click without waiting
            RD-)Q: SendMessage link.clicked with code, time, country, referrer
        end
    end

    rect rgb(252,231,243)
        Note over Q,ST: Background, seconds later
        Q-)AG: Batch of up to 10 click events
        AG->>AG: Sum clicks per code and day
        AG->>ST: UpdateItem ADD clicks n per code and day
        AG-->>Q: Delete processed messages
    end
```

**What's happening, step by step**

1. Permanent (`301`) links can be answered by CloudFront without touching AWS Lambda at all.
2. Otherwise the redirect function asks Redis first. A hit takes under a millisecond.
3. On a miss it reads DynamoDB, checks the link is still active, and stores the answer in Redis with a slightly randomised TTL (jitter) so popular keys do not all expire together.
4. The visitor gets the `302` immediately; **in parallel** a click event is dropped into SQS.
5. The aggregator reads clicks in batches and writes one counter update per code per day — protecting the stats table from a viral link's write storm.

**Failure notes:** if Redis is down, redirects fall back to DynamoDB (slower, still correct — graceful degradation). If SQS is briefly unavailable, the click is dropped and counted in a CloudWatch metric; the redirect never fails because of analytics. Unknown codes return `404` and are negatively cached for 5 minutes; expired links return `410`.

---

## 3. PicShare — upload via pre-signed URL and image processing

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant M as PicShare app
    end
    box rgb(255,237,213) Compute
        participant PSV as post-service on ECS
        participant RZ as image-resizer Lambda
    end
    box rgb(220,252,231) Data and storage
        participant UP as DynamoDB uploads
        participant PO as DynamoDB posts
        participant S3O as S3 originals
        participant S3D as S3 derived
    end
    box rgb(252,231,243) Messaging
        participant SNS as SNS picshare-post-events
    end

    rect rgb(255,237,213)
        M->>PSV: POST /v1/uploads content_type image/jpeg, size 2.3 MB
        PSV->>UP: PutItem upload_id, status PENDING, TTL 24h
        PSV->>PSV: Sign POST policy pinning key, type and max size
        PSV-->>M: 201 upload_id, upload_url, fields, expires_in 900
    end
    rect rgb(220,252,231)
        M->>S3O: POST photo bytes directly to S3
        S3O-->>M: 204 No Content
        S3O-)RZ: ObjectCreated event
    end
    par Image processing in the background
        RZ->>S3O: GetObject original
        RZ->>RZ: Verify real file type, strip GPS metadata
        RZ->>RZ: Resize to 150, 640 and 1080 px WebP
        RZ->>S3D: PutObject thumb, medium, large
        RZ->>UP: UpdateItem status UPLOADED, media keys, return post_id
    and Member writes a caption and shares
        M->>PSV: POST /v1/posts upload_id and caption
        PSV->>S3O: HeadObject to confirm the file exists
        PSV->>PO: TransactWrite post PROCESSING and claim upload post_id
        PSV-)SNS: Publish post.created
        PSV-->>M: 202 post_id, status PROCESSING
    end
    rect rgb(254,243,199)
        alt Resizer finished second, it sees post_id on the upload
            RZ->>PO: UpdateItem status READY if PROCESSING
            RZ-)SNS: Publish post.ready
        else Post created second, it sees media on the upload
            PSV->>PO: UpdateItem status READY if PROCESSING
            PSV-)SNS: Publish post.ready
        end
    end
```

**What's happening, step by step**

1. The app asks for permission to upload; the service records a ticket and returns a **pre-signed POST** that only allows *this* file name, *this* content type and *at most* 20 MB, valid for 15 minutes.
2. The photo goes **directly from the phone to S3** — our servers never carry the heavy bytes.
3. S3 fires an event; the resizer double-checks the file really is an image (not just named `.jpg`), removes location metadata for privacy, and produces three sizes.
4. Meanwhile the member types a caption and shares. Whichever finishes second — resizer or post creation — flips the post to `READY` and publishes `post.ready`. The conditional update makes sure this happens exactly once.

**Failure notes:** an upload that is never used expires through TTL and an S3 lifecycle rule. A corrupt file marks the upload rejected and the post `FAILED`; the app shows "upload failed, try again". Resizer errors retry twice, then land in the resize DLQ with an alarm. `HeadObject` failing returns `409 UPLOAD_NOT_COMPLETE`.

---

## 4. PicShare — publish a post with hybrid fan-out

```mermaid
sequenceDiagram
    autonumber
    box rgb(252,231,243) Messaging
        participant SNS as SNS picshare-post-events
        participant FQ as SQS picshare-feed-fanout
        participant NQ as SQS picshare-notifications
    end
    box rgb(255,237,213) Compute
        participant FW as fan-out worker on ECS
        participant SG as social-graph-service
    end
    box rgb(220,252,231) Data
        participant RR as RDS read replica
        participant FI as DynamoDB feed_items
        participant RC as ElastiCache Redis
    end

    SNS-)FQ: post.ready for post P by author A
    SNS-)NQ: post.ready, for mention and follower notifications
    FQ-)FW: Receive message
    FW->>SG: Is author A a celebrity
    SG->>RR: SELECT is_celebrity, follower_count FROM users
    RR-->>SG: is_celebrity and follower_count
    SG-->>FW: Answer
    alt Normal author, 100000 followers or fewer
        rect rgb(220,252,231)
            loop Each page of 1000 followers
                FW->>RR: SELECT follower_id FROM follows WHERE followee_id is A
                RR-->>FW: Up to 1000 follower ids
                FW->>FI: BatchWriteItem feed entries, 25 per call
                FW->>RC: Delete cached first feed page of those followers
            end
        end
        FW-->>FQ: Delete message, fan-out complete
    else Celebrity author, above 100000 followers
        rect rgb(254,243,199)
            Note over FW,FI: No push. Followers pull this author's posts when they read their feed.
            FW-->>FQ: Delete message, nothing to write
        end
    end
```

**What's happening, step by step**

1. `post.ready` is published once and SNS copies it into two queues — feed fan-out and notifications — so each concern scales and fails independently.
2. The fan-out worker asks whether the author is a celebrity (`is_celebrity`, set above 100,000 followers).
3. **Normal authors:** the worker reads followers page by page from a read replica and writes one small `feed_items` entry per follower (`push`, fan-out on write). Feed reads later become a single cheap query.
4. **Celebrities:** writing 2 million feed entries for one photo would take minutes and cost a lot, so nothing is pushed. Their posts are merged in at read time (`pull`, fan-out on read) — see flow 5.

**Failure notes:** the worker checkpoints its page cursor in the message attributes; if it crashes mid-way, SQS redelivers and it resumes — duplicate `feed_items` writes are harmless because the item key (`user_id`, `created_at#post_id`) is the same. After 5 failed receives the message goes to the DLQ.

---

## 5. PicShare — read the home feed

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant M as PicShare app
    end
    box rgb(237,233,254) Edge
        participant ALB as CloudFront and ALB
    end
    box rgb(255,237,213) Compute
        participant FS as feed-service on ECS
    end
    box rgb(220,252,231) Data
        participant RC as ElastiCache Redis
        participant FI as DynamoDB feed_items
        participant PO as DynamoDB posts and likes
        participant RR as RDS read replica
    end

    M->>ALB: GET /v1/feed?limit=20
    ALB->>FS: Forward with verified user U
    FS->>RC: GET first feed page of U
    alt Cached page younger than 60 s
        RC-->>FS: Page JSON
    else Cache miss
        par Pushed entries
            FS->>FI: Query user_id U, newest first, limit 20
            FI-->>FS: Post ids from followed normal authors
        and Followed celebrities
            FS->>RC: SMEMBERS celebrities followed by U
            RC-->>FS: Celebrity author ids, refreshed hourly from RDS
            FS->>PO: Query GSI author_id-created_at-index, last 7 days, limit 20 each
            PO-->>FS: Recent celebrity post ids
        end
        FS->>FS: Merge both lists by created_at, keep newest 20
        FS->>PO: BatchGetItem posts and viewer likes
        PO-->>FS: Post details and viewer_has_liked
        FS->>RR: Author profiles, usually served from cache
        FS->>FS: Drop DELETED or not READY posts, build next_cursor
        FS->>RC: SET page with TTL 60 s
    end
    FS-->>ALB: 200 items and next_cursor
    ALB-->>M: Feed page, images load from img.picshare.example
```

**What's happening, step by step**

1. The first page of a feed is cached for 60 seconds — a user refreshing repeatedly costs almost nothing.
2. On a miss, two lookups run **in parallel**: the pushed entries (one query) and the recent posts of the few celebrities this user follows.
3. The two lists are merged by time, the newest 20 kept, then full post details and "have I liked this?" flags are fetched in one batch.
4. Deleted posts are filtered out at read time, so deleting a post never requires touching millions of feeds.

**Failure notes:** if the celebrity lookup times out (150 ms budget), the feed is returned with pushed entries only and a metric is recorded — a slightly incomplete feed beats an error page. Images are served by CloudFront, so the API response stays small.

---

## 6. ChatPulse — connect and send to an online recipient

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Clients
        participant A as Alice app
        participant B as Bob app, already connected
    end
    box rgb(237,233,254) Edge
        participant WS as API Gateway WebSocket API
    end
    box rgb(255,237,213) Compute
        participant AU as authorizer Lambda
        participant CN as connect Lambda
        participant SM as sendMessage Lambda
        participant AK as ack Lambda
    end
    box rgb(220,252,231) Data
        participant CO as DynamoDB connections
        participant MS as DynamoDB messages
        participant CM as DynamoDB conversation_members
    end

    rect rgb(237,233,254)
        A->>WS: Upgrade wss://ws.chatpulse.example?token=JWT
        WS->>AU: Authorize $connect
        AU-->>WS: Allow, principal is Alice
        WS->>CN: $connect with connection_id cA
        CN->>CO: PutItem cA for Alice, TTL 24h
        WS-->>A: 101 Switching Protocols
    end
    rect rgb(255,237,213)
        A->>WS: sendMessage conversation C, client_msg_id k1, body Hi Bob
        WS->>SM: Route sendMessage
        SM->>CM: Is Alice a member of C, cached
        SM->>MS: TransactWrite message m1 and de-dupe marker for k1
        MS-->>SM: OK
        SM->>WS: PostToConnection cA message.ack m1 SENT
        WS-->>A: message.ack, one tick
        SM->>CO: Query user_id-index for Bob
        CO-->>SM: Connection cB
        SM->>WS: PostToConnection cB message.new m1
        WS-->>B: message.new m1
    end
    rect rgb(220,252,231)
        B->>WS: ack m1 DELIVERED
        WS->>AK: Route ack
        AK->>MS: UpdateItem m1 status DELIVERED
        AK->>WS: PostToConnection cA message.status DELIVERED
        WS-->>A: Two ticks
        B->>WS: ack m1 READ, when Bob opens the chat
        WS->>AK: Route ack
        AK->>CM: UpdateItem last_read_message_id m1 for Bob
        AK->>WS: PostToConnection cA message.status READ
        WS-->>A: Two blue ticks
    end
```

**What's happening, step by step**

1. Alice opens a WebSocket; the authorizer validates her token **once**, at connect time. The connection id is stored so other Lambdas can find her later.
2. Her message is written to DynamoDB **before** anyone is told about it. Only then does she get the `SENT` acknowledgement (one tick).
3. The function finds Bob's live connections (he may have a phone and a laptop) and pushes the message to each through API Gateway's `@connections` API.
4. Bob's app acknowledges `DELIVERED` and later `READ`; each acknowledgement is relayed to Alice as ticks.

**Failure notes:** if Alice's app sees no `message.ack` within 5 s it resends with the **same** `client_msg_id`; the de-duplication marker turns that into a re-ack of `m1`, never a second message. If posting to Bob returns `410 Gone`, his stale connection is deleted and flow 7 takes over.

---

## 7. ChatPulse — offline recipient, push notification and sync

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Clients
        participant A as Alice app
        participant B as Bob phone, offline
    end
    box rgb(237,233,254) Edge
        participant WS as API Gateway WebSocket and REST
    end
    box rgb(255,237,213) Compute
        participant SM as sendMessage Lambda
        participant PS as push-sender Lambda
        participant SY as sync Lambda
    end
    box rgb(220,252,231) Data
        participant CO as DynamoDB connections
        participant MS as DynamoDB messages
        participant PD as DynamoDB pending_deliveries
    end
    box rgb(252,231,243) Messaging
        participant Q as SQS chatpulse-offline-push
    end
    box rgb(243,244,246) External
        participant PN as SNS mobile push to APNs or FCM
    end

    rect rgb(255,237,213)
        A->>WS: sendMessage conversation C, client_msg_id k2
        WS->>SM: Route sendMessage
        SM->>MS: TransactWrite message m2 and de-dupe marker
        SM->>WS: message.ack m2 SENT to Alice
        SM->>CO: Query user_id-index for Bob
        alt No connections
            CO-->>SM: Empty
        else Stale connection found
            CO-->>SM: Connection cB
            SM->>WS: PostToConnection cB
            WS-->>SM: 410 Gone
            SM->>CO: DeleteItem cB
        end
        SM->>PD: PutItem recipient Bob, message m2, TTL 30 days
        SM-)Q: SendMessage message.undelivered for Bob
    end
    rect rgb(252,231,243)
        Q-)PS: Receive push job
        PS->>PS: Skip if conversation muted, collapse bursts per chat
        PS->>PN: Publish to Bob device endpoint
        PN-)B: Notification, New message from Alice
    end
    rect rgb(220,252,231)
        B->>WS: Reconnect WebSocket with fresh token
        B->>WS: GET /v1/sync?since=last stored message id
        WS->>SY: Invoke for Bob
        SY->>PD: Query recipient Bob, message_id after since
        PD-->>SY: m2 and any others
        SY->>MS: BatchGetItem message bodies
        SY-->>B: 200 messages, has_more false
        B->>WS: ack m2 DELIVERED
        Note over WS,PD: The ack Lambda deletes m2 from pending_deliveries and tells Alice DELIVERED if she is online
    end
```

**What's happening, step by step**

1. Alice's message is stored and acknowledged exactly as in flow 6 — the sender's experience does not depend on whether Bob is online.
2. Finding no live connection (or a dead one), the function records a **pending delivery** and enqueues a push job.
3. The push sender respects mute settings, collapses rapid messages from the same chat into one notification, and sends it through SNS mobile push to Apple or Google.
4. When Bob opens the app it reconnects and calls `/v1/sync`, receiving everything he missed in order. His acknowledgements clear the pending list.

**Failure notes:** push delivery is best-effort (phones can be off for days) — correctness comes from `pending_deliveries`, not from the notification. Pending items expire after 30 days, but the messages themselves remain in history. Push jobs that fail 5 times go to the DLQ.

---

## 8. ShopStack — place an order (happy path)

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant S as Shopper app
    end
    box rgb(255,237,213) Services on ECS
        participant OS as order-service
        participant RL as outbox relay
        participant IS as inventory-service
        participant PY as payment-service
        participant NS as notification-service
    end
    box rgb(220,252,231) Data
        participant ODB as RDS orders schema
        participant IDB as RDS inventory schema
        participant PDB as RDS payments schema
    end
    box rgb(252,231,243) Messaging
        participant T as SNS shopstack-order-events
    end
    box rgb(243,244,246) External
        participant PP as Payment provider
    end

    rect rgb(254,243,199)
        S->>OS: POST /v1/orders with Idempotency-Key ck1
        OS->>OS: Validate address, re-price cart, compare expected total
        OS->>ODB: BEGIN, insert order PENDING, items, history, outbox order.placed, COMMIT
        OS-->>S: 202 order_id O, status PENDING
    end
    rect rgb(252,231,243)
        RL->>ODB: Select unpublished outbox rows
        RL->>T: Publish order.placed
        RL->>ODB: Set published_at
        T-)IS: order.placed via inventory queue
        T-)PY: order.placed via payment queue
        T-)NS: order.placed via notification queue
    end
    rect rgb(220,252,231)
        IS->>IDB: UPDATE inventory reserve qty WHERE available_qty is enough
        IDB-->>IS: 1 row updated per sku
        IS->>IDB: Insert reservation HELD, expires in 15 min, plus outbox inventory.reserved
        PY->>PDB: Insert payment attempt 1 INITIATED, key ck1-a1
        PY->>PP: Create payment intent with Idempotency-Key ck1-a1
        PP-->>PY: Intent created, no money moved yet
    end
    rect rgb(255,237,213)
        IS-)T: inventory.reserved via outbox relay
        T-)OS: inventory.reserved
        OS->>ODB: PENDING to PAYMENT_PROCESSING
        T-)PY: inventory.reserved
        PY->>PP: Confirm charge with payment token, key ck1-a1
        PP-->>PY: Processing
        PP->>PY: Webhook payment.succeeded, signed
        PY->>PY: Verify HMAC and timestamp, de-dupe event id, check amount
        PY->>PDB: Attempt 1 SUCCEEDED, outbox payment.succeeded
        PY-->>PP: 200 received
    end
    rect rgb(220,252,231)
        PY-)T: payment.succeeded via outbox relay
        T-)OS: payment.succeeded
        OS->>ODB: PAYMENT_PROCESSING to CONFIRMED, history, outbox order.confirmed
        OS-)T: order.confirmed via outbox relay
        T-)IS: order.confirmed
        IS->>IDB: Reservation COMMITTED, reserved_qty reduced
        T-)NS: order.confirmed
        NS-)S: Confirmation email and push
    end
    S->>OS: GET /v1/orders/O
    OS-->>S: 200 status CONFIRMED
```

**What's happening, step by step**

1. The order and its `order.placed` event are saved in **one database transaction** (transactional outbox). Either both exist or neither does.
2. The shopper gets `202 Accepted` at once — "we've got your order" — rather than waiting for payment.
3. The relay publishes the event; SNS copies it to each interested queue.
4. Inventory **holds** the stock with one atomic statement that can never push stock below zero. Payment prepares an intent but moves no money.
5. Only after stock is held does payment-service ask the provider to charge, reusing the same idempotency key so a retried call can never charge twice.
6. The provider's **signed webhook** — not the browser, not a redirect — is the proof of payment. Then the order becomes `CONFIRMED`, the hold is committed, and the customer is notified.

**Failure notes:** every consumer is idempotent (events can arrive twice). The relay may publish an event twice if it crashes after publishing but before marking `published_at` — consumers de-duplicate on `event_id`. A stuck-order monitor alarms if any order stays `PENDING` or `PAYMENT_PROCESSING` longer than 20 minutes.

---

## 9. ShopStack — duplicate request, payment failure and cancellation

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant S as Shopper app
    end
    box rgb(255,237,213) Services on ECS
        participant OS as order-service
        participant IS as inventory-service
        participant SW as reservation sweeper
        participant PY as payment-service
        participant NS as notification-service
    end
    box rgb(220,252,231) Data
        participant ODB as RDS orders schema
        participant IDB as RDS inventory schema
        participant PDB as RDS payments schema
    end
    box rgb(243,244,246) External
        participant PP as Payment provider
    end

    rect rgb(254,243,199)
        Note over S,OS: Phone loses signal after tapping Place order, the app retries
        S->>OS: POST /v1/orders, Idempotency-Key ck2, same body
        OS->>ODB: Insert order, unique key ck2 already exists
        ODB-->>OS: Existing order O2 and request hash
        OS->>OS: Request hash matches
        OS-->>S: 202 same order O2, Idempotent-Replayed true
    end
    rect rgb(255,237,213)
        Note over PY,PP: Stock for O2 is HELD and payment-service sends the charge
        PY->>PP: Confirm charge, key ck2-a1
        PP--xPY: No response within 10 s
        PY->>PP: Retry after backoff with the SAME key ck2-a1
        PP-->>PY: Declined, insufficient funds, no double charge possible
        PY->>PDB: Attempt 1 FAILED, failure_code card_declined
        PY-)OS: payment.failed via outbox and SNS
        OS->>ODB: PAYMENT_PROCESSING to PAYMENT_FAILED
        OS-)NS: Ask customer to update payment method
        NS-)S: Payment failed, please retry within 15 min
    end
    rect rgb(252,231,243)
        Note over SW,IDB: Customer does not retry, the hold expires
        SW->>IDB: Find HELD reservations past expires_at
        SW->>IDB: Reservation RELEASED, return qty to available_qty
        SW-)OS: inventory.released via outbox and SNS
        OS->>ODB: PAYMENT_FAILED to CANCELLED, reason payment_timeout
        OS-)NS: order.cancelled
        NS-)S: Order cancelled, no money was taken
    end
```

**What's happening, step by step**

1. **Duplicate request:** the retried `POST` carries the same `Idempotency-Key`. The unique constraint finds the existing order, the request hash matches, and the original `202` is replayed — one order, not two.
2. **Timeout:** the provider does not answer in time. Payment-service retries with **exactly the same idempotency key**, so even if the first call secretly succeeded, the provider returns that same result instead of charging again.
3. **Decline:** the attempt is recorded `FAILED`, the order moves to `PAYMENT_FAILED`, and the customer is asked to try another payment method. (If they do within 15 minutes, a new attempt `ck2-a2` moves the order back to `PAYMENT_PROCESSING`.)
4. **Expiry:** the sweeper finds the stale hold, returns the units to `available_qty`, and the order is cancelled with a clear reason.

**Failure notes:** body mismatch with a reused key returns `422 IDEMPOTENCY_KEY_REUSED`; a retry while the first request is still running returns `409 REQUEST_IN_PROGRESS`. If the provider's success webhook arrives *after* cancellation, payment-service issues an automatic refund and alerts operations — money is never kept for a cancelled order.

---

## Related documents

- [_canonical-reference.md](_canonical-reference.md) — participants, tables, queues and states used here
- [06-api-specification.md](06-api-specification.md) — exact request and response bodies
- [07-data-flow-diagrams.md](07-data-flow-diagrams.md) — the same flows as data movement
- [10-event-driven-and-messaging.md](10-event-driven-and-messaging.md) — SNS/SQS topology, DLQs and idempotent consumers
- [17-resilience-and-scaling-patterns.md](17-resilience-and-scaling-patterns.md) — retries, backoff, circuit breakers and graceful degradation
