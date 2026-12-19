from app.core.config import settings
from app.core.security_headers import API_CSP

PASSWORD = "correct-horse-battery"


async def test_every_api_response_has_the_basic_headers(client):
    response = await client.get("/api/v1/health")
    h = response.headers
    assert h["x-content-type-options"] == "nosniff"
    assert h["x-frame-options"] == "DENY"
    assert h["referrer-policy"] == "no-referrer"
    assert h["content-security-policy"] == API_CSP
    assert "camera=()" in h["permissions-policy"]


async def test_error_responses_have_them_too(client):
    not_found = await client.get("/api/v1/nope")
    unauthorized = await client.get("/api/v1/monitors")
    for response in (not_found, unauthorized):
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["content-security-policy"] == API_CSP


async def test_api_responses_are_not_cached(client):
    response = await client.get("/api/v1/health")
    assert response.headers["cache-control"] == "no-store"
    login = await client.post(
        "/api/v1/auth/login", json={"email": "x@example.com", "password": PASSWORD}
    )
    assert login.headers["cache-control"] == "no-store"


async def test_a_route_that_chose_its_own_cache_rule_keeps_it(client):
    response = await client.get("/api/v1/public/status/nope")
    # A 404 has no custom rule, so no-store applies. The real page keeps max-age=30:
    # this is covered by test_public_status.py, which checks the header value.
    assert response.headers["cache-control"] == "no-store"


async def test_hsts_only_in_production(client, monkeypatch):
    assert "strict-transport-security" not in (await client.get("/api/v1/health")).headers
    monkeypatch.setattr(settings, "env", "production")
    response = await client.get("/api/v1/health")
    assert response.headers["strict-transport-security"].startswith("max-age=31536000")


async def test_docs_still_work_in_development(client):
    docs = await client.get("/docs")
    assert docs.status_code == 200
    assert "content-security-policy" not in docs.headers  # Swagger needs its scripts
    assert docs.headers["x-content-type-options"] == "nosniff"
    assert (await client.get("/openapi.json")).status_code == 200
