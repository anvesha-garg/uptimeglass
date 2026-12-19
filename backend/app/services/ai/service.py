"""The three AI features. This module only READS the database and never executes anything the
model says: the model gets facts in, and plain text comes out."""

import logging
import re
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache_get, cache_set
from app.core.ratelimit import enforce_rate_limit
from app.models import Incident, Monitor, User
from app.schemas.ai import AnomalyOut, DigestOut, ExplainOut
from app.services import analytics
from app.services.ai import facts, prompts
from app.services.ai.groq import LLM

logger = logging.getLogger(__name__)

AI_LIMIT_PER_HOUR = 20
AI_WINDOW_SECONDS = 3600
EXPLAIN_TTL_SECONDS = 600
DIGEST_TTL_SECONDS = 3600
MAX_OUTPUT_CHARS = 1500
MAX_TOKENS = 400
DIGEST_MONITORS = 20

NO_ANOMALY_TEXT = (
    "Nothing unusual in this period. Latency looked steady and no checks failed, "
    "so there is nothing to explain."
)
NO_MONITORS_TEXT = "You have no monitors yet. Add one and the weekly digest will appear here."


def clean_text(text: str, limit: int = MAX_OUTPUT_CHARS) -> str:
    """Tidy model output. The frontend shows it as plain text, so this is only about size."""
    text = re.sub(r"\n{3,}", "\n\n", text.strip())
    if len(text) > limit:
        text = text[: limit - 1].rstrip() + "…"
    return text


async def _ask_model(llm: LLM, user: User, system: str, facts_dict: dict) -> str:
    # Count the call BEFORE making it, so failing calls cannot be spammed either.
    await enforce_rate_limit("ai", str(user.id), AI_LIMIT_PER_HOUR, AI_WINDOW_SECONDS)
    answer = await llm.complete(system, prompts.wrap_data(facts_dict), MAX_TOKENS)
    return clean_text(answer)


async def explain_anomaly(
    db: AsyncSession, llm: LLM, user: User, monitor: Monitor, window: str
) -> ExplainOut:
    key = f"ai:explain:{monitor.id}:{window}"
    cached = await cache_get(key)
    if cached:
        try:
            return ExplainOut.model_validate_json(cached).model_copy(update={"cached": True})
        except ValueError:
            logger.warning("Ignoring a broken AI cache entry")

    now = datetime.now(UTC)
    points = await analytics.load_points(db, monitor.id, analytics.window_start(window, now), now)
    baseline, anomalies = facts.detect_anomalies(points)
    anomalies_out = [
        AnomalyOut(time=a.time, p95_ms=a.p95_ms, checks=a.checks, failures=a.failures)
        for a in anomalies
    ]

    if not anomalies:
        # Our own code found nothing, so there is nothing to ask the model. Free and instant.
        return ExplainOut(explanation=NO_ANOMALY_TEXT, anomalies=[], generated_at=now)

    incidents = [
        facts.incident_facts(i, now)
        for i in await facts.recent_incidents(db, monitor.id)
        if i.resolved_at is None or i.resolved_at >= analytics.window_start(window, now)
    ]
    data = {
        "monitor": facts.monitor_facts(monitor),
        "window": window,
        "typical_p95_ms": None if baseline is None else round(baseline, 1),
        "summary": facts.summary_facts(analytics.summarize(points)),
        "unusual_hours": [facts.anomaly_facts(a) for a in anomalies],
        "incidents": incidents,
    }
    text = await _ask_model(llm, user, prompts.EXPLAIN_SYSTEM, data)
    result = ExplainOut(explanation=text, anomalies=anomalies_out, generated_at=now)
    await cache_set(key, result.model_dump_json(), EXPLAIN_TTL_SECONDS)
    return result


async def ask_about_monitor(
    db: AsyncSession, llm: LLM, user: User, monitor: Monitor, question: str
) -> str:
    now = datetime.now(UTC)
    summaries = {}
    for window in ("24h", "7d", "30d"):
        points = await analytics.load_points(
            db, monitor.id, analytics.window_start(window, now), now
        )
        summaries[window] = facts.summary_facts(analytics.summarize(points))
    incidents = [facts.incident_facts(i, now) for i in await facts.recent_incidents(db, monitor.id)]
    data = {
        "monitor": facts.monitor_facts(monitor),
        "summaries": summaries,
        "recent_incidents": incidents,
        "now_utc": now.isoformat(timespec="minutes"),
        "question": question,
    }
    return await _ask_model(llm, user, prompts.ASK_SYSTEM, data)


def _downtime_minutes(incidents: list[Incident], start: datetime, end: datetime) -> int:
    """Minutes of incidents that fall inside [start, end)."""
    total = 0
    for i in incidents:
        began = max(i.started_at, start)
        finished = min(i.resolved_at or end, end)
        if finished > began:
            total += facts.minutes_between(began, finished)
    return total


async def weekly_digest(db: AsyncSession, llm: LLM, user: User) -> DigestOut:
    now = datetime.now(UTC)
    week_start = now - timedelta(days=7)
    prev_start = now - timedelta(days=14)
    key = f"ai:digest:{user.id}"
    cached = await cache_get(key)
    if cached:
        try:
            return DigestOut.model_validate_json(cached).model_copy(update={"cached": True})
        except ValueError:
            logger.warning("Ignoring a broken AI cache entry")

    monitors = list(
        await db.scalars(
            select(Monitor)
            .where(Monitor.user_id == user.id)
            .order_by(Monitor.created_at)
            .limit(DIGEST_MONITORS)
        )
    )
    if not monitors:
        return DigestOut(
            digest=NO_MONITORS_TEXT, period_start=week_start, period_end=now, generated_at=now
        )

    rows = []
    for monitor in monitors:
        points = await analytics.load_points(db, monitor.id, prev_start, now)
        this_week = analytics.summarize([p for p in points if p.hour >= week_start])
        last_week = analytics.summarize([p for p in points if p.hour < week_start])
        incidents = list(
            await db.scalars(
                select(Incident).where(
                    Incident.monitor_id == monitor.id,
                    Incident.started_at < now,
                    (Incident.resolved_at.is_(None)) | (Incident.resolved_at >= prev_start),
                )
            )
        )
        rows.append(
            {
                "name": monitor.name[:100],
                "status": monitor.status,
                "this_week": {
                    **facts.summary_facts(this_week),
                    "incidents_started": sum(1 for i in incidents if i.started_at >= week_start),
                    "downtime_minutes": _downtime_minutes(incidents, week_start, now),
                },
                "previous_week": {
                    **facts.summary_facts(last_week),
                    "downtime_minutes": _downtime_minutes(incidents, prev_start, week_start),
                },
            }
        )

    data = {"period": "last 7 days", "monitors": rows}
    text = await _ask_model(llm, user, prompts.DIGEST_SYSTEM, data)
    result = DigestOut(digest=text, period_start=week_start, period_end=now, generated_at=now)
    await cache_set(key, result.model_dump_json(), DIGEST_TTL_SECONDS)
    return result
