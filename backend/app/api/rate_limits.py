"""Rate limits for the API, as FastAPI dependencies. All counters are fixed windows.

The client address is request.client.host. Behind a proxy or load balancer, start uvicorn with
--proxy-headers (and --forwarded-allow-ips set to the proxy), so that address is the real
visitor and not the proxy. Never trust X-Forwarded-For by hand: anyone can send that header.
"""

import hashlib

from fastapi import Request

from app.core.errors import AppError
from app.core.ratelimit import enforce_rate_limit
from app.core.security import decode_access_token

# (limit, window in seconds) is set in these constants so tests can lower them.
REGISTER_PER_HOUR = 10
LOGIN_PER_IP_15MIN = 30
LOGIN_PER_EMAIL_15MIN = 10
REFRESH_PER_MINUTE = 60
WRITE_PER_MINUTE = 120
READ_PER_MINUTE = 600
PUBLIC_PER_MINUTE = 120

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


async def limit_by_ip(request: Request, scope: str, limit: int, window_seconds: int) -> None:
    await enforce_rate_limit(scope, f"ip:{client_ip(request)}", limit, window_seconds)


async def limit_login_email(email: str) -> None:
    # Hashed, so no email address ends up in Redis keys or logs.
    digest = hashlib.sha256(email.lower().encode()).hexdigest()[:32]
    await enforce_rate_limit("login-email", digest, LOGIN_PER_EMAIL_15MIN, 900)


def _subject(request: Request) -> str:
    """The logged-in user if the token is valid, otherwise the IP address.

    A made-up token cannot create a fresh bucket for itself: an invalid token falls back to
    the IP bucket, which is the same for all of that visitor's requests.
    """
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() == "bearer" and token:
        try:
            return f"user:{decode_access_token(token)}"
        except AppError:
            pass
    return f"ip:{client_ip(request)}"


async def limit_api(request: Request) -> None:
    """Router-level limit for the signed-in API: writes are limited harder than reads."""
    if request.method in SAFE_METHODS:
        scope, limit = "api-read", READ_PER_MINUTE
    else:
        scope, limit = "api-write", WRITE_PER_MINUTE
    await enforce_rate_limit(scope, _subject(request), limit, 60)


async def limit_public(request: Request) -> None:
    await limit_by_ip(request, "public", PUBLIC_PER_MINUTE, 60)
