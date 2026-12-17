from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest

from app.core.cache import InMemoryCache, set_cache
from app.models import CheckRollupHourly, Incident, Monitor
from app.services.status_pages import overall_status

PASSWORD = "correct-horse-battery"


@pytest.fixture
async def headers(client):
    await client.post(
        "/api/v1/auth/register", json={"email": "owner@example.com", "password": PASSWORD}
    )
    response = await client.post(
        "/api/v1/auth/login", json={"email": "owner@example.com", "password": PASSWORD}
    )
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture
def cache():
    memory = InMemoryCache()
    set_cache(memory)
    yield memory
    set_cache(None)


async def make_monitor(client, headers, name="Internal API") -> str:
    response = await client.post(
        "/api/v1/monitors",
        json={"name": name, "url": "https://example.com/secret-health-path"},
        headers=headers,
    )
    return response.json()["id"]


async def make_page(client, headers, monitors, slug="acme", **extra):
    body = {"slug": slug, "title": "Acme", "monitors": monitors, **extra}
    response = await client.post("/api/v1/status-pages", json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


async def set_status(db, monitor_id: str, status: str) -> None:
    monitor = await db.get(Monitor, UUID(monitor_id))
    monitor.status = status
    await db.commit()


# ---- overall_status (pure function) ----


@pytest.mark.parametrize(
    ("statuses", "expected"),
    [
        ([], "unknown"),
        (["paused", "pending"], "unknown"),
        (["up", "up"], "operational"),
        (["up", "paused"], "operational"),
        (["up", "degraded"], "degraded"),
        (["up", "down"], "partial_outage"),
        (["degraded", "down"], "partial_outage"),
        (["down", "down"], "major_outage"),
        (["down", "paused"], "major_outage"),
    ],
)
def test_overall_status(statuses, expected):
    assert overall_status(statuses) == expected


# ---- the public route ----


async def test_public_page_needs_no_login(client, headers):
    monitor = await make_monitor(client, headers)
    await make_page(client, headers, [{"monitor_id": monitor}])
    response = await client.get("/api/v1/public/status/acme")  # no headers
    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=30"
    body = response.json()
    assert body["title"] == "Acme"
    assert body["monitors"][0]["name"] == "Internal API"


async def test_public_page_leaks_nothing_private(client, headers):
    monitor = await make_monitor(client, headers)
    await make_page(client, headers, [{"monitor_id": monitor}])
    text = (await client.get("/api/v1/public/status/acme")).text
    assert "secret-health-path" not in text
    assert "example.com" not in text
    assert monitor not in text
    assert "owner@example.com" not in text
    assert "user_id" not in text


async def test_display_name_replaces_internal_name(client, headers):
    monitor = await make_monitor(client, headers, "prod-db-eu-1")
    await make_page(client, headers, [{"monitor_id": monitor, "display_name": "Database"}])
    text = (await client.get("/api/v1/public/status/acme")).text
    assert "Database" in text
    assert "prod-db-eu-1" not in text


@pytest.mark.parametrize("slug", ["missing", "UPPER", "bad_slug", "a" * 80, "x"])
async def test_unknown_or_malformed_slug_is_404(client, slug):
    response = await client.get(f"/api/v1/public/status/{slug}")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


async def test_private_page_looks_missing(client, headers):
    await make_page(client, headers, [], is_public=False)
    private = await client.get("/api/v1/public/status/acme")
    missing = await client.get("/api/v1/public/status/nothing-here")
    assert private.status_code == missing.status_code == 404
    assert private.json() == missing.json()


async def test_status_and_overall_follow_the_monitors(client, headers, db_session):
    up = await make_monitor(client, headers, "Web")
    down = await make_monitor(client, headers, "API")
    await make_page(client, headers, [{"monitor_id": up}, {"monitor_id": down}])
    await set_status(db_session, up, "UP")
    await set_status(db_session, down, "DOWN")
    body = (await client.get("/api/v1/public/status/acme")).json()
    assert [(m["name"], m["status"]) for m in body["monitors"]] == [("Web", "up"), ("API", "down")]
    assert body["overall_status"] == "partial_outage"


async def test_empty_page_is_unknown(client, headers):
    await make_page(client, headers, [])
    body = (await client.get("/api/v1/public/status/acme")).json()
    assert body["overall_status"] == "unknown"
    assert body["monitors"] == []
    assert body["incidents"] == []


async def test_daily_bars_cover_90_days_with_real_numbers(client, headers, db_session):
    monitor = await make_monitor(client, headers)
    await make_page(client, headers, [{"monitor_id": monitor}])
    now = datetime.now(UTC)
    yesterday = (now - timedelta(days=1)).replace(hour=10, minute=0, second=0, microsecond=0)
    db_session.add(
        CheckRollupHourly(
            monitor_id=UUID(monitor),
            hour=yesterday,
            checks=100,
            failures=5,
            avg_ms=100.0,
            p50_ms=90.0,
            p95_ms=150.0,
            p99_ms=200.0,
        )
    )
    await db_session.commit()

    body = (await client.get("/api/v1/public/status/acme")).json()
    days = body["monitors"][0]["days"]
    assert len(days) == 90
    assert days[-1]["date"] == now.date().isoformat()  # the last bar is today
    by_date = {d["date"]: d["uptime_percent"] for d in days}
    assert by_date[yesterday.date().isoformat()] == 95.0
    assert days[0]["uptime_percent"] is None  # no data is not "100% up"
    assert body["monitors"][0]["uptime_percent"] == 95.0


async def test_incidents_are_recent_or_open_and_safe(client, headers, db_session):
    monitor = await make_monitor(client, headers, "Web")
    other = await make_monitor(client, headers, "Not on the page")
    await make_page(client, headers, [{"monitor_id": monitor}])
    now = datetime.now(UTC)

    def incident(monitor_id, started, resolved, status):
        return Incident(
            monitor_id=UUID(monitor_id),
            started_at=started,
            resolved_at=resolved,
            status=status,
            cause="timeout",
            details={"error": "connect to 10.0.0.5 failed"},
            ai_summary="private notes",
        )

    db_session.add_all(
        [
            incident(monitor, now - timedelta(hours=1), None, "open"),
            incident(
                monitor, now - timedelta(days=2), now - timedelta(days=2, hours=-1), "resolved"
            ),
            incident(monitor, now - timedelta(days=30), now - timedelta(days=29), "resolved"),
            incident(other, now - timedelta(hours=2), None, "open"),
        ]
    )
    await db_session.commit()

    response = await client.get("/api/v1/public/status/acme")
    body = response.json()
    assert [i["status"] for i in body["incidents"]] == ["open", "resolved"]  # newest first
    assert all(i["monitor_name"] == "Web" for i in body["incidents"])
    for secret in ("timeout", "10.0.0.5", "private notes", "details", "cause"):
        assert secret not in response.text


# ---- caching ----


async def test_second_request_comes_from_cache(client, headers, db_session, cache):
    monitor = await make_monitor(client, headers)
    await make_page(client, headers, [{"monitor_id": monitor}])
    await set_status(db_session, monitor, "UP")
    first = (await client.get("/api/v1/public/status/acme")).json()
    assert first["monitors"][0]["status"] == "up"

    await set_status(db_session, monitor, "DOWN")
    second = (await client.get("/api/v1/public/status/acme")).json()
    assert second["monitors"][0]["status"] == "up"  # still the cached answer


async def test_editing_the_page_clears_the_cache(client, headers, cache):
    page = await make_page(client, headers, [])
    await client.get("/api/v1/public/status/acme")
    await client.patch(
        f"/api/v1/status-pages/{page['id']}", json={"title": "Renamed"}, headers=headers
    )
    assert (await client.get("/api/v1/public/status/acme")).json()["title"] == "Renamed"


async def test_making_page_private_takes_effect_at_once(client, headers, cache):
    page = await make_page(client, headers, [])
    assert (await client.get("/api/v1/public/status/acme")).status_code == 200
    await client.patch(
        f"/api/v1/status-pages/{page['id']}", json={"is_public": False}, headers=headers
    )
    assert (await client.get("/api/v1/public/status/acme")).status_code == 404


async def test_changing_slug_clears_the_old_address(client, headers, cache):
    page = await make_page(client, headers, [])
    await client.get("/api/v1/public/status/acme")
    await client.patch(
        f"/api/v1/status-pages/{page['id']}", json={"slug": "new-home"}, headers=headers
    )
    assert (await client.get("/api/v1/public/status/acme")).status_code == 404
    assert (await client.get("/api/v1/public/status/new-home")).status_code == 200


async def test_deleting_the_page_clears_the_cache(client, headers, cache):
    page = await make_page(client, headers, [])
    await client.get("/api/v1/public/status/acme")
    await client.delete(f"/api/v1/status-pages/{page['id']}", headers=headers)
    assert (await client.get("/api/v1/public/status/acme")).status_code == 404


async def test_misses_are_not_cached(client, cache):
    await client.get("/api/v1/public/status/ghost-page")
    assert await cache.get("status_page:ghost-page") is None
