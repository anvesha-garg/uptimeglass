import asyncio
import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.models import AlertChannel, Monitor, User
from app.realtime.bus import InMemoryBus, set_bus
from app.realtime.events import channel_for, publish_channel_updated, publish_recorded
from app.services.checker import CheckOutcome
from app.services.results import record_check
from app.worker.telegram_poller import process_updates

NOW = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
OK = CheckOutcome(success=True, status_code=200, latency_ms=120)
FAIL = CheckOutcome(success=False, error_type="timeout", error_detail="No answer.")


@pytest.fixture
def bus():
    live = InMemoryBus()
    set_bus(live)
    yield live
    set_bus(None)


async def make_monitor(db) -> Monitor:
    user = User(email=f"{uuid4()}@example.com", password_hash="x")
    db.add(user)
    await db.commit()
    monitor = Monitor(
        user_id=user.id,
        name="Site",
        url="https://example.com",
        status="UP",
        next_check_at=NOW,
    )
    db.add(monitor)
    await db.commit()
    return monitor


async def next_event(messages) -> dict:
    return json.loads(await asyncio.wait_for(anext(messages), timeout=1))


async def test_a_check_is_sent_to_its_owner(db_session, bus):
    monitor = await make_monitor(db_session)
    async with bus.subscribe(channel_for(monitor.user_id)) as messages:
        recorded = await record_check(db_session, monitor.id, OK, now=NOW)
        await publish_recorded(recorded)

        event = await next_event(messages)

    assert event["type"] == "check.recorded"
    assert event["data"]["monitor_id"] == str(monitor.id)
    assert event["data"]["status"] == "UP"
    assert event["data"]["success"] is True
    assert event["data"]["latency_ms"] == 120
    assert "at" in event


async def test_other_users_never_see_the_event(db_session, bus):
    monitor = await make_monitor(db_session)
    async with bus.subscribe(channel_for(uuid4())) as stranger:
        recorded = await record_check(db_session, monitor.id, OK, now=NOW)
        await publish_recorded(recorded)
        with pytest.raises(TimeoutError):
            await asyncio.wait_for(anext(stranger), timeout=0.05)


async def test_an_incident_is_announced_when_it_opens_and_when_it_resolves(db_session, bus):
    monitor = await make_monitor(db_session)
    async with bus.subscribe(channel_for(monitor.user_id)) as messages:
        # Three failures in a row take the monitor DOWN and open one incident.
        for step in range(3):
            recorded = await record_check(
                db_session, monitor.id, FAIL, now=NOW + timedelta(seconds=step)
            )
            await publish_recorded(recorded)
        names = [(await next_event(messages))["type"] for _ in range(4)]
        assert names == ["check.recorded"] * 3 + ["incident.opened"]

        # Two successes in a row recover it and resolve the incident.
        for step in range(2):
            recorded = await record_check(
                db_session, monitor.id, OK, now=NOW + timedelta(minutes=1, seconds=step)
            )
            await publish_recorded(recorded)
        names = [(await next_event(messages))["type"] for _ in range(3)]
        assert names == ["check.recorded", "check.recorded", "incident.resolved"]


async def test_the_status_in_the_event_is_the_new_status(db_session, bus):
    monitor = await make_monitor(db_session)
    async with bus.subscribe(channel_for(monitor.user_id)) as messages:
        for step in range(3):
            recorded = await record_check(
                db_session, monitor.id, FAIL, now=NOW + timedelta(seconds=step)
            )
            await publish_recorded(recorded)
        events = [await next_event(messages) for _ in range(4)]
    assert events[2]["data"]["status"] == "DOWN"
    assert events[3]["data"]["cause"] == "timeout"


async def test_a_broken_bus_never_raises(db_session):
    class BrokenBus:
        async def publish(self, channel, message):
            raise ConnectionError("Redis is down")

        def subscribe(self, channel):
            raise NotImplementedError

    set_bus(BrokenBus())
    try:
        monitor = await make_monitor(db_session)
        recorded = await record_check(db_session, monitor.id, OK, now=NOW)
        await publish_recorded(recorded)  # must not raise
    finally:
        set_bus(None)


async def test_without_a_bus_publishing_does_nothing(db_session):
    set_bus(None)  # REDIS_URL is empty in tests, so there is no bus
    monitor = await make_monitor(db_session)
    recorded = await record_check(db_session, monitor.id, OK, now=NOW)
    await publish_recorded(recorded)


async def test_publish_channel_updated(bus):
    user_id, channel_id = uuid4(), uuid4()
    async with bus.subscribe(channel_for(user_id)) as messages:
        await publish_channel_updated(user_id, channel_id)
        event = await next_event(messages)
    assert event["type"] == "channel.updated"
    assert event["data"] == {"channel_id": str(channel_id)}


async def test_linking_telegram_reports_which_channel_was_linked(db_session):
    user = User(email=f"{uuid4()}@example.com", password_hash="x")
    db_session.add(user)
    await db_session.commit()
    channel = AlertChannel(
        user_id=user.id,
        type="telegram",
        config={"link_code": "abc123", "chat_id": None},
        is_verified=False,
    )
    db_session.add(channel)
    await db_session.commit()

    update = {
        "update_id": 1,
        "message": {"text": "/start abc123", "chat": {"id": 99, "type": "private"}},
    }
    linked_channels: list = []
    await process_updates(db_session, [update], linked_channels)

    assert linked_channels == [(user.id, channel.id)]
