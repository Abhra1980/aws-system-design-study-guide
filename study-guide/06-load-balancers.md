# Chapter 6 · Load Balancers: ALB vs NLB vs GWLB

**Part 2 — The AWS Toolbox** · ⏱️ ~9 min read

> [!NOTE]
> **In one line:** A load balancer is a traffic controller that spreads incoming requests across many healthy servers, and AWS offers three kinds — ALB for web traffic, NLB for raw high-speed connections, and GWLB for security appliances.

## The big idea

Suppose five EC2 instances are running your application and thousands of users arrive at once. Someone has to decide **which server handles which request**. Users should not need to know five different addresses, and no request should be sent to a server that has crashed. That "someone" is the **load balancer**.

A load balancer:

1. Gives users **one stable address** (for example `api.shopstack.example`).
2. **Distributes** each request to one of the registered servers, called **targets**.
3. **Checks health** constantly and stops sending traffic to targets that are not responding.
4. Often **terminates HTTPS**, so certificates live in one place instead of on every server.

AWS calls its family of load balancers **Elastic Load Balancing (ELB)**. There are three main types, and choosing between them depends on what kind of traffic you have.

### A 30-second networking detour

Network traffic is often described in "layers". Two matter here:

- **Layer 7 (application layer)** — the balancer *opens the envelope and reads the letter*: it understands HTTP, so it can see the URL path (`/api/orders`), the host name and headers.
- **Layer 4 (transport layer)** — the balancer *only reads the address on the envelope*: IP address and port (TCP or UDP). It cannot see URLs, but it is extremely fast.

## Real-life analogy

> [!TIP]
> - **ALB is a hospital receptionist.** She asks what you need and sends you to cardiology, orthopaedics or the pharmacy — smart routing based on the *content* of your request.
> - **NLB is a toll plaza.** Cars are waved into any open lane in a split second. Nobody asks where you are going; it is all about speed and volume.
> - **GWLB is airport security.** Every passenger passes through a scanner (a firewall) before entering the terminal, and more scanners open when queues grow.

## How it works

### ALB: content-based routing

An **Application Load Balancer** reads each HTTP request and uses **listener rules** to choose a **target group** (a set of servers or containers that do the same job):

```mermaid
flowchart LR
    Client["Browser or mobile app"] -->|"HTTPS 443"| Alb["Application Load Balancer<br/>api.shopstack.example"]
    Alb -->|"path /v1/products/*"| TgCat["Target group<br/>catalog-service"]
    Alb -->|"path /v1/cart*"| TgCart["Target group<br/>cart-service"]
    Alb -->|"path /v1/orders*"| TgOrd["Target group<br/>order-service"]
    Alb -->|"host admin.shopstack.example"| TgAdm["Target group<br/>admin portal"]
    TgCat --> C1["Task 1"]
    TgCat --> C2["Task 2"]
    TgCart --> C3["Task 1"]
    TgOrd --> C4["Task 1"]
    TgOrd --> C5["Task 2"]
    TgAdm --> C6["Task 1"]
    Acm["ACM certificate<br/>HTTPS ends here"] -.-> Alb
    Waf["AWS WAF<br/>blocks bad requests"] -.-> Alb
    class Client client
    class Alb network
    class TgCat,TgCart,TgOrd,TgAdm network
    class C1,C2,C3,C4,C5,C6 compute
    class Acm,Waf security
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

This is **path-based** routing (`/v1/orders` goes one way, `/v1/products` another) and **host-based** routing (`admin.` goes elsewhere). ALBs can also route on headers, query strings and HTTP methods, redirect HTTP to HTTPS, and return fixed responses.

### Health checks: the quiet hero

Every few seconds the load balancer calls a health endpoint (for example `GET /health`) on every target. Targets that fail are marked **unhealthy** and receive no new requests until they recover.

```mermaid
flowchart LR
    Lb["Load balancer"] -->|"GET /health → 200 OK"| H1["Server A<br/>healthy"]
    Lb -->|"GET /health → 200 OK"| H2["Server B<br/>healthy"]
    Lb -.->|"GET /health → timeout"| H3["Server C<br/>UNHEALTHY<br/>no traffic sent"]
    Lb -->|"GET /health → 200 OK"| H4["Server D<br/>healthy"]
    Users["Users"] --> Lb
    H3 -.->|"Auto Scaling replaces it"| H5["Server E<br/>new and healthy"]
    class Users client
    class Lb network
    class H1,H2,H4 good
    class H3 bad
    class H5 compute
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

Health checking is what turns "several servers" into **high availability**. A good `/health` endpoint checks that the app can actually do its job (for example, reach its database), not just that the process is alive.

### GWLB: inspecting traffic with appliances

A **Gateway Load Balancer** sits in the path of network traffic and spreads it across a fleet of **virtual appliances** — third-party firewalls, intrusion detection/prevention systems (IDS/IPS) or deep packet inspection tools — then sends the inspected traffic on to its destination.

```mermaid
flowchart LR
    Internet["Internet traffic"] --> Gwlb["Gateway Load Balancer"]
    Gwlb --> Fw1["Firewall appliance 1"]
    Gwlb --> Fw2["Firewall appliance 2"]
    Gwlb --> Fw3["Firewall appliance 3"]
    Fw1 --> Back["Back to GWLB<br/>clean traffic only"]
    Fw2 --> Back
    Fw3 --> Back
    Back --> App["Your application<br/>ALB and servers"]
    Fw2 -.->|"malicious packet dropped"| Drop["Blocked"]
    class Internet client
    class Gwlb,Back network
    class Fw1,Fw2,Fw3 security
    class App compute
    class Drop bad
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

## On AWS

| | **ALB** (Application) | **NLB** (Network) | **GWLB** (Gateway) |
|---|---|---|---|
| Layer | 7 — reads HTTP | 4 — reads IP and port | 3 — network packets |
| Protocols | HTTP, HTTPS, HTTP/2, gRPC, WebSocket | TCP, UDP, TLS | IP packets (GENEVE to appliances) |
| Smart routing | Path, host, header, query, method | Port-based only | Sends everything through appliances |
| Speed | Very fast | Extremely fast; millions of requests per second; ultra-low latency | Built for inline inspection |
| Static IP | No (use DNS name) | **Yes** — one per AZ, can use Elastic IPs | — |
| Typical use | Websites, REST APIs, microservices | Gaming, IoT, trading, long-lived TCP, clients that need a fixed IP | Third-party firewalls, IDS/IPS |
| Extras | WAF integration, user authentication, HTTPS termination with ACM | Preserves client IP, TLS termination | Scales and heals appliance fleets |

Useful settings to know:

- **Health check defaults (ALB):** every 30 seconds, 5-second timeout, 2 failures = unhealthy, 5 successes = healthy again. Tighten these for faster failover.
- **Deregistration delay (connection draining):** when a target is removed, the balancer lets in-flight requests finish (default up to 300 seconds) before cutting it off — vital for zero-downtime deployments.
- **Cross-zone load balancing:** spreads traffic evenly across targets in all AZs (on by default for ALB).
- **Sticky sessions:** can pin a user to one target with a cookie — avoid unless you truly need it; stateless apps are better ([Chapter 22](22-stateless-and-microservices.md)).

## Worked example

**ShopStack** runs one internet-facing ALB in the public subnets of three AZs:

1. **Listener on 443** with an ACM certificate for `api.shopstack.example`; a listener on 80 simply redirects to HTTPS.
2. **Rules:** `/v1/products/*` → `catalog-service`; `/v1/cart*` → `cart-service`; `/v1/orders*` → `order-service`; `/v1/payments/webhook` → `payment-service`.
3. Each ECS service's tasks register themselves automatically with their target group.
4. Health check path `/health`, interval 10 seconds, 2 failures = unhealthy. A task that loses its database connection is pulled out of rotation in about 20 seconds.
5. AWS WAF is attached to block common attacks and abusive request rates.

**ChatPulse**, by contrast, considered an **NLB** for its long-lived WebSocket connections in the self-managed scale-out design, because NLBs handle millions of persistent TCP connections with very low overhead.

## Common mistakes

> [!WARNING]
> - **A health check that always says "OK".** If `/health` returns 200 even when the database is unreachable, broken servers keep receiving traffic.
> - **A health check that is too strict.** If `/health` fails whenever a non-critical dependency is slow, the balancer may mark *every* server unhealthy at once.
> - **Picking NLB for HTTP microservices** and then trying to build path-based routing yourself.
> - **Forgetting deregistration delay** during deployments, which cuts off users mid-request.
> - **Putting a load balancer in only one AZ.** The balancer itself must span multiple AZs to be highly available.

## 🎯 Interview tip

When you draw a load balancer, name its type and justify it in one breath: "ALB, because these are HTTP APIs and I want path-based routing to separate services, plus WAF and TLS termination." If the question involves non-HTTP protocols, gaming, or clients that need a fixed IP, switch to NLB — and say why.

## Key takeaways

> [!IMPORTANT]
> - Load balancers give one stable entry point, spread traffic and remove unhealthy targets.
> - **ALB** = Layer 7, smart HTTP routing (path, host, headers); the default for web apps and APIs.
> - **NLB** = Layer 4, extreme speed, static IPs, TCP/UDP.
> - **GWLB** = scales and inserts security appliances into the traffic path.
> - Health checks plus multiple AZs are what turn many servers into a highly available service.

## Quick check

**1. You want `/v1/orders` and `/v1/products` handled by different services behind one domain. Which load balancer?**

<details><summary>Answer</summary>

An Application Load Balancer, using path-based listener rules to send each path to its own target group.

</details>

**2. A partner insists on allow-listing a fixed IP address to reach your TCP service. Which load balancer helps?**

<details><summary>Answer</summary>

A Network Load Balancer, which provides a static IP address per Availability Zone (and can use Elastic IPs).

</details>

**3. What does deregistration delay protect against?**

<details><summary>Answer</summary>

It lets requests already in progress on a target finish before the target is removed, so users are not cut off mid-request during scale-in or deployments.

</details>

---
[← Previous: Auto Scaling Groups](05-auto-scaling.md) · [Contents](README.md) · [Next: Containers — ECS, EKS and Fargate →](07-containers-ecs-eks-fargate.md)
