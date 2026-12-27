# Architecture

This page explains how UptimeGlass is built and why. It matches the code in this repository.
The diagrams use Mermaid, which GitHub draws automatically.

## 1. The big picture

```mermaid
flowchart LR
    user([Browser]) -->|HTTPS| caddy[Caddy<br/>web server]
    caddy -->|static files| spa[React app]
    caddy -->|/api and WebSocket| api

    subgraph apiproc [API process]
        api[FastAPI routes]
        worker[Scheduler<br/>Retention loop<br/>Telegram poller]
    end

    api --> pg[(PostgreSQL)]
    worker --> pg
    api <--> redis[(Redis)]
    worker --> redis
    worker -->|HTTP checks| sites([Monitored websites])
    worker --> smtp([SMTP email])
    worker --> tg([Telegram])
    worker --> hooks([User webhooks])
    api -.->|optional, facts only| groq([Groq AI])
```

- **One origin.** In production Caddy serves the website and forwards `/api` (including the
  WebSocket) to the API. The browser sees a single address, so the refresh cookie is
  same-site and no CORS setup is needed. In development the Vite proxy does the same job.
- **One process, or two.** The scheduler runs inside the API process by default
  (`RUN_EMBEDDED_WORKER=true`), which suits single-server hosting. The same code can run as a
  separate process (`python -m app.worker.runner`). Both modes are tested.
- **PostgreSQL is the source of truth and also the job queue.** Redis is only a helper.

## 2. The life of one check

```mermaid
sequenceDiagram
    participant S as Scheduler
    participant DB as PostgreSQL
    participant C as Checker
    participant W as Monitored site
    participant R as Redis
    participant B as Browser

    loop every second
        S->>DB: SELECT due monitors FOR UPDATE SKIP LOCKED
        S->>DB: push next_check_at forward (a lease), commit
    end
    S->>C: check(url) with up to 20 checks at once
    C->>C: SSRF guard: resolve DNS, refuse private addresses
    C->>W: HTTP request to the validated IP address
    W-->>C: status, body (max 1 MB), TLS certificate
    C-->>S: outcome (success, latency, error type, SSL expiry)
    S->>DB: lock monitor, save result, apply state machine
    alt went DOWN
        S->>DB: open incident (one open incident per monitor)
    else recovered
        S->>DB: resolve incident
    end
    Note over S: the check's concurrency slot is free now
    S->>R: publish "check.recorded" and incident events
    R-->>B: WebSocket message, the page refetches its data
    S->>DB: claim alert events (unique per channel and event)
    S->>S: send email, Telegram or webhook, then record the result
```

Key points:

- **The claim is a lease.** Before checking, the scheduler moves `next_check_at` to "now plus
  the timeout plus 30 seconds". If a worker dies mid-check, the monitor simply becomes due
  again. `SKIP LOCKED` lets several workers share the queue without waiting for each other.
- **Checks run concurrently**, at most 20 at a time, with one overall time limit per check,
  including every redirect.
- **The SSRF guard** validates every request and every redirect hop, then connects to the
  address it validated. A hostile DNS answer cannot swap in an internal address afterwards.
- **Real-time is best effort.** If nobody is listening, a Redis message is dropped. That is
  fine, because a browser refetches its data when it reconnects.

## 3. Monitor states

```mermaid
stateDiagram-v2
    [*] --> PENDING: monitor created or resumed
    PENDING --> UP: first success
    PENDING --> DOWN: 3 failures in a row
    UP --> DOWN: 3 failures in a row
    UP --> DEGRADED: 3 slow successes in a row
    DEGRADED --> UP: a normal-speed success
    DEGRADED --> DOWN: 3 failures in a row
    DOWN --> UP: 2 successes in a row
    UP --> PAUSED: user pauses
    DEGRADED --> PAUSED: user pauses
    DOWN --> PAUSED: user pauses
    PAUSED --> PENDING: user resumes
```

- While confirming a failure or a recovery, the monitor is re-checked after 20 seconds
  (or its interval, if that is shorter) instead of waiting for the full interval.
- **Entering `DOWN` opens one incident. Leaving it resolves it.** The database enforces
  "at most one open incident per monitor" with a partial unique index, so even two workers
  racing cannot open two.
- **`DEGRADED` never opens an incident.** "Slow" is decided against the monitor's own last 50
  successful latencies: at least 20 samples, more than 5 scaled MADs above the median, at
  least 1.5 times the median and at least 100 ms slower. This avoids fixed, wrong thresholds.
- The rules live in `services/state_machine.py` as pure functions with no database code,
  which is why they are easy to test exhaustively.

## 4. Data model

```mermaid
erDiagram
    users ||--o{ monitors : owns
    users ||--o{ refresh_tokens : has
    users ||--o{ alert_channels : owns
    users ||--o{ status_pages : owns
    monitors ||--o{ check_results : produces
    monitors ||--o{ check_rollups_hourly : "summarised in"
    monitors ||--o{ incidents : has
    monitors ||--o{ monitor_alert_channels : uses
    alert_channels ||--o{ monitor_alert_channels : used_by
    alert_channels ||--o{ alert_events : sends
    incidents ||--o{ alert_events : causes
    status_pages ||--o{ status_page_monitors : shows
    monitors ||--o{ status_page_monitors : shown_on

    monitors {
        uuid id PK
        text url
        text status
        int interval_seconds
        timestamptz next_check_at
        timestamptz ssl_expires_at
    }
    incidents {
        uuid id PK
        text status "open or resolved"
        timestamptz started_at
        timestamptz resolved_at
    }
    alert_events {
        uuid id PK
        text dedupe_key "unique per channel"
        text kind "opened, resolved, ssl_expiry"
    }
    check_rollups_hourly {
        uuid monitor_id PK
        timestamptz hour PK
        int checks
        int failures
    }
```

All primary keys are UUIDs and all timestamps are stored in UTC with a time zone. Deleting a
monitor deletes its results, roll-ups and incidents (`ON DELETE CASCADE`).

## 5. Alerts

- A **dispatcher** turns a state change into alerts, one per channel linked to the monitor.
  Channels are email, Telegram and webhook.
- **No duplicates, by design:** before sending, the dispatcher inserts an event row with a
  `dedupe_key` (for example `opened:<incident>`). A unique index on `(channel_id, dedupe_key)`
  plus `ON CONFLICT DO NOTHING` means only the first insert wins, and only the winner sends.
  The claim is saved before the slow send, and afterwards the row records `success` or the error.
- **SSL expiry** warnings use the thresholds 30, 14 and 7 days. Each threshold is sent once per
  certificate expiry date, so a renewed certificate starts fresh.
- **Webhooks are signed.** The body is signed with HMAC-SHA256 over a timestamp and the body,
  using a per-channel secret that is shown once. The receiver can verify the sender and reject
  replayed requests.
- Live updates and alerts go out after the check's concurrency slot is released, so a slow
  webhook or SMTP server never holds up other checks. A failing alert never affects checking.

## 6. Authentication

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API
    participant DB as PostgreSQL

    B->>A: POST /auth/login (email, password)
    A->>DB: verify argon2 hash
    A-->>B: access token (15 min JWT, kept in memory)<br/>+ refresh token (httpOnly cookie)
    Note over B: page reload: the access token is gone
    B->>A: POST /auth/refresh (cookie)
    A->>DB: lock the token row, mark it used, store a new one
    A-->>B: new access token + new refresh cookie
    B->>A: POST /auth/refresh with an OLD token
    A->>DB: token already used: revoke ALL tokens of this user
    A-->>B: 401
```

- The refresh token is a random 48-byte value. Only its SHA-256 hash is stored, so a database
  leak does not reveal usable tokens.
- The cookie is `httpOnly` (JavaScript cannot read it), `SameSite=Lax`, `Secure` in production,
  and limited to the `/api/v1/auth` path.
- **Reuse detection:** if a token that was already used comes back, it was probably stolen, so
  every session of that user ends.
- A login for an unknown email still performs a dummy hash check, so response time does not
  reveal which emails exist.

## 7. Data lifecycle

A retention job runs on a schedule and takes a database advisory lock, so only one worker
does it at a time.

1. **Roll up first:** raw results are summarised into hourly rows (checks, failures, average
   and p50, p95, p99 latency). It re-rolls a day more than it keeps, to catch late results.
2. **Then prune:** raw results older than 30 days, roll-ups older than 365 days, alert events
   older than 90 days and expired tokens are deleted.

Roll-up always happens before pruning, so long-range charts never lose data. A chart uses
roll-ups for complete hours, and raw results for the current hour and for any hour the job
has not reached yet.

## 8. Security layers

| Layer | What it does |
| --- | --- |
| Input | Pydantic models validate every request. URLs are limited to http and https. |
| SSRF guard | Refuses private, loopback, link-local and tunnel ranges, on every hop, and pins the validated IP. |
| Auth | argon2 passwords, short-lived access token, rotating refresh token with reuse detection. |
| Rate limits | Fixed windows per IP, per email or per user, counted in Redis. If Redis is down, an in-process counter takes over, so limits fail open but never disappear. |
| Browser | Strict CORS (exact origins, never `*`), CSP and other security headers, HSTS in production. |
| Privacy of logs | Request ids on every line, query strings never logged, sensitive field names redacted. |
| AI | Receives only computed facts inside a data block. It has no database access and runs nothing. |
| Network | In production the database, Redis and API publish no ports. Only Caddy is public. |
| Container | The API runs as a non-root user. |

## 9. What happens when something fails

| Failure | Result |
| --- | --- |
| Redis is down | The app keeps working. Cache misses go to the database, rate limits use the in-process counter, and live updates pause until it returns. |
| A worker dies mid-check | The lease expires and the monitor is checked again. |
| Two workers run | `SKIP LOCKED` splits the work. The retention lock keeps pruning single-file. |
| The same check result arrives twice | Counters update under a row lock, and unique indexes stop duplicate incidents and alerts. |
| An alert channel is broken | That channel's event is recorded as failed. Other channels still send. |
| The AI provider fails | Only the AI panel shows an error. Monitoring is unaffected. |

## 10. Main decisions and their trade-offs

| Decision | Why | Trade-off |
| --- | --- | --- |
| PostgreSQL as the job queue (`SKIP LOCKED`) | One less service, transactional with the data, no lost jobs. | Polls every second. A very large fleet would want a dedicated queue. |
| Redis only for cache, limits and pub/sub | It can be lost without losing data. | Real-time events are not guaranteed delivery. |
| Embedded worker option | One process fits small hosting. | The API and checks share CPU. The standalone runner exists for larger setups. |
| Same-origin deployment | Simple cookies, no CORS risk. | The website and API are deployed together. |
| In-memory access token + refresh cookie | A script injected into the page cannot steal a long-lived token. | One refresh call after each page reload. |
| Statistical `DEGRADED` | Adapts to each site's normal speed. | Needs 20 samples before it speaks. |
| Pure state-machine module | Easy to test every transition. | Callers must persist the result. |
| Hand-written CSS tokens | Full control of the glass look and accessibility. | More CSS to maintain than a UI kit. |

## 11. Deployment

`docker-compose.prod.yml` runs four containers on a private network: `db`, `redis`, `api`
(which runs migrations, then the server) and `web` (Caddy with the built React app).
The API trusts the `X-Forwarded-For` header only from that private network, so rate limits
see real visitor addresses and a visitor cannot fake one. Container logs are capped, and
GitHub Actions builds both images on every pull request and publishes them after a merge.

## 12. Where to look in the code

| Question | File |
| --- | --- |
| How is a monitor's status decided? | `backend/app/services/state_machine.py` |
| How does the scheduler claim work? | `backend/app/worker/scheduler.py` |
| How are internal addresses blocked? | `backend/app/services/ssrf.py` |
| How are alerts de-duplicated? | `backend/app/models/alert.py`, `backend/app/alerts/dispatcher.py` |
| How does token rotation work? | `backend/app/api/v1/auth.py` |
| How is old data rolled up and pruned? | `backend/app/services/retention.py` |
| How do live updates reach the browser? | `backend/app/realtime/`, `backend/app/api/v1/ws.py`, `frontend/src/realtime/` |
