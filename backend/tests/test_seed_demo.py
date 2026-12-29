"""Tests for the demo data script (scripts/seed_demo.py)."""

from datetime import UTC, datetime

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import Incident, Monitor, StatusPage, User
from scripts import seed_demo as demo

NOW = datetime(2026, 6, 1, 12, 0, tzinfo=UTC)


def test_timeline_is_repeatable_and_has_the_planned_outage():
    spec = next(s for s in demo.SPECS if s.name == "API (production)")
    first = demo.build_timeline(spec, NOW, hours=48, step_minutes=15)
    second = demo.build_timeline(spec, NOW, hours=48, step_minutes=15)
    assert [(t, o.success, o.latency_ms) for t, o in first] == [
        (t, o.success, o.latency_ms) for t, o in second
    ]
    failures = [o for _, o in first if not o.success]
    assert failures
    assert {o.status_code for o in failures} == {503}
    # Oldest check first.
    assert first[0][0] < first[-1][0]


def test_every_monitor_has_a_unique_name():
    names = [s.name for s in demo.SPECS]
    assert len(names) == len(set(names))


def test_database_locality():
    assert demo.is_local_database("postgresql+asyncpg://u:p@127.0.0.1:5433/db")
    assert demo.is_local_database("postgresql+asyncpg://u:p@localhost/db")
    assert not demo.is_local_database("postgresql+asyncpg://u:p@db.example.com/db")


def test_refuses_production(monkeypatch):
    monkeypatch.setattr(demo.settings, "env", "production")
    assert "production" in demo.safety_problem(allow_remote_db=True)


def test_refuses_remote_database_unless_allowed(monkeypatch):
    monkeypatch.setattr(demo.settings, "env", "development")
    monkeypatch.setattr(demo.settings, "database_url", "postgresql+asyncpg://u:p@db.example.com/x")
    assert demo.safety_problem(allow_remote_db=False) is not None
    assert demo.safety_problem(allow_remote_db=True) is None


def test_argument_parsing():
    args = demo.parse_args(["--reset", "--hours", "40"])
    assert args.reset and not args.delete and args.hours == 40
    with pytest.raises(SystemExit):
        demo.parse_args(["--reset", "--delete"])


async def test_rejects_bad_ranges(engine):
    factory = async_sessionmaker(engine, expire_on_commit=False)
    with pytest.raises(demo.SeedError):
        await demo.seed_demo(factory, now=NOW, hours=1)
    with pytest.raises(demo.SeedError):
        await demo.seed_demo(factory, now=NOW, hours=48, step_minutes=0)


async def test_seed_builds_a_believable_world(engine, client):
    factory = async_sessionmaker(engine, expire_on_commit=False)
    now = datetime.now(UTC)
    report = await demo.seed_demo(factory, now=now, hours=36, step_minutes=15)

    assert report.monitors == 5
    assert report.checks > 0
    assert report.rollups > 0
    assert report.open_incidents == 1
    assert report.resolved_incidents == 1

    async with factory() as db:
        statuses = dict((await db.execute(select(Monitor.name, Monitor.status))).all())
        assert statuses["Marketing site"] == "UP"
        assert statuses["API (production)"] == "UP"
        assert statuses["Legacy service"] == "DOWN"
        assert statuses["Staging (paused)"] == "PAUSED"
        assert await db.scalar(select(func.count()).select_from(Incident)) == 2

    response = await client.get("/api/v1/public/status/demo")
    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "UptimeGlass Demo"
    assert len(body["monitors"]) == 4

    login = await client.post(
        "/api/v1/auth/login",
        json={"email": demo.DEMO_EMAIL, "password": demo.DEMO_PASSWORD},
    )
    assert login.status_code == 200


async def test_second_seed_is_refused_and_delete_cleans_up(engine):
    factory = async_sessionmaker(engine, expire_on_commit=False)
    await demo.seed_demo(factory, now=datetime.now(UTC), hours=36, step_minutes=30)
    with pytest.raises(demo.SeedError):
        await demo.seed_demo(factory, now=datetime.now(UTC), hours=36, step_minutes=30)

    async with factory() as db:
        assert await demo.delete_demo_user(db) is True
        assert await demo.delete_demo_user(db) is False
    async with factory() as db:
        for model in (User, Monitor, Incident, StatusPage):
            assert await db.scalar(select(func.count()).select_from(model)) == 0

    # After a delete the demo can be created again.
    report = await demo.seed_demo(factory, now=datetime.now(UTC), hours=36, step_minutes=30)
    assert report.monitors == 5
