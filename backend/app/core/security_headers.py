"""Security headers on every HTTP response, as a plain ASGI middleware.

Plain ASGI (not BaseHTTPMiddleware) so streaming and WebSockets are never touched.
"""

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import settings

# The API only returns JSON, so it needs no scripts, styles, images or frames at all.
API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"

STATIC_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}

# Swagger and ReDoc load scripts and styles, so the strict CSP would break them.
DOCS_PATHS = ("/docs", "/redoc", "/openapi.json")

HSTS = "max-age=31536000; includeSubDomains"


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path: str = scope["path"]

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                # setdefault: a route that chose its own value (for example the public status
                # page cache) keeps it.
                for name, value in STATIC_HEADERS.items():
                    headers.setdefault(name, value)
                if not path.startswith(DOCS_PATHS):
                    headers.setdefault("Content-Security-Policy", API_CSP)
                if path.startswith("/api/"):
                    # Tokens and private data must not sit in a shared or browser cache.
                    headers.setdefault("Cache-Control", "no-store")
                if settings.env == "production":
                    headers.setdefault("Strict-Transport-Security", HSTS)
            await send(message)

        await self.app(scope, receive, send_with_headers)
