"""Logging setup: readable lines in development, one JSON object per line in production.

Every line carries the request id of the request that caused it, so one id finds the whole
story in the logs. Values under sensitive names (password, token, ...) are never printed.
"""

import json
import logging
import sys
from contextvars import ContextVar
from datetime import UTC, datetime

from app.core.config import settings

# Set by the request middleware for the length of one request.
request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)

HANDLER_NAME = "uptimeglass"
SENSITIVE_WORDS = ("password", "token", "secret", "authorization", "cookie", "api_key", "apikey")

# Everything a normal LogRecord already has. Other attributes came from `extra={...}`.
_STANDARD_FIELDS = set(logging.LogRecord("", 0, "", 0, "", (), None).__dict__) | {
    "message",
    "asctime",
    "request_id",
    "color_message",  # uvicorn adds a copy of the message with terminal colour codes
}


def redact(key: str, value: object) -> object:
    """Hide the value when its NAME looks sensitive."""
    if any(word in key.lower() for word in SENSITIVE_WORDS):
        return "[redacted]"
    return value


def extra_fields(record: logging.LogRecord) -> dict[str, object]:
    return {
        key: redact(key, value)
        for key, value in record.__dict__.items()
        if key not in _STANDARD_FIELDS and not key.startswith("_")
    }


def _one_line(text: str) -> str:
    # A visitor can put line breaks into a URL. One event must stay one line.
    return text.replace("\r", "\\r").replace("\n", "\\n")


class RequestIdFilter(logging.Filter):
    """Puts the current request id on every record (or "-" outside a request)."""

    def filter(self, record: logging.LogRecord) -> bool:
        if not getattr(record, "request_id", None):
            record.request_id = request_id_var.get() or "-"
        return True


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        data: dict[str, object] = {
            "ts": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": getattr(record, "request_id", "-"),
        }
        data.update(extra_fields(record))
        if record.exc_info:
            data["exception"] = self.formatException(record.exc_info)
        # ensure_ascii and json escaping make injected line breaks harmless.
        return json.dumps(data, default=str, ensure_ascii=True)


class TextFormatter(logging.Formatter):
    def __init__(self) -> None:
        super().__init__("%(asctime)s %(levelname)s [%(request_id)s] %(name)s: %(message)s")

    def format(self, record: logging.LogRecord) -> str:
        if not hasattr(record, "request_id"):
            record.request_id = "-"
        # Format without the traceback first, so the summary stays one line.
        exc_info = record.exc_info
        record.exc_info = None
        try:
            head = _one_line(super().format(record))
        finally:
            record.exc_info = exc_info
        extras = " ".join(f"{k}={_one_line(str(v))}" for k, v in extra_fields(record).items())
        text = f"{head} {extras}".rstrip()
        if exc_info:
            text += "\n" + self.formatException(exc_info)  # tracebacks are useful in development
        return text


def configure_logging() -> None:
    """Safe to call more than once: it replaces its own handler and nothing else."""
    root = logging.getLogger()
    for existing in list(root.handlers):
        if existing.get_name() == HANDLER_NAME:
            root.removeHandler(existing)

    handler = logging.StreamHandler(sys.stdout)  # stdout: hosting platforms collect it
    handler.set_name(HANDLER_NAME)
    handler.addFilter(RequestIdFilter())
    handler.setFormatter(JsonFormatter() if settings.env == "production" else TextFormatter())
    root.addHandler(handler)
    root.setLevel(logging.INFO)

    # uvicorn sets up its own handlers; make it use ours so every line has one format.
    for name in ("uvicorn", "uvicorn.error"):
        logger = logging.getLogger(name)
        logger.handlers.clear()
        logger.propagate = True
    # Our request middleware writes a better access line (with the request id).
    access = logging.getLogger("uvicorn.access")
    access.handlers.clear()
    access.propagate = False

    # These log full URLs of the sites people monitor. Warnings and errors only.
    for name in ("httpx", "httpcore"):
        logging.getLogger(name).setLevel(logging.WARNING)
