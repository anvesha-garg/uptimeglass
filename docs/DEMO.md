# Five-minute demo

A script for showing UptimeGlass to a recruiter or in an interview. Every step uses the demo
data, so nothing depends on the internet being kind to you.

## Before you start (once)

1. Start PostgreSQL and Redis: `docker compose up -d` (repository root).
2. In `backend`, with the virtual environment active: `alembic upgrade head`.
3. Create the demo data: `python -m scripts.seed_demo`.
4. Start the API (`uvicorn app.main:app --reload` in `backend`) and the website
   (`npm run dev` in `frontend`).
5. Open http://127.0.0.1:5173 and log in with `demo@example.com` / `demo-password-123`.

To start over at any time, run `python -m scripts.seed_demo --reset`.

## The tour

**1. Dashboard (45 seconds).** Four monitors are `UP`, one is `DOWN`, one is `PAUSED`. Say: "Each
card is live. A WebSocket pushes changes through Redis pub/sub, so I never refresh the page."

**2. The down monitor (60 seconds).** Open *Legacy service*. Show the red band in the chart and the
open incident. Say: "It is not marked down on the first failure. Three failures in a row are needed,
with a 20-second retry in between, so one network blip does not wake anyone up. The database allows
only one open incident per monitor, so a race between two workers cannot create a duplicate."

**3. Slow but not down (45 seconds).** Open *Marketing site* and find the slow period in the latency
chart. Say: "The site answered, only slowly. Each monitor keeps a baseline (median and MAD of its
last 50 checks), so slow is judged against its own history. That makes it `DEGRADED`, which does
not open an incident."

**4. Incidents (30 seconds).** Open *Incidents*. Show the resolved outage from yesterday on *API
(production)* with its duration and cause (HTTP 503). Say: "Two good checks in a row close it."

**5. Alerts (45 seconds).** Open *Alert channels*. Explain email, Telegram and signed webhooks. Say:
"A unique index in the database makes a duplicate alert impossible, even if the worker restarts in
the middle of sending."

**6. Status page (45 seconds).** Open *Status pages*, then http://127.0.0.1:5173/status/demo in a
private window. Say: "This page is public, needs no login, shows only the names I chose and is
cached for 30 seconds, so a traffic spike on an outage cannot take the database down."

**7. Under the hood (60 seconds).** Show `docs/ARCHITECTURE.md`, the diagram of the check flow.
Mention: PostgreSQL is also the job queue (`SKIP LOCKED`), the SSRF guard checks every address after
DNS and on every redirect, and old data is rolled up before it is deleted.

## Optional: the AI helper

If `GROQ_API_KEY` is set, open a monitor and ask a question about it. Say: "The model only receives
numbers I computed. It cannot read the database or run anything."

## Questions people ask

- *Is it hosted?* No. Free hosting without a card sleeps, which would stop monitoring. It ships as
  a Docker stack (`docker-compose.prod.yml`) with automatic HTTPS.
- *How would it scale?* More worker processes: the queue already allows many. Then split the
  roll-ups from the checks.
- *Why not Celery or Kafka?* One database keeps the system small and the failure cases easy to
  reason about.
