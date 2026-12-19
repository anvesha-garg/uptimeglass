import pytest
from pydantic import ValidationError

from app.core.config import Settings

ALLOWED = "http://localhost:5173"
EVIL = "https://evil.example.net"


def make(origin: str) -> Settings:
    return Settings(_env_file=None, env="test", database_url="x", frontend_origin=origin)


# ---- the setting ----


def test_one_origin():
    assert make("https://app.example.com").cors_origins == ["https://app.example.com"]


def test_several_origins_and_tidy_values():
    origins = make(" https://a.example.com/ , http://localhost:5173 ").cors_origins
    assert origins == ["https://a.example.com", "http://localhost:5173"]


@pytest.mark.parametrize(
    "bad",
    [
        "*",
        "",
        " , ",
        "app.example.com",
        "https://*.example.com",
        "https://a.com/path",
        "ftp://a.com",
    ],
)
def test_bad_origins_stop_the_app_from_starting(bad):
    with pytest.raises(ValidationError):
        make(bad)


# ---- the middleware ----


async def test_the_frontend_origin_may_call_with_cookies(client):
    response = await client.options(
        "/api/v1/monitors",
        headers={
            "Origin": ALLOWED,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == ALLOWED
    assert response.headers["access-control-allow-credentials"] == "true"
    assert "POST" in response.headers["access-control-allow-methods"]


async def test_another_origin_is_refused(client):
    preflight = await client.options(
        "/api/v1/monitors",
        headers={"Origin": EVIL, "Access-Control-Request-Method": "POST"},
    )
    assert preflight.status_code == 400
    assert "access-control-allow-origin" not in preflight.headers

    simple = await client.get("/api/v1/health", headers={"Origin": EVIL})
    assert "access-control-allow-origin" not in simple.headers
    # Without Allow-Origin the browser refuses to hand the response to the other site's script.


async def test_odd_headers_and_methods_are_not_allowed(client):
    response = await client.options(
        "/api/v1/monitors",
        headers={
            "Origin": ALLOWED,
            "Access-Control-Request-Method": "TRACE",
            "Access-Control-Request-Headers": "x-evil",
        },
    )
    assert response.status_code == 400


async def test_errors_carry_cors_headers_and_expose_retry_after(client):
    response = await client.get("/api/v1/monitors", headers={"Origin": ALLOWED})
    assert response.status_code == 401
    assert response.headers["access-control-allow-origin"] == ALLOWED
    assert "retry-after" in response.headers.get("access-control-expose-headers", "").lower()
