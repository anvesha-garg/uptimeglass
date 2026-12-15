"""The live-updates WebSocket.

Browsers cannot set an Authorization header on a WebSocket, and a token in the URL would end
up in server logs. So the first message the client sends is {"type": "auth", "token": "..."}.

Close codes (4000-4999 are free for applications to use):
  4400 first message was not valid      4401 bad or expired token (get a new one, reconnect)
  4408 no first message in time         1013 live updates are switched off on the server
"""

import asyncio
import contextlib
import logging
from datetime import UTC, datetime
from typing import Protocol

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.errors import AppError
from app.core.security import decode_access_token_claims
from app.realtime.bus import EventBus, get_bus
from app.realtime.events import channel_for

logger = logging.getLogger(__name__)

router = APIRouter(tags=["realtime"])

AUTH_TIMEOUT_SECONDS = 10
HEARTBEAT_SECONDS = 25  # proxies close connections that stay silent for too long


class Socket(Protocol):
    """The part of a WebSocket we use. Tests pass a simple fake."""

    async def accept(self) -> None: ...
    async def receive_json(self) -> object: ...
    async def receive_text(self) -> str: ...
    async def send_text(self, data: str) -> None: ...
    async def send_json(self, data: object) -> None: ...
    async def close(self, code: int = 1000, reason: str | None = None) -> None: ...


async def _close(ws: Socket, code: int, reason: str) -> None:
    # The client may already be gone. Closing twice must never raise.
    with contextlib.suppress(Exception):
        await ws.close(code=code, reason=reason)


async def serve_connection(
    ws: Socket,
    bus: EventBus | None,
    *,
    auth_timeout: float = AUTH_TIMEOUT_SECONDS,
    heartbeat: float = HEARTBEAT_SECONDS,
) -> None:
    await ws.accept()

    # 1. The first message must be the token, and it must arrive soon.
    try:
        first = await asyncio.wait_for(ws.receive_json(), timeout=auth_timeout)
    except TimeoutError:
        await _close(ws, 4408, "auth_timeout")
        return
    except WebSocketDisconnect:
        return
    except ValueError:  # not JSON
        await _close(ws, 4400, "bad_request")
        return
    token = first.get("token") if isinstance(first, dict) and first.get("type") == "auth" else None
    if not isinstance(token, str):
        await _close(ws, 4400, "bad_request")
        return
    try:
        user_id, expires_at = decode_access_token_claims(token)
    except AppError:
        await _close(ws, 4401, "unauthorized")
        return
    if bus is None:
        await _close(ws, 1013, "realtime_unavailable")
        return

    # 2. Subscribe BEFORE saying "ready", so no event can slip through in between.
    async with bus.subscribe(channel_for(user_id)) as messages:
        await ws.send_json({"type": "ready"})

        async def forward() -> None:
            async for message in messages:
                await ws.send_text(message)

        async def listen() -> None:
            # We ignore what the client says. Reading is how we notice it has gone away.
            while True:
                await ws.receive_text()

        async def keep_alive() -> None:
            while True:
                await asyncio.sleep(heartbeat)
                await ws.send_json({"type": "ping"})

        async def expire() -> None:
            # An access token lives 15 minutes. When it ends, so does this connection,
            # and the client reconnects with a fresh token.
            await asyncio.sleep(max(0.0, (expires_at - datetime.now(UTC)).total_seconds()))
            await _close(ws, 4401, "token_expired")

        tasks = [asyncio.create_task(job()) for job in (forward, listen, keep_alive, expire)]
        try:
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for task in tasks:
                task.cancel()
            results = await asyncio.gather(*tasks, return_exceptions=True)
            for outcome in results:
                # A disconnect is normal. Anything else is worth a log line.
                if isinstance(outcome, Exception) and not isinstance(
                    outcome, WebSocketDisconnect | RuntimeError
                ):
                    logger.warning("Live connection ended with an error: %r", outcome)


@router.websocket("/ws")
async def live_updates(websocket: WebSocket) -> None:
    await serve_connection(websocket, get_bus())
