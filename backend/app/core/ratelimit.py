"""A tiny fixed-window rate limiter on top of the best-effort cache.

If Redis is empty or down we do NOT block users (fail open), but we still count in this
process, so a broken cache cannot turn into unlimited paid AI calls. Phase 11 reuses this.
"""

import time

from app.core.cache import InMemoryCache, cache_incr
from app.core.errors import AppError

# Used only when the shared cache is unavailable.
_local = InMemoryCache()


async def enforce_rate_limit(scope: str, subject: str, limit: int, window_seconds: int) -> None:
    """Count one call for `subject` in `scope`. Raises 429 once the limit is passed."""
    now = time.time()
    # One counter per time window: the key changes when the window ends, so it resets itself.
    key = f"rl:{scope}:{subject}:{int(now // window_seconds)}"
    count = await cache_incr(key, window_seconds)
    if count is None:
        count = await _local.incr(key, window_seconds)
    if count > limit:
        retry_after = max(1, int(window_seconds - now % window_seconds))
        raise AppError(
            429,
            "rate_limited",
            "Too many AI requests. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )
