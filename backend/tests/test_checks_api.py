from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest

from app.models import CheckResult

PASSWORD = "correct-horse-battery"
ZERO = "00000000-0000-0000-0000-000000000000"


async def make_user_headers(client, email: str) -> dict:
    await client.post("/api/v1/auth/register", json={"email": email, "password": PASSWORD})
    response = await client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture
async def headers(client):
    return await make_user_headers(client, "owner@example.com")


@pytest.fixture
async def other_headers(client):
    return await make_user_headers(client, "other@example.com")


async def make_monitor(client, headers) -> str:
    response = await client.post(
        "/api/v1/monitors", json={"name": "Site", "url": "https://example.com"}, headers=headers
    )
    return response.json()["id"]


async def add_check(db, monitor_id: str, minutes_ago: int, success=True, latency=100):
    db.add(
        CheckResult(
            monitor_id=UUID(monitor_id),
            checked_at=datetime.now(UTC) - timedelta(minutes=minutes_ago),
            success=success,
            status_code=200 if success else None,
            latency_ms=latency if success else None,
            error_type=None if success else "timeout",
            error_detail=None if success else "No answer within 10 seconds.",
        )
    )
    await db.commit()


async def test_requires_login(client):
    assert (await client.get(f"/api/v1/monitors/{ZERO}/checks")).status_code == 401


async def test_returns_the_newest_checks_first(client, headers, db_session):
    monitor = await make_monitor(client, headers)
    await add_check(db_session, monitor, minutes_ago=30, latency=300)
    await add_check(db_session, monitor, minutes_ago=10, success=False)
    await add_check(db_session, monitor, minutes_ago=20, latency=200)

    data = (await client.get(f"/api/v1/monitors/{monitor}/checks", headers=headers)).json()
    assert data["total"] == 3
    assert [item["latency_ms"] for item in data["items"]] == [None, 200, 300]
    failed = data["items"][0]
    assert failed["success"] is False
    assert failed["error_type"] == "timeout"
    assert failed["error_detail"] == "No answer within 10 seconds."


async def test_paging(client, headers, db_session):
    monitor = await make_monitor(client, headers)
    for minutes in range(1, 6):
        await add_check(db_session, monitor, minutes_ago=minutes)

    page = (
        await client.get(f"/api/v1/monitors/{monitor}/checks?limit=2&offset=4", headers=headers)
    ).json()
    assert page["total"] == 5
    assert len(page["items"]) == 1


async def test_only_this_monitors_checks_are_returned(client, headers, db_session):
    first = await make_monitor(client, headers)
    second = await make_monitor(client, headers)
    await add_check(db_session, first, minutes_ago=1)
    await add_check(db_session, second, minutes_ago=1)
    await add_check(db_session, second, minutes_ago=2)

    data = (await client.get(f"/api/v1/monitors/{first}/checks", headers=headers)).json()
    assert data["total"] == 1


async def test_an_empty_history_is_an_empty_list(client, headers):
    monitor = await make_monitor(client, headers)
    data = (await client.get(f"/api/v1/monitors/{monitor}/checks", headers=headers)).json()
    assert (data["items"], data["total"]) == ([], 0)


async def test_bad_paging_is_rejected(client, headers):
    monitor = await make_monitor(client, headers)
    base = f"/api/v1/monitors/{monitor}/checks"
    assert (await client.get(f"{base}?limit=0", headers=headers)).status_code == 422
    assert (await client.get(f"{base}?limit=101", headers=headers)).status_code == 422
    assert (await client.get(f"{base}?offset=-1", headers=headers)).status_code == 422


async def test_other_users_and_unknown_monitors_look_missing(client, headers, other_headers):
    monitor = await make_monitor(client, headers)
    assert (
        await client.get(f"/api/v1/monitors/{monitor}/checks", headers=other_headers)
    ).status_code == 404
    assert (await client.get(f"/api/v1/monitors/{ZERO}/checks", headers=headers)).status_code == 404
