import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.rate_limits import limit_api, limit_public
from app.api.v1 import (
    ai,
    alerts,
    analytics,
    auth,
    checks,
    health,
    incidents,
    monitors,
    public,
    status_pages,
    ws,
)
from app.core.cache import close_cache
from app.core.config import settings
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging
from app.core.request_context import RequestContextMiddleware
from app.core.security_headers import SecurityHeadersMiddleware
from app.db.session import SessionLocal, engine
from app.realtime.bus import close_bus
from app.worker.retention_loop import run_retention_loop
from app.worker.scheduler import run_forever
from app.worker.telegram_poller import run_telegram_polling

configure_logging()
logger = logging.getLogger(__name__)

# How long shutdown waits for the embedded worker to finish its current cycle.
WORKER_STOP_TIMEOUT_SECONDS = 30


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    stop_event = asyncio.Event()
    workers: list[asyncio.Task] = []
    # Embedded mode: the API process also runs the scheduler (single-service hosting).
    # Never in tests, so a test cannot start a background loop by accident.
    if settings.run_embedded_worker and settings.env != "test":
        workers.append(asyncio.create_task(run_forever(SessionLocal, stop_event)))
        workers.append(asyncio.create_task(run_telegram_polling(SessionLocal, stop_event)))
        workers.append(asyncio.create_task(run_retention_loop(SessionLocal, stop_event)))
        logger.info("Embedded worker started.")

    yield

    if workers:
        stop_event.set()
        try:
            await asyncio.wait_for(asyncio.gather(*workers), timeout=WORKER_STOP_TIMEOUT_SECONDS)
        except TimeoutError:
            logger.warning("Embedded worker did not stop in time.")
    await close_bus()
    await close_cache()
    await engine.dispose()


# The interactive docs are for development. Production does not publish a map of the API.
_docs_on = settings.env != "production"
app = FastAPI(
    title="UptimeGlass API",
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/docs" if _docs_on else None,
    redoc_url="/redoc" if _docs_on else None,
    openapi_url="/openapi.json" if _docs_on else None,
)
register_exception_handlers(app)

# Middleware order: the one added LAST is the outermost. CORS wraps the security headers, so
# even error responses (401, 429) carry the CORS headers and the browser can read them.
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,  # an exact list, never "*": cookies are involved
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["Retry-After", "X-Request-ID"],  # so the frontend can read them
    max_age=600,
)
# Outermost of all: every response, even a CORS refusal, gets a request id and a log line.
app.add_middleware(RequestContextMiddleware)

# Signed-in routes share one per-user limit (per IP when there is no valid token).
api_limits = [Depends(limit_api)]

# Every route lives under /api/v1.
app.include_router(health.router, prefix="/api/v1")
app.include_router(auth.router, prefix="/api/v1")
app.include_router(monitors.router, prefix="/api/v1", dependencies=api_limits)
app.include_router(incidents.router, prefix="/api/v1", dependencies=api_limits)
app.include_router(alerts.router, prefix="/api/v1", dependencies=api_limits)
app.include_router(analytics.router, prefix="/api/v1", dependencies=api_limits)
app.include_router(checks.router, prefix="/api/v1", dependencies=api_limits)
app.include_router(ai.router, prefix="/api/v1")
app.include_router(status_pages.router, prefix="/api/v1", dependencies=api_limits)
app.include_router(public.router, prefix="/api/v1", dependencies=[Depends(limit_public)])
app.include_router(ws.router, prefix="/api/v1")
