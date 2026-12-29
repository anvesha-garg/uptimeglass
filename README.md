# UptimeGlass

![CI](https://github.com/anvesha-garg/uptimeglass/actions/workflows/ci.yml/badge.svg)

A website uptime and performance monitoring platform, like a small Better Stack.
Add a URL and UptimeGlass checks it on a schedule, tracks uptime, latency and SSL expiry,
opens an incident when the site is really down, alerts you, and shows everything on a live
dashboard and on public status pages. The UI uses a dark-first "liquid glass" design.

Everything in this repository was built phase by phase: one issue, one branch and one
reviewed pull request for every change, with CI on each one.

## Features

**Monitoring**
- HTTP and HTTPS checks with `GET` or `HEAD`, an expected status code, an optional keyword
  that must appear in the page, a timeout, and an interval from 1 minute to 1 day.
- Redirects are followed (up to 5), and every hop is checked again by the SSRF guard.
- The SSL certificate expiry date is tracked on every HTTPS check.

**Reliable state changes (no false alarms)**
- A monitor is `DOWN` only after 3 failures in a row, re-checked every 20 seconds while
  confirming. It is `UP` again after 2 successes in a row. One incident per outage.
- `DEGRADED` means several slow responses in a row, found by a statistical baseline of the
  monitor's own recent latencies (median and MAD). A degraded monitor opens no incident.

**Alerts**
- Email, Telegram and signed webhook channels (HMAC-SHA256 with a timestamp header).
- Warnings when an SSL certificate expires within 30, 14 or 7 days.
- A unique database index guarantees an alert is never sent twice for the same event.

**Live dashboard and analytics**
- New results appear without a refresh, over a WebSocket fed by Redis pub/sub.
- Summary cards, a latency chart with p50, p95 and p99, and an incident history.
- Raw results are kept 30 days. Hourly roll-ups are kept 365 days, so long charts stay cheap.

**Public status pages**
- Pick monitors, choose a slug, and share `/status/<slug>`. Cached for 30 seconds.

**Optional AI helper (Groq)**
- Explains a latency anomaly, answers a question about one monitor, and writes a weekly digest.
- It only receives facts that the app computed. It cannot read the database or run anything.
  Off unless you set `GROQ_API_KEY` and `GROQ_MODEL`.

**Security**
- SSRF guard: private, loopback and link-local addresses are refused, and the checker connects
  to the address it validated (so DNS tricks cannot change it after the check).
- Passwords hashed with argon2. A 15-minute access token lives in memory. A rotating refresh
  token lives in an httpOnly cookie, and reusing an old one ends every session of that user.
- Rate limits on login, registration, refresh, the API, public pages and AI calls.
- Strict CORS, security headers, API docs switched off in production, secrets redacted in logs.

**Operations**
- Structured JSON logs with a request id on every line (readable text in development).
- Docker images, a production Compose file with Caddy and automatic HTTPS, and a CI pipeline
  that lints, tests (coverage gate at 90%) and builds on every pull request.
- A load test script that also checks that the rate limiter stops abuse.

## Tech stack

| Part | Choice |
| --- | --- |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2.0 (async), Alembic, Pydantic v2, httpx |
| Data | PostgreSQL 16 (also the job queue), Redis 7 (cache, rate limits, pub/sub) |
| Frontend | React 18, TypeScript (strict), Vite, hand-written CSS, TanStack Query, Recharts, Framer Motion |
| Tooling | pytest, ruff, pre-commit, ESLint, Vitest, Docker Compose, GitHub Actions |

How the parts fit together, and why, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quick start for development

You need Git, Docker Desktop, Python 3.12 and Node 22 or newer. The commands below are for
Windows CMD. On macOS or Linux use `cp` instead of `copy`, and `source .venv/bin/activate`
instead of `.venv\Scripts\activate.bat`.

**1. Get the code and the settings file**

```
git clone https://github.com/anvesha-garg/uptimeglass.git
cd uptimeglass
copy .env.example .env
```

Open `.env` and fill in `JWT_SECRET`. Generate a value with:

```
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

**2. Start PostgreSQL and Redis** (from the repo root)

```
docker compose up -d --wait
```

**3. Start the backend** (from `backend`)

```
cd backend
python -m venv .venv
.venv\Scripts\activate.bat
pip install -r requirements-dev.txt
alembic upgrade head
uvicorn app.main:app --reload
```

The scheduler runs inside this process (`RUN_EMBEDDED_WORKER=true`). The API is at
http://127.0.0.1:8000, and its interactive docs are at http://127.0.0.1:8000/docs.

**4. Start the frontend** (from `frontend`, in a second window)

```
cd frontend
npm install
npm run dev
```

Open http://127.0.0.1:5173, create an account, and add your first monitor.

Use `127.0.0.1` rather than `localhost`. On Windows, `localhost` tries IPv6 first and is slow.

## Demo data

To see a busy dashboard without waiting for real checks, fill the database with sample data.
Run this from `backend`, with the virtual environment active and the database migrated:

```
python -m scripts.seed_demo
```

It creates a demo account (`demo@example.com` / `demo-password-123`), five monitors with two days
of history, one resolved incident, one open incident, hourly roll-ups and a public status page at
`/status/demo`. The data goes through the same state machine as real checks, so the incidents are
genuine. Use `--reset` to rebuild it and `--delete` to remove it. The script refuses to run when
`ENV=production` or when the database is not on your own computer.

The scheduler keeps checking the demo monitors for real. The `legacy-service.invalid` address can
never be reached, so that monitor stays `DOWN` on purpose. A step-by-step walkthrough for showing
the project to someone is in [docs/DEMO.md](docs/DEMO.md).

## Screenshots

| | |
|---|---|
| ![Dashboard](docs/images/dashboard.png) | ![Monitor detail](docs/images/monitor-detail.png) |
| ![Incidents](docs/images/incidents.png) | ![Alert channels](docs/images/alert-channels.png) |
| ![Status page editor](docs/images/status-page-editor.png) | ![Public status page](docs/images/public-status.png) |

## Run the production stack with Docker

This builds the API image and the website image, and starts PostgreSQL, Redis, the API and
Caddy. Only Caddy is reachable from outside. From the repo root:

```
copy .env.production.example .env.production
```

Fill in `POSTGRES_PASSWORD` and `JWT_SECRET` (the file explains how to generate them). For a
test on your own computer also set `FRONTEND_ORIGIN=http://127.0.0.1:8080`, `SITE_ADDRESS=:80`,
`HTTP_PORT=8080` and `HTTPS_PORT=8443`. Then:

```
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Open http://127.0.0.1:8080. To use a real domain, set `SITE_ADDRESS` to the domain name and
`FRONTEND_ORIGIN` to `https://` plus the same name. Caddy then gets a free certificate by itself.
Stop it with `docker compose -f docker-compose.prod.yml --env-file .env.production down`.

## Configuration

All settings are environment variables. In development they come from `.env`.

| Variable | Meaning |
| --- | --- |
| `ENV` | `development`, `test` or `production`. Production turns on HSTS and JSON logs, and hides the API docs. |
| `DATABASE_URL` | PostgreSQL connection string (`postgresql+asyncpg://...`). |
| `REDIS_URL` | Redis connection string. |
| `JWT_SECRET` | Signs access tokens. At least 32 characters. The app refuses to start without it. |
| `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS` | Token lifetimes (15 and 7 by default). |
| `FRONTEND_ORIGIN` | The browser address allowed to call the API. Comma-separated, no wildcard. |
| `RUN_EMBEDDED_WORKER` | `true` runs the scheduler inside the API process. `false` for a separate worker. |
| `GROQ_API_KEY`, `GROQ_MODEL` | Turn on the AI helper. Optional. |
| `TELEGRAM_BOT_TOKEN` | Turns on Telegram alerts. Optional. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Turn on email alerts. Optional. |

The production Compose file also reads `POSTGRES_PASSWORD`, `SITE_ADDRESS`, `HTTP_PORT`,
`HTTPS_PORT` and `IMAGE_TAG`. They are listed in `.env.production.example`.

## Running the tests

Backend (from `backend`, with Docker running for PostgreSQL):

```
pytest -q
pytest -q --cov
```

The second command also measures coverage and fails below 90%.

Frontend (from `frontend`):

```
npm run lint
npm run typecheck
npm test
```

Load test, with the API running (from `backend`):

```
python scripts\loadtest.py --duration 10
```

It checks raw speed, a polite signed-in reader, and that a password-guessing flood is stopped
by the rate limiter without any server error. It refuses to test non-local servers unless you
add `--allow-remote`.

## API overview

All routes are under `/api/v1`. Errors always look like `{"error": {"code": "...", "message": "..."}}`.
Lists use `limit` and `offset`. The full, interactive description is at `/docs` in development.

| Area | Routes |
| --- | --- |
| Auth | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me` |
| Monitors | `GET, POST /monitors`, `GET, PATCH, DELETE /monitors/{id}`, `POST /monitors/{id}/pause`, `/resume` |
| Monitor data | `GET /monitors/{id}/checks`, `/summary`, `/timeseries` |
| Incidents | `GET /incidents` |
| Alert channels | `GET, POST /alert-channels`, `DELETE /alert-channels/{id}`, `POST .../send-code`, `.../verify`, `.../test`, `GET, PUT /monitors/{id}/alert-channels` |
| Status pages | `GET, POST /status-pages`, `GET, PATCH, DELETE /status-pages/{id}` |
| Public | `GET /public/status/{slug}` (no login) |
| AI | `GET /ai/status`, `POST /monitors/{id}/ai/explain-anomaly`, `POST /monitors/{id}/ai/ask`, `POST /ai/digest` |
| Live | `WS /ws` (first message is the access token), `GET /health` |

## Project structure

```
backend/
  app/api/v1/      HTTP routes (thin: validate, call a service, return)
  app/services/    business logic: checker, state machine, SSRF guard, analytics, retention
  app/worker/      scheduler, retention loop, Telegram poller, standalone runner
  app/alerts/      dispatcher and the email, Telegram and webhook senders
  app/models/      SQLAlchemy tables      app/schemas/   request and response shapes
  app/core/        config, security, rate limits, logging, errors, cache
  app/realtime/    Redis pub/sub bus and WebSocket events
  alembic/         database migrations     tests/   pytest suite     scripts/   load test
frontend/
  src/pages/       one file per screen     src/components/   glass UI and feature parts
  src/api/         typed API client        src/realtime/     WebSocket client
  Caddyfile        web server settings for the production image
docs/              architecture notes
docker-compose.yml        PostgreSQL and Redis for development
docker-compose.prod.yml   the whole production stack
```

## Known limits

- Checks run from one place, so a problem on the network path of the server looks like an outage.
- Only HTTP and HTTPS checks exist. There are no TCP, ping or cron-heartbeat monitors yet.
- There is no hosted demo. Free hosting without a payment card puts services to sleep, which
  would stop the monitoring, so the project ships as a stack you can run yourself.

## License

MIT. See [LICENSE](LICENSE).
