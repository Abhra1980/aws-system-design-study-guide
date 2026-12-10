# Chapter 13 · Content Delivery with CloudFront

**Part 2 — The AWS Toolbox** · ⏱️ ~8 min read

> [!NOTE]
> **In one line:** A CDN keeps copies of your files in data centres close to your users, so a visitor in New York gets images from New York instead of waiting for them to travel from Mumbai — and Amazon CloudFront is AWS's CDN.

## The big idea

Suppose PicShare's servers live in **Mumbai** (`ap-south-1`). A user in the **United States** opens the app. Every image, script and stylesheet must cross oceans, through many network hops, and back again. Even at the speed of light in fibre, a single round trip can take a couple of hundred milliseconds, and a web page needs many round trips. The page feels sluggish no matter how fast the servers are. That waiting is **latency**, and distance is its biggest cause.

A **CDN (Content Delivery Network)** solves this by keeping **cached copies** of content in many **edge locations** around the world. The first visitor in a city fetches a file from your server (the **origin**); the CDN stores it; every later visitor nearby gets it from the local edge in a few milliseconds.

CDNs are best known for **static content** — images, videos, CSS, JavaScript, fonts, downloads — but they also speed up **dynamic** traffic (APIs) by keeping fast, warm connections from the edge to your origin over AWS's private backbone network.

## Real-life analogy

> [!TIP]
> **A popular book in every branch library.** If the only copy of a bestseller sits in the central library, everyone in the city travels across town and waits in line. A smart library system puts copies in every neighbourhood branch. The first reader in a branch might wait while a copy is sent over, but after that everyone nearby borrows it locally. The central library (your origin) is also far less crowded.

## How it works

```mermaid
flowchart LR
    subgraph Users["Users around the world"]
        direction TB
        Ny["User in New York"]
        Ldn["User in London"]
        Syd["User in Sydney"]
    end
    subgraph Edges["CloudFront edge locations"]
        direction TB
        E1["Edge: New York<br/>cached copy"]
        E2["Edge: London<br/>cached copy"]
        E3["Edge: Sydney<br/>cached copy"]
    end
    Ny -->|"few ms"| E1
    Ldn -->|"few ms"| E2
    Syd -->|"few ms"| E3
    E1 -.->|"only on cache miss"| Origin["Origin in Mumbai<br/>S3 bucket or ALB"]
    E2 -.->|"only on cache miss"| Origin
    E3 -.->|"only on cache miss"| Origin
    class Ny,Ldn,Syd client
    class E1,E2,E3 edge
    class Origin storage
    style Users fill:#FFFBEB,stroke:#B45309,stroke-width:2px
    style Edges fill:#F5F3FF,stroke:#6D28D9,stroke-width:2px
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

Here is the life of one image request:

```mermaid
sequenceDiagram
    autonumber
    box rgb(254,243,199) Client
        participant A as User A in New York
        participant B as User B in New York
    end
    box rgb(237,233,254) Edge
        participant E as CloudFront edge
    end
    box rgb(204,251,241) Origin
        participant S as S3 bucket in Mumbai
    end
    rect rgb(254,226,226)
        A->>E: GET img.picshare.example/p/9f3c-640.jpg
        E->>S: Cache miss - fetch from origin
        S-->>E: Image plus Cache-Control max-age
        E-->>A: Image after about 300 ms
    end
    rect rgb(220,252,231)
        B->>E: GET the same image
        E-->>B: Cache hit - image after about 15 ms
    end
    Note over E: Copy stays until its TTL expires or it is invalidated
```

## On AWS

**Amazon CloudFront** is a global CDN with hundreds of edge locations, connected to AWS regions by AWS's own backbone network. Key ideas:

| Concept | What it means |
|---|---|
| **Distribution** | Your CDN configuration, with a domain like `d123.cloudfront.net` or your own (`img.picshare.example`) |
| **Origin** | Where the real content lives: an S3 bucket, an ALB, API Gateway, or any HTTP server |
| **Cache behaviour** | Rules per path pattern — e.g. `/static/*` cached for a year, `/api/*` not cached and forwarded to the ALB |
| **Cache policy and TTL** | How long edges keep a copy and what (headers, cookies, query strings) makes copies different |
| **Invalidation** | Ask CloudFront to drop cached copies before their TTL ends (e.g. `/css/*`) |
| **Origin Access Control (OAC)** | Lets CloudFront read a **private** S3 bucket, so users cannot bypass the CDN |
| **HTTPS** | Free certificates from AWS Certificate Manager (for CloudFront they must be issued in `us-east-1`) |
| **Security** | AWS WAF rules at the edge; AWS Shield Standard DDoS protection is included automatically |
| **Signed URLs / cookies** | Restrict private content (paid videos, invoices) to authorised users |

**A popular pattern:** *S3 stores the static content, CloudFront delivers it globally.* The bucket stays private; only CloudFront (via OAC) can read it. The same distribution can also front **dynamic origins** such as an Application Load Balancer, so one domain serves both `/static/*` from S3 and `/api/*` from your servers.

**Versioned file names beat invalidations.** Instead of overwriting `app.js` and invalidating it, publish `app.3f9c1a.js` (the name contains a hash of the content). Each new version is a new URL, so you can cache files "forever" and never serve stale code.

## Worked example

**PicShare image delivery** at `img.picshare.example`:

1. Origin = the private `picshare-prod-media-derived` bucket, reachable only through **Origin Access Control**.
2. Image keys include a content hash (`p/9f3c...-640.jpg`), so files never change once written. Cache behaviour: `Cache-Control: public, max-age=31536000, immutable` (one year).
3. With users spread across India, the Gulf, Europe and the US, more than **95 %** of image requests are served from edges. The S3 origin sees only first-time requests per region.
4. When a user deletes a post, the app stops listing its image keys immediately; if a copy must vanish from edges right away (for example, a reported image), the moderation tool issues a targeted invalidation.

**ShopStack** uses one distribution for `www.shopstack.example`: `/static/*` and `/images/*` from S3, `/v1/*` forwarded to the ALB with caching disabled except for public product data, all protected by WAF.

**LinkLite** puts CloudFront in front of the redirect API. Caching redirects at the edge would be fastest, but every cached 302 is a click that the backend never sees for analytics — a classic trade-off explored in [Chapter 18](18-design-url-shortener.md).

## Common mistakes

> [!WARNING]
> - **Leaving the S3 origin public.** Users can bypass CloudFront (and your WAF). Use Origin Access Control.
> - **Caching personalised responses** with a key that ignores the user — and showing one customer's data to another.
> - **Relying on frequent invalidations** for deployments. Use versioned file names.
> - **Forwarding every header and cookie** to the origin, which shatters the cache into tiny pieces and kills the hit ratio.
> - **Thinking a CDN only helps far-away users.** It also shields your origin from load spikes.

## 🎯 Interview tip

In almost every design with users in more than one country, add a sentence like: "Static assets and images live in **S3** behind **CloudFront** with origin access control and long TTLs using **content-hashed file names**; the API is a second origin behind the same distribution with WAF in front." It covers performance, security and cost in one go.

## Key takeaways

> [!IMPORTANT]
> - Distance causes latency; a CDN serves cached copies from edges near users.
> - CloudFront = distributions, origins (S3, ALB, API Gateway), cache behaviours, TTLs and invalidations.
> - Keep S3 origins private with **Origin Access Control**.
> - Use **versioned (hashed) file names** to cache aggressively without stale content.
> - CloudFront also adds HTTPS, WAF and DDoS protection at the edge.

## Quick check

**1. Why does a user in the US see slow page loads from an app hosted only in Mumbai, even if servers are idle?**

<details><summary>Answer</summary>

Because of network latency: every request and response must travel a long physical distance through many hops, and a page needs many round trips. Server speed cannot remove that travel time; a CDN brings content closer instead.

</details>

**2. What does Origin Access Control do?**

<details><summary>Answer</summary>

It allows only CloudFront to read objects from a private S3 bucket, so users cannot access the bucket directly and must go through the CDN (and its security rules).

</details>

**3. Why prefer `app.3f9c1a.js` over invalidating `app.js` on every release?**

<details><summary>Answer</summary>

A new file name is a new URL, so it is fetched fresh automatically and can be cached for a very long time. Invalidations take time, can cost money at scale and are easy to forget.

</details>

---
[← Previous: Messaging — SQS, SNS and EventBridge](12-messaging-sqs-sns-eventbridge.md) · [Contents](README.md) · [Next: Networking — VPC, Subnets and 3-Tier Architecture →](14-networking-vpc.md)
