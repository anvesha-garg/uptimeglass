"""Turn database rows into small, safe facts for the AI.

Rules: only numbers and short labels that WE computed. Never the monitor URL, user email,
incident `details`, or any secret. Everything here is a pure function except `recent_incidents`.
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from statistics import median
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Incident, Monitor
from app.services.analytics import Point, Summary

MAX_ANOMALIES = 10
MIN_POINTS_FOR_BASELINE = 3
SLOW_FACTOR = 2.0  # a slow hour has p95 at least this many times the typical p95
SLOW_EXTRA_MS = 200  # and at least this much slower in absolute terms
MAX_INCIDENTS = 10


@dataclass(frozen=True)
class Anomaly:
    time: datetime
    p95_ms: float | None
    checks: int
    failures: int
    kinds: tuple[str, ...]  # "failures" and/or "slow"


def detect_anomalies(points: list[Point]) -> tuple[float | None, list[Anomaly]]:
    """Return (typical p95, the unusual hours). An hour is unusual if it had failed checks,
    or its p95 was far above the median p95 of the window."""
    p95s = [p.p95_ms for p in points if p.p95_ms is not None]
    baseline = median(p95s) if len(p95s) >= MIN_POINTS_FOR_BASELINE else None

    found: list[Anomaly] = []
    for p in points:
        if p.checks <= 0:
            continue
        kinds = []
        if p.failures > 0:
            kinds.append("failures")
        if (
            baseline is not None
            and p.p95_ms is not None
            and p.p95_ms > baseline * SLOW_FACTOR
            and p.p95_ms > baseline + SLOW_EXTRA_MS
        ):
            kinds.append("slow")
        if kinds:
            found.append(Anomaly(p.hour, p.p95_ms, p.checks, p.failures, tuple(kinds)))

    # Keep the worst few (most failures, then slowest), then show them in time order.
    found.sort(key=lambda a: (a.failures, a.p95_ms or 0), reverse=True)
    return baseline, sorted(found[:MAX_ANOMALIES], key=lambda a: a.time)


def _round(value: float | None) -> float | None:
    return None if value is None else round(value, 1)


def summary_facts(s: Summary) -> dict:
    return {
        "checks": s.checks,
        "failures": s.failures,
        "uptime_percent": s.uptime_percent,
        "avg_ms": _round(s.avg_ms),
        "p95_ms": _round(s.p95_ms),
    }


def minutes_between(start: datetime, end: datetime) -> int:
    return max(0, int((end - start).total_seconds() // 60))


async def recent_incidents(db: AsyncSession, monitor_id: UUID, limit: int = MAX_INCIDENTS):
    rows = await db.scalars(
        select(Incident)
        .where(Incident.monitor_id == monitor_id)
        .order_by(Incident.started_at.desc())
        .limit(limit)
    )
    return list(rows)


def incident_facts(incident: Incident, now: datetime) -> dict:
    # `cause` is a short error type like "timeout". `details` is deliberately left out.
    ended = incident.resolved_at or now
    return {
        "started_at": incident.started_at.astimezone(UTC).isoformat(timespec="minutes"),
        "resolved": incident.resolved_at is not None,
        "duration_minutes": minutes_between(incident.started_at, ended),
        "cause": incident.cause,
    }


def monitor_facts(monitor: Monitor) -> dict:
    return {
        "name": monitor.name[:100],
        "status": monitor.status,
        "check_every_seconds": monitor.interval_seconds,
    }


def anomaly_facts(anomaly: Anomaly) -> dict:
    return {
        "hour_utc": anomaly.time.astimezone(UTC).isoformat(timespec="minutes"),
        "p95_ms": _round(anomaly.p95_ms),
        "checks": anomaly.checks,
        "failures": anomaly.failures,
        "kinds": list(anomaly.kinds),
    }
