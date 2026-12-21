import json
import logging

import httpx
import pytest
from fastapi import FastAPI

from app.core import logging as app_logging
from app.core.errors import register_exception_handlers
from app.core.logging import (
    HANDLER_NAME,
    JsonFormatter,
    RequestIdFilter,
    TextFormatter,
    configure_logging,
    redact,
    request_id_var,
)
from app.core.request_context import REQUEST_ID_HEADER, RequestContextMiddleware


def make_record(message="hello", level=logging.INFO, exc_info=None, **extra):
    logger = logging.getLogger("test.logger")
    record = logger.makeRecord(
        "test.logger", level, __file__, 1, message, (), exc_info, extra=extra
    )
    RequestIdFilter().filter(record)
    return record


# ---- redaction ----


@pytest.mark.parametrize(
    "key", ["password", "access_token", "Authorization", "SET-COOKIE", "api_key", "jwt_secret"]
)
def test_sensitive_names_are_hidden(key):
    assert redact(key, "hunter2") == "[redacted]"


def test_normal_names_are_kept():
    assert redact("status", 200) == 200


# ---- JSON format ----


def test_json_line_has_the_standard_fields():
    token = request_id_var.set("req-12345678")
    try:
        line = JsonFormatter().format(make_record("Something happened"))
    finally:
        request_id_var.reset(token)
    data = json.loads(line)
    assert data["message"] == "Something happened"
    assert data["level"] == "INFO"
    assert data["logger"] == "test.logger"
    assert data["request_id"] == "req-12345678"
    assert data["ts"].endswith("+00:00")


def test_json_includes_extra_fields_and_redacts_secrets():
    data = json.loads(JsonFormatter().format(make_record(status=200, password="hunter2")))
    assert data["status"] == 200
    assert data["password"] == "[redacted]"
    assert "hunter2" not in json.dumps(data)


def test_json_is_one_line_even_with_line_breaks_in_values():
    line = JsonFormatter().format(make_record("a\nb", path="/x\r\n/y"))
    assert "\n" not in line and "\r" not in line
    assert json.loads(line)["message"] == "a\nb"


def test_json_has_the_exception():
    try:
        raise ValueError("boom")
    except ValueError:
        import sys

        record = make_record("failed", level=logging.ERROR, exc_info=sys.exc_info())
    data = json.loads(JsonFormatter().format(record))
    assert "ValueError: boom" in data["exception"]


def test_outside_a_request_the_id_is_a_dash():
    assert json.loads(JsonFormatter().format(make_record()))["request_id"] == "-"


# ---- text format ----


def test_text_line_has_level_id_and_extras():
    token = request_id_var.set("req-abcdefgh")
    try:
        line = TextFormatter().format(make_record("request", method="GET", status=200))
    finally:
        request_id_var.reset(token)
    assert "INFO [req-abcdefgh] test.logger: request" in line
    assert line.endswith("method=GET status=200")
    assert "\n" not in line


def test_text_keeps_injected_line_breaks_out():
    line = TextFormatter().format(make_record("one\nfake line", path="/a\nb"))
    assert "\n" not in line


def test_text_shows_the_traceback_after_the_summary():
    try:
        raise KeyError("missing")
    except KeyError:
        import sys

        record = make_record("failed", level=logging.ERROR, exc_info=sys.exc_info())
    head, _, trace = TextFormatter().format(record).partition("\n")
    assert "failed" in head
    assert "KeyError" in trace


# ---- configure_logging ----


def our_handlers():
    return [h for h in logging.getLogger().handlers if h.get_name() == HANDLER_NAME]


def test_configure_is_repeatable_and_leaves_other_handlers_alone():
    other = logging.NullHandler()
    logging.getLogger().addHandler(other)
    try:
        configure_logging()
        configure_logging()
        assert len(our_handlers()) == 1
        assert other in logging.getLogger().handlers
    finally:
        logging.getLogger().removeHandler(other)


def test_json_in_production_and_text_otherwise(monkeypatch):
    monkeypatch.setattr(app_logging.settings, "env", "production")
    configure_logging()
    assert isinstance(our_handlers()[0].formatter, JsonFormatter)
    monkeypatch.setattr(app_logging.settings, "env", "development")
    configure_logging()
    assert isinstance(our_handlers()[0].formatter, TextFormatter)


def test_uvicorn_uses_our_handler_and_its_access_log_is_off():
    configure_logging()
    assert logging.getLogger("uvicorn.error").propagate is True
    assert logging.getLogger("uvicorn.access").propagate is False
    assert logging.getLogger("httpx").level == logging.WARNING


# ---- the request middleware ----


async def test_every_response_gets_a_request_id(client):
    for path in ("/api/v1/health", "/api/v1/nope", "/api/v1/monitors"):  # 200, 404, 401
        response = await client.get(path)
        assert len(response.headers[REQUEST_ID_HEADER]) == 32


async def test_a_good_incoming_id_is_kept(client):
    response = await client.get("/api/v1/health", headers={REQUEST_ID_HEADER: "trace-abc-12345"})
    assert response.headers[REQUEST_ID_HEADER] == "trace-abc-12345"


@pytest.mark.parametrize("bad", ["short", "x" * 65, "has space in it!", "semi;colon-id-12"])
async def test_a_bad_incoming_id_is_replaced(client, bad):
    response = await client.get("/api/v1/health", headers={REQUEST_ID_HEADER: bad})
    assert response.headers[REQUEST_ID_HEADER] != bad
    assert len(response.headers[REQUEST_ID_HEADER]) == 32


async def test_the_id_is_on_cors_refusals_and_exposed_to_the_browser(client):
    refused = await client.options(
        "/api/v1/monitors",
        headers={"Origin": "https://evil.example.net", "Access-Control-Request-Method": "POST"},
    )
    assert REQUEST_ID_HEADER in refused.headers
    allowed = await client.get("/api/v1/health", headers={"Origin": "http://localhost:5173"})
    assert "x-request-id" in allowed.headers["access-control-expose-headers"].lower()


async def test_access_line_has_the_facts_but_not_the_query(client, caplog):
    caplog.set_level(logging.INFO, logger="app.access")
    response = await client.get("/api/v1/monitors?token=super-secret", headers={})
    record = next(r for r in caplog.records if r.name == "app.access")
    assert (record.method, record.path, record.status) == ("GET", "/api/v1/monitors", 401)
    assert record.duration_ms >= 0
    assert record.request_id == response.headers[REQUEST_ID_HEADER]
    assert "super-secret" not in str(record.__dict__)


async def test_health_checks_are_quiet(client, caplog):
    caplog.set_level(logging.INFO, logger="app.access")
    await client.get("/api/v1/health")
    assert [r for r in caplog.records if r.name == "app.access"] == []
    caplog.set_level(logging.DEBUG, logger="app.access")
    await client.get("/api/v1/health")
    assert len([r for r in caplog.records if r.name == "app.access"]) == 1


async def test_logs_from_inside_the_app_carry_the_request_id(client, caplog):
    caplog.set_level(logging.DEBUG, logger="app.core.ratelimit")
    from app.api import rate_limits

    original = rate_limits.REFRESH_PER_MINUTE
    rate_limits.REFRESH_PER_MINUTE = 1
    try:
        await client.post("/api/v1/auth/refresh")
        limited = await client.post("/api/v1/auth/refresh")
    finally:
        rate_limits.REFRESH_PER_MINUTE = original
    record = next(r for r in caplog.records if r.name == "app.core.ratelimit")
    assert record.request_id == limited.headers[REQUEST_ID_HEADER]


async def test_a_crash_is_a_clean_500_with_the_same_id_everywhere(caplog):
    app = FastAPI()
    app.add_middleware(RequestContextMiddleware)
    register_exception_handlers(app)

    @app.get("/boom")
    async def boom():
        raise RuntimeError("secret-internal-detail")

    caplog.set_level(logging.INFO)
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        response = await c.get("/boom")

    assert response.status_code == 500
    assert "secret-internal-detail" not in response.text
    request_id = response.headers[REQUEST_ID_HEADER]
    crash = next(r for r in caplog.records if r.name == "app.core.errors")
    access = next(r for r in caplog.records if r.name == "app.access")
    assert crash.request_id == request_id
    assert access.request_id == request_id
    assert (access.status, access.levelno) == (500, logging.ERROR)
