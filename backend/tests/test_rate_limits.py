import pytest

from app.api import rate_limits
from app.core.cache import set_cache

PASSWORD = "correct-horse-battery"


@pytest.fixture(autouse=True)
def no_shared_cache():
    set_cache(None)  # the in-process counters are used (and reset for every test)
    yield
    set_cache(None)


async def register(client, email="a@example.com"):
    return await client.post("/api/v1/auth/register", json={"email": email, "password": PASSWORD})


async def login(client, email="a@example.com", password=PASSWORD):
    return await client.post("/api/v1/auth/login", json={"email": email, "password": password})


async def headers_for(client, email):
    await register(client, email)
    token = (await login(client, email)).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def assert_limited(response):
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "rate_limited"
    assert int(response.headers["retry-after"]) >= 1


# ---- auth ----


async def test_register_is_limited_per_address(client, monkeypatch):
    monkeypatch.setattr(rate_limits, "REGISTER_PER_HOUR", 2)
    assert (await register(client, "a@example.com")).status_code == 201
    assert (await register(client, "b@example.com")).status_code == 201
    assert_limited(await register(client, "c@example.com"))


async def test_login_is_limited_per_address(client, monkeypatch):
    monkeypatch.setattr(rate_limits, "LOGIN_PER_IP_15MIN", 2)
    await register(client)
    assert (await login(client)).status_code == 200
    assert (await login(client, password="wrong-password")).status_code == 401
    assert_limited(await login(client))


async def test_login_is_limited_per_account(client, monkeypatch):
    monkeypatch.setattr(rate_limits, "LOGIN_PER_EMAIL_15MIN", 3)
    await register(client)
    await register(client, "other@example.com")
    for _ in range(3):
        assert (await login(client, password="wrong-password")).status_code == 401
    assert_limited(await login(client, password="wrong-password"))
    # Even the right password waits: otherwise guessing could not be stopped.
    assert_limited(await login(client))
    # Another account is not affected, and the email is compared in lowercase.
    assert (await login(client, "other@example.com")).status_code == 200
    assert_limited(await login(client, "A@Example.com"))


async def test_login_limit_comes_before_the_password_check(client, monkeypatch):
    monkeypatch.setattr(rate_limits, "LOGIN_PER_EMAIL_15MIN", 1)
    await login(client, "nobody@example.com")
    assert_limited(await login(client, "nobody@example.com"))


async def test_refresh_is_limited(client, monkeypatch):
    monkeypatch.setattr(rate_limits, "REFRESH_PER_MINUTE", 2)
    for _ in range(2):
        assert (await client.post("/api/v1/auth/refresh")).status_code == 401
    assert_limited(await client.post("/api/v1/auth/refresh"))


# ---- the signed-in API ----


async def test_writes_are_limited_per_user(client, monkeypatch):
    monkeypatch.setattr(rate_limits, "WRITE_PER_MINUTE", 3)
    alice = await headers_for(client, "alice@example.com")
    bob = await headers_for(client, "bob@example.com")
    bad = {"name": "x"}  # invalid on purpose: the limit counts the attempt, not the success

    for _ in range(3):
        response = await client.post("/api/v1/monitors", json=bad, headers=alice)
        assert response.status_code == 422
    assert_limited(await client.post("/api/v1/monitors", json=bad, headers=alice))

    # Reads have their own counter, and Bob has his own too.
    assert (await client.get("/api/v1/monitors", headers=alice)).status_code == 200
    assert (await client.post("/api/v1/monitors", json=bad, headers=bob)).status_code == 422


async def test_reads_are_limited_per_user(client, monkeypatch):
    monkeypatch.setattr(rate_limits, "READ_PER_MINUTE", 2)
    alice = await headers_for(client, "alice@example.com")
    for _ in range(2):
        assert (await client.get("/api/v1/monitors", headers=alice)).status_code == 200
    assert_limited(await client.get("/api/v1/monitors", headers=alice))


async def test_made_up_tokens_cannot_dodge_the_limit(client, monkeypatch):
    monkeypatch.setattr(rate_limits, "READ_PER_MINUTE", 2)
    codes = []
    for i in range(4):
        response = await client.get(
            "/api/v1/monitors", headers={"Authorization": f"Bearer fake-token-{i}"}
        )
        codes.append(response.status_code)
    assert codes == [401, 401, 429, 429]


async def test_ai_routes_keep_their_own_limit(client, monkeypatch):
    # The AI endpoints are not in the general limit (they have a stricter one of their own).
    monkeypatch.setattr(rate_limits, "READ_PER_MINUTE", 1)
    alice = await headers_for(client, "alice@example.com")
    for _ in range(3):
        assert (await client.get("/api/v1/ai/status", headers=alice)).status_code == 200


# ---- public and health ----


async def test_public_status_is_limited_per_address(client, monkeypatch):
    monkeypatch.setattr(rate_limits, "PUBLIC_PER_MINUTE", 2)
    for _ in range(2):
        assert (await client.get("/api/v1/public/status/nope")).status_code == 404
    assert_limited(await client.get("/api/v1/public/status/nope"))


async def test_health_is_never_limited(client, monkeypatch):
    monkeypatch.setattr(rate_limits, "READ_PER_MINUTE", 1)
    monkeypatch.setattr(rate_limits, "PUBLIC_PER_MINUTE", 1)
    for _ in range(5):
        assert (await client.get("/api/v1/health")).status_code == 200


# ---- when the cache is broken ----


class BrokenCache:
    async def get(self, key):
        raise ConnectionError("down")

    async def set(self, key, value, ttl_seconds):
        raise ConnectionError("down")

    async def delete(self, *keys):
        raise ConnectionError("down")

    async def incr(self, key, ttl_seconds):
        raise ConnectionError("down")


async def test_limits_still_work_when_redis_is_down(client, monkeypatch):
    set_cache(BrokenCache())
    monkeypatch.setattr(rate_limits, "REGISTER_PER_HOUR", 1)
    assert (await register(client, "a@example.com")).status_code == 201
    assert_limited(await register(client, "b@example.com"))
