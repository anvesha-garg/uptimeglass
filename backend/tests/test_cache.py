import asyncio

from app.core import cache as cache_module
from app.core.cache import InMemoryCache, cache_delete, cache_get, cache_set, set_cache


async def test_set_get_delete():
    memory = InMemoryCache()
    await memory.set("a", "1", 10)
    assert await memory.get("a") == "1"
    await memory.delete("a", "missing")
    assert await memory.get("a") is None


async def test_entries_expire():
    memory = InMemoryCache()
    await memory.set("a", "1", 0)
    await asyncio.sleep(0.01)
    assert await memory.get("a") is None


async def test_helpers_do_nothing_without_a_cache():
    set_cache(None)  # REDIS_URL is empty in tests, so there is no cache
    assert await cache_get("a") is None
    await cache_set("a", "1", 5)
    await cache_delete("a")


class BrokenCache:
    async def get(self, key):
        raise ConnectionError("redis is down")

    async def set(self, key, value, ttl_seconds):
        raise ConnectionError("redis is down")

    async def delete(self, *keys):
        raise ConnectionError("redis is down")


async def test_a_broken_cache_never_raises():
    set_cache(BrokenCache())
    try:
        assert await cache_get("a") is None
        await cache_set("a", "1", 5)
        await cache_delete("a")
    finally:
        set_cache(None)


async def test_close_cache_resets_it():
    set_cache(InMemoryCache())
    await cache_module.close_cache()
    assert cache_module._cache is None
