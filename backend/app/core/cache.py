"""A small best-effort cache: Redis in real runs, a plain dict in tests.

"Best effort" means a broken cache never breaks a request. If Redis is down or REDIS_URL is
empty, we simply skip the cache and the database answers instead.
"""

import logging
import time
from typing import Protocol

import redis.asyncio as redis

from app.core.config import settings

logger = logging.getLogger(__name__)


class Cache(Protocol):
    async def get(self, key: str) -> str | None: ...
    async def set(self, key: str, value: str, ttl_seconds: int) -> None: ...
    async def delete(self, *keys: str) -> None: ...
    async def incr(self, key: str, ttl_seconds: int) -> int: ...


class InMemoryCache:
    def __init__(self) -> None:
        self._data: dict[str, tuple[str, float]] = {}

    async def get(self, key: str) -> str | None:
        item = self._data.get(key)
        if item is None:
            return None
        value, expires_at = item
        if time.monotonic() >= expires_at:
            del self._data[key]
            return None
        return value

    async def set(self, key: str, value: str, ttl_seconds: int) -> None:
        self._data[key] = (value, time.monotonic() + ttl_seconds)

    async def delete(self, *keys: str) -> None:
        for key in keys:
            self._data.pop(key, None)

    async def incr(self, key: str, ttl_seconds: int) -> int:
        now = time.monotonic()
        if len(self._data) > 10_000:
            # Rarely needed, but keeps a long-running process from growing forever.
            self._data = {k: v for k, v in self._data.items() if v[1] > now}
        item = self._data.get(key)
        if item is None or now >= item[1]:
            self._data[key] = ("1", now + ttl_seconds)
            return 1
        count = int(item[0]) + 1
        self._data[key] = (str(count), item[1])  # the expiry time stays the same
        return count


class RedisCache:
    def __init__(self, url: str) -> None:
        # Short timeouts: a slow cache must never make the page slower than no cache.
        self._client = redis.from_url(
            url, decode_responses=True, socket_connect_timeout=1, socket_timeout=1
        )

    async def get(self, key: str) -> str | None:
        return await self._client.get(key)

    async def set(self, key: str, value: str, ttl_seconds: int) -> None:
        await self._client.set(key, value, ex=ttl_seconds)

    async def delete(self, *keys: str) -> None:
        if keys:
            await self._client.delete(*keys)

    async def incr(self, key: str, ttl_seconds: int) -> int:
        async with self._client.pipeline(transaction=True) as pipe:
            pipe.incr(key)
            pipe.expire(key, ttl_seconds)
            count, _ = await pipe.execute()
        return int(count)

    async def close(self) -> None:
        await self._client.aclose()


_cache: Cache | None = None


def get_cache() -> Cache | None:
    """The shared cache, or None when REDIS_URL is empty (caching is then switched off)."""
    global _cache
    if _cache is None and settings.redis_url:
        _cache = RedisCache(settings.redis_url)
    return _cache


def set_cache(cache: Cache | None) -> None:
    """For tests: use this cache from now on."""
    global _cache
    _cache = cache


async def close_cache() -> None:
    global _cache
    if isinstance(_cache, RedisCache):
        await _cache.close()
    _cache = None


async def cache_get(key: str) -> str | None:
    cache = get_cache()
    if cache is None:
        return None
    try:
        return await cache.get(key)
    except Exception as error:
        logger.warning("Cache read failed; using the database: %s", error)
        return None


async def cache_set(key: str, value: str, ttl_seconds: int) -> None:
    cache = get_cache()
    if cache is None:
        return
    try:
        await cache.set(key, value, ttl_seconds)
    except Exception as error:
        logger.warning("Cache write failed: %s", error)


async def cache_delete(*keys: str) -> None:
    cache = get_cache()
    if cache is None:
        return
    try:
        await cache.delete(*keys)
    except Exception as error:
        logger.warning("Cache delete failed: %s", error)


async def cache_incr(key: str, ttl_seconds: int) -> int | None:
    """Add one to a counter. None means "no counter available" (the caller decides what to do)."""
    cache = get_cache()
    if cache is None:
        return None
    try:
        return await cache.incr(key, ttl_seconds)
    except Exception as error:
        logger.warning("Cache counter failed: %s", error)
        return None
