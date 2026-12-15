from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import CheckResult, Monitor, User
from app.services.checker import CheckOutcome
from app.worker.scheduler import MonitorSnapshot, run_cycle

NOW = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)


@pytest.fixture
def session_factory(engine):
    return async_sessionmaker(engine, expire_on_commit=False)


async def make_due_monitor(db) -> Monitor:
    user = User(email=f"{uuid4()}@example.com", password_hash="x")
    db.add(user)
    await db.commit()
    monitor = Monitor(
        user_id=user.id,
        name="Site",
        url="https://example.com",
        status="UP",
        next_check_at=NOW - timedelta(seconds=1),
    )
    db.add(monitor)
    await db.commit()
    return monitor


async def ok_checker(snapshot: MonitorSnapshot) -> CheckOutcome:
    return CheckOutcome(success=True, status_code=200, latency_ms=10)


async def no_alerts(session_factory, recorded) -> None:
    return None


async def test_every_recorded_check_is_published(db_session, session_factory):
    monitor = await make_due_monitor(db_session)
    published = []

    async def publisher(recorded) -> None:
        published.append(recorded)

    await run_cycle(session_factory, ok_checker, notifier=no_alerts, publisher=publisher, now=NOW)

    assert len(published) == 1
    assert published[0].user_id == monitor.user_id
    assert published[0].monitor_status == "UP"
    assert published[0].result.monitor_id == monitor.id


async def test_a_failing_publisher_never_stops_checking_or_alerts(db_session, session_factory):
    await make_due_monitor(db_session)
    alerted = []

    async def broken_publisher(recorded) -> None:
        raise RuntimeError("Redis is down")

    async def notifier(factory, recorded) -> None:
        alerted.append(recorded)

    await run_cycle(
        session_factory, ok_checker, notifier=notifier, publisher=broken_publisher, now=NOW
    )

    saved = await db_session.scalar(select(func.count()).select_from(CheckResult))
    assert saved == 1  # the result was saved
    assert len(alerted) == 1  # and the alert step still ran
