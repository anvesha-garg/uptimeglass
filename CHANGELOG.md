# Changelog

All notable changes are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **In-app help:** a Help page that explains every feature in plain words, and small (i) buttons
  next to the monitor form fields, statuses and chart numbers.

## [1.0.0] - 2026-12-28

### Added
- **Foundation:** repository, CI (lint, test, build), pre-commit hooks, issue and pull request
  templates, Docker Compose for PostgreSQL and Redis.
- **Accounts:** registration and login with argon2 password hashing, 15-minute access tokens,
  rotating refresh tokens in an httpOnly cookie with reuse detection.
- **Monitors:** create, edit, pause, resume and delete HTTP and HTTPS monitors (GET or HEAD,
  expected status, keyword, timeout, interval) with an SSRF guard on every URL and redirect.
- **Scheduler and worker:** PostgreSQL job queue with `FOR UPDATE SKIP LOCKED` leases,
  concurrent checks, embedded or standalone worker.
- **State machine and incidents:** `DOWN` after 3 failures, recovery after 2 successes, 20-second
  confirmation retries, one incident per outage enforced by the database.
- **Alerts:** email, Telegram and HMAC-signed webhook channels, channel verification,
  SSL expiry warnings at 30, 14 and 7 days, duplicate-proof by a unique index.
- **Analytics:** summary, latency time series with p50, p95 and p99, hourly roll-ups, and
  retention that rolls up before it prunes.
- **Degraded detection:** a per-monitor latency baseline (median and MAD) marks slow monitors
  `DEGRADED` without opening an incident.
- **Live updates:** WebSocket events through Redis pub/sub, so dashboards refresh by themselves.
- **Public status pages:** shareable pages by slug, cached for 30 seconds.
- **Frontend:** React and TypeScript app in a dark-first glass design with a dashboard,
  monitor detail charts, incidents, alert channels and status page editors.
- **AI helper (optional, Groq):** anomaly explanation, questions about one monitor and a weekly
  digest. It gets computed facts only and cannot touch the database.
- **Hardening:** rate limits, security headers, strict CORS, API docs off in production,
  structured JSON logs with request ids and redaction, a 90% coverage gate and a load test.
- **Production packaging:** API and website Docker images, a production Compose file with
  Caddy and automatic HTTPS, image build in CI and image publishing after merge.
- **Documentation:** README, architecture guide with diagrams, this changelog and the MIT license.
- **Demo data:** `python -m scripts.seed_demo` builds a demo account, five monitors, two days of
  history, two incidents and a public status page, with safety checks and tests.
