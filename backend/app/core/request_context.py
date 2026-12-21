"""One id per request, and one access log line per request. Plain ASGI middleware."""

import logging
import re
import time
import uuid

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.logging import request_id_var

REQUEST_ID_HEADER = "X-Request-ID"
# Only plain, short ids are accepted from outside. Anything else is replaced, so nobody can
# put line breaks or huge text into our logs through this header.
_VALID_ID = re.compile(r"[A-Za-z0-9._-]{8,64}")
HEALTH_PATH = "/api/v1/health"

access_logger = logging.getLogger("app.access")


class RequestContextMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        incoming = Headers(scope=scope).get(REQUEST_ID_HEADER.lower())
        request_id = incoming if incoming and _VALID_ID.fullmatch(incoming) else uuid.uuid4().hex
        scope["request_id"] = request_id  # error handlers read it from here
        token = request_id_var.set(request_id)
        started = time.perf_counter()
        status = 500  # stays 500 if the app crashes before it can answer

        async def send_with_id(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                MutableHeaders(scope=message)[REQUEST_ID_HEADER] = request_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        finally:
            path: str = scope["path"]  # the query string is left out on purpose
            client = scope.get("client")
            if status >= 500:
                level = logging.ERROR
            elif path == HEALTH_PATH:
                level = logging.DEBUG  # uptime checks would fill the logs
            else:
                level = logging.INFO
            access_logger.log(
                level,
                "request",
                extra={
                    "method": scope["method"],
                    "path": path,
                    "status": status,
                    "duration_ms": round((time.perf_counter() - started) * 1000, 1),
                    "client_ip": client[0] if client else None,
                },
            )
            request_id_var.reset(token)
