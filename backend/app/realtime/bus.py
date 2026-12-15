"""A tiny message bus: Redis pub/sub in real runs, a plain in-memory bus in tests.

Why Redis? The scheduler can run as its own process, so the process that records a check
is not always the one that holds the browser's WebSocket. Redis carries the message between
them. Messages are fire-and-forget: if nobody is listening, they are dropped. That is fine,
because the browser reloads its data when it (re)connects.
"""

import asyncio
import logging
from collections import defaultdict
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from typing import Protocol

import redis.asyncio as redis

from app.core.config import settings

logger = logging.getLogger(__name__)


class EventBus(Protocol):
    async def publish(self, channel: str, message: str) -> None: ...

    def subscribe(self, channel: str) -> AbstractAsyncContextManager[AsyncIterator[str]]: ...


class InMemoryBus:
    """Used in tests (no Redis needed). Works inside one process and one event loop only."""

    def __init__(self) -> None:
        self._queues: dict[str, set[asyncio.Queue[str]]] = defaultdict(set)

    async def publish(self, channel: str, message: str) -> None:
        for queue in list(self._queues.get(channel, ())):
            queue.put_nowait(message)

    @asynccontextmanager
    async def subscribe(self, channel: str) -> AsyncIterator[AsyncIterator[str]]:
        queue: asyncio.Queue[str] = asyncio.Queue()
        self._queues[channel].add(queue)

        async def messages() -> AsyncIterator[str]:
            while True:
                yield await queue.get()

        stream = messages()
        try:
            yield stream
        finally:
            await stream.aclose()
            self._queues[channel].discard(queue)
            if not self._queues[channel]:
                del self._queues[channel]

    def subscriber_count(self, channel: str) -> int:
        return len(self._queues.get(channel, ()))


class RedisBus:
    def __init__(self, url: str) -> None:
        # health_check_interval makes an idle subscription notice a dead connection.
        self._client = redis.from_url(
            url, decode_responses=True, socket_connect_timeout=3, health_check_interval=30
        )

    async def publish(self, channel: str, message: str) -> None:
        await self._client.publish(channel, message)

    @asynccontextmanager
    async def subscribe(self, channel: str) -> AsyncIterator[AsyncIterator[str]]:
        pubsub = self._client.pubsub()
        await pubsub.subscribe(channel)

        async def messages() -> AsyncIterator[str]:
            async for item in pubsub.listen():
                if item["type"] == "message":
                    yield item["data"]

        stream = messages()
        try:
            yield stream
        finally:
            try:
                await stream.aclose()
                await pubsub.unsubscribe(channel)
                await pubsub.aclose()
            except Exception:
                logger.warning("Could not close a Redis subscription cleanly.", exc_info=True)

    async def close(self) -> None:
        await self._client.aclose()


_bus: EventBus | None = None


def get_bus() -> EventBus | None:
    """The shared bus, or None when REDIS_URL is empty (live updates are then switched off)."""
    global _bus
    if _bus is None and settings.redis_url:
        _bus = RedisBus(settings.redis_url)
    return _bus


def set_bus(bus: EventBus | None) -> None:
    """For tests: use this bus from now on."""
    global _bus
    _bus = bus


async def close_bus() -> None:
    global _bus
    if isinstance(_bus, RedisBus):
        await _bus.close()
    _bus = None
