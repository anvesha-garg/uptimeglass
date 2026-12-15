import asyncio
import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import jwt
import pytest
from fastapi import WebSocketDisconnect
from starlette.testclient import TestClient

from app.api.v1.ws import serve_connection
from app.core.config import settings
from app.core.security import create_access_token
from app.main import app
from app.realtime.bus import InMemoryBus, set_bus
from app.realtime.events import channel_for, make_event

DISCONNECT = object()


class FakeSocket:
    """Stands in for a browser connection. Messages "from the browser" go in `incoming`."""

    def __init__(self) -> None:
        self.incoming: asyncio.Queue = asyncio.Queue()
        self.sent: list[dict] = []
        self.closed: tuple[int, str | None] | None = None

    async def accept(self) -> None:
        pass

    async def receive_text(self) -> str:
        item = await self.incoming.get()
        if item is DISCONNECT:
            raise WebSocketDisconnect(1000)
        return item

    async def receive_json(self):
        return json.loads(await self.receive_text())

    async def send_text(self, data: str) -> None:
        self.sent.append(json.loads(data))

    async def send_json(self, data) -> None:
        self.sent.append(data)

    async def close(self, code: int = 1000, reason: str | None = None) -> None:
        self.closed = (code, reason)
        self.incoming.put_nowait(DISCONNECT)  # a closed connection reads as "disconnected"

    def say_auth(self, token: str) -> None:
        self.incoming.put_nowait(json.dumps({"type": "auth", "token": token}))


async def until(condition, timeout: float = 2.0) -> None:
    async with asyncio.timeout(timeout):
        while not condition():
            await asyncio.sleep(0.01)


def start(ws: FakeSocket, bus, **options) -> asyncio.Task:
    return asyncio.create_task(serve_connection(ws, bus, **options))


async def test_a_valid_token_gets_ready_and_then_its_events():
    bus, user_id, ws = InMemoryBus(), uuid4(), FakeSocket()
    task = start(ws, bus)
    ws.say_auth(create_access_token(user_id))
    await until(lambda: ws.sent == [{"type": "ready"}])

    await bus.publish(channel_for(user_id), make_event("check.recorded", {"monitor_id": "m1"}))
    await until(lambda: len(ws.sent) == 2)
    assert ws.sent[1]["type"] == "check.recorded"
    assert ws.sent[1]["data"] == {"monitor_id": "m1"}

    ws.incoming.put_nowait(DISCONNECT)  # the browser goes away
    await asyncio.wait_for(task, timeout=2)
    assert bus.subscriber_count(channel_for(user_id)) == 0  # nothing is left behind


async def test_events_of_other_users_are_not_delivered():
    bus, ws = InMemoryBus(), FakeSocket()
    task = start(ws, bus)
    ws.say_auth(create_access_token(uuid4()))
    await until(lambda: ws.sent == [{"type": "ready"}])

    await bus.publish(channel_for(uuid4()), make_event("check.recorded", {}))
    await asyncio.sleep(0.05)
    assert ws.sent == [{"type": "ready"}]

    ws.incoming.put_nowait(DISCONNECT)
    await asyncio.wait_for(task, timeout=2)


async def test_a_bad_token_is_refused():
    ws = FakeSocket()
    task = start(ws, InMemoryBus())
    ws.say_auth("not-a-real-token")
    await asyncio.wait_for(task, timeout=2)
    assert ws.closed == (4401, "unauthorized")
    assert ws.sent == []


async def test_an_expired_token_is_refused():
    expired = jwt.encode(
        {"sub": str(uuid4()), "type": "access", "exp": datetime.now(UTC) - timedelta(minutes=1)},
        settings.jwt_secret,
        algorithm="HS256",
    )
    ws = FakeSocket()
    task = start(ws, InMemoryBus())
    ws.say_auth(expired)
    await asyncio.wait_for(task, timeout=2)
    assert ws.closed == (4401, "unauthorized")


@pytest.mark.parametrize(
    "first_message",
    ["not json at all", json.dumps({"type": "hello"}), json.dumps({"type": "auth"}), "[1, 2]"],
)
async def test_a_wrong_first_message_is_a_bad_request(first_message):
    ws = FakeSocket()
    task = start(ws, InMemoryBus())
    ws.incoming.put_nowait(first_message)
    await asyncio.wait_for(task, timeout=2)
    assert ws.closed == (4400, "bad_request")


async def test_a_silent_client_is_dropped():
    ws = FakeSocket()
    await serve_connection(ws, InMemoryBus(), auth_timeout=0.05)
    assert ws.closed == (4408, "auth_timeout")


async def test_the_connection_ends_when_the_token_expires():
    bus, user_id, ws = InMemoryBus(), uuid4(), FakeSocket()
    token = jwt.encode(
        {"sub": str(user_id), "type": "access", "exp": datetime.now(UTC) + timedelta(seconds=1)},
        settings.jwt_secret,
        algorithm="HS256",
    )
    task = start(ws, bus)
    ws.say_auth(token)
    await until(lambda: ws.sent == [{"type": "ready"}])

    await asyncio.wait_for(task, timeout=3)
    assert ws.closed == (4401, "token_expired")
    assert bus.subscriber_count(channel_for(user_id)) == 0


async def test_without_a_bus_the_client_is_told_to_try_later():
    ws = FakeSocket()
    task = start(ws, None)
    ws.say_auth(create_access_token(uuid4()))
    await asyncio.wait_for(task, timeout=2)
    assert ws.closed == (1013, "realtime_unavailable")


async def test_a_ping_is_sent_now_and_then():
    ws = FakeSocket()
    task = start(ws, InMemoryBus(), heartbeat=0.05)
    ws.say_auth(create_access_token(uuid4()))
    await until(lambda: {"type": "ping"} in ws.sent)

    ws.incoming.put_nowait(DISCONNECT)
    await asyncio.wait_for(task, timeout=2)


# ---------- the real route, through Starlette's test client ----------


@pytest.fixture
def live_bus():
    set_bus(InMemoryBus())
    yield
    set_bus(None)


def test_the_route_refuses_a_bad_token():
    with TestClient(app) as client, client.websocket_connect("/api/v1/ws") as ws:
        ws.send_json({"type": "auth", "token": "junk"})
        with pytest.raises(WebSocketDisconnect) as error:
            ws.receive_json()
    assert error.value.code == 4401


def test_the_route_says_ready_for_a_good_token(live_bus):
    with TestClient(app) as client, client.websocket_connect("/api/v1/ws") as ws:
        ws.send_json({"type": "auth", "token": create_access_token(uuid4())})
        assert ws.receive_json() == {"type": "ready"}
