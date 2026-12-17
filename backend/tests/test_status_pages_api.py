import pytest

PASSWORD = "correct-horse-battery"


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


async def make_monitor(client, headers, name="Site") -> str:
    response = await client.post(
        "/api/v1/monitors", json={"name": name, "url": "https://example.com"}, headers=headers
    )
    return response.json()["id"]


async def make_page(client, headers, slug="acme-status", **extra):
    body = {"slug": slug, "title": "Acme status", **extra}
    return await client.post("/api/v1/status-pages", json=body, headers=headers)


async def test_requires_login(client):
    assert (await client.get("/api/v1/status-pages")).status_code == 401
    assert (await client.post("/api/v1/status-pages", json={})).status_code == 401


async def test_create_and_read_back(client, headers):
    first = await make_monitor(client, headers, "API")
    second = await make_monitor(client, headers, "Website")
    response = await make_page(
        client,
        headers,
        description="Live status",
        monitors=[
            {"monitor_id": second},
            {"monitor_id": first, "display_name": "Public API"},
        ],
    )
    assert response.status_code == 201
    page = response.json()
    assert page["slug"] == "acme-status"
    assert page["is_public"] is True
    # The order we sent is the order we get back.
    assert [m["monitor_name"] for m in page["monitors"]] == ["Website", "API"]
    assert page["monitors"][1]["display_name"] == "Public API"
    assert [m["position"] for m in page["monitors"]] == [0, 1]

    fetched = await client.get(f"/api/v1/status-pages/{page['id']}", headers=headers)
    assert fetched.json() == page
    listed = await client.get("/api/v1/status-pages", headers=headers)
    assert [p["id"] for p in listed.json()["items"]] == [page["id"]]


@pytest.mark.parametrize(
    "slug",
    ["ab", "UPPER", "has space", "-lead", "trail-", "double--hyphen", "under_score", "a" * 41],
)
async def test_bad_slugs_are_rejected(client, headers, slug):
    response = await make_page(client, headers, slug=slug)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


@pytest.mark.parametrize("slug", ["admin", "api", "status", "login"])
async def test_reserved_slugs_are_rejected(client, headers, slug):
    assert (await make_page(client, headers, slug=slug)).status_code == 422


async def test_duplicate_slug_is_409_even_across_users(client, headers, other_headers):
    assert (await make_page(client, headers)).status_code == 201
    response = await make_page(client, other_headers)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "slug_taken"


async def test_page_limit(client, headers):
    for number in range(5):
        assert (await make_page(client, headers, slug=f"page-{number}")).status_code == 201
    response = await make_page(client, headers, slug="page-6")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "page_limit"


async def test_cannot_use_someone_elses_monitor(client, headers, other_headers):
    theirs = await make_monitor(client, other_headers)
    response = await make_page(client, headers, monitors=[{"monitor_id": theirs}])
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_monitors"


async def test_unknown_monitor_is_rejected(client, headers):
    missing = "00000000-0000-0000-0000-000000000000"
    response = await make_page(client, headers, monitors=[{"monitor_id": missing}])
    assert response.status_code == 422


async def test_duplicate_monitor_in_list_is_rejected(client, headers):
    monitor = await make_monitor(client, headers)
    response = await make_page(
        client, headers, monitors=[{"monitor_id": monitor}, {"monitor_id": monitor}]
    )
    assert response.status_code == 422


async def test_too_many_monitors_is_rejected(client, headers):
    monitor = await make_monitor(client, headers)
    # 21 entries; the limit is 20 (uniqueness is checked too, but length fails first or both).
    items = [{"monitor_id": monitor}] * 21
    assert (await make_page(client, headers, monitors=items)).status_code == 422


async def test_only_owner_can_see_change_or_delete(client, headers, other_headers):
    page = (await make_page(client, headers)).json()
    url = f"/api/v1/status-pages/{page['id']}"
    assert (await client.get(url, headers=other_headers)).status_code == 404
    assert (await client.patch(url, json={"title": "x"}, headers=other_headers)).status_code == 404
    assert (await client.delete(url, headers=other_headers)).status_code == 404
    assert (await client.get("/api/v1/status-pages", headers=other_headers)).json()["items"] == []


async def test_patch_changes_only_sent_fields(client, headers):
    page = (await make_page(client, headers, description="old")).json()
    url = f"/api/v1/status-pages/{page['id']}"
    response = await client.patch(url, json={"title": "New title"}, headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "New title"
    assert body["slug"] == "acme-status"
    assert body["description"] == "old"


async def test_patch_can_clear_description_but_not_title(client, headers):
    page = (await make_page(client, headers, description="old")).json()
    url = f"/api/v1/status-pages/{page['id']}"
    body = (
        await client.patch(url, json={"description": None, "title": None}, headers=headers)
    ).json()
    assert body["description"] is None
    assert body["title"] == "Acme status"  # null for a required field is ignored


async def test_patch_replaces_monitors_and_order(client, headers):
    first = await make_monitor(client, headers, "One")
    second = await make_monitor(client, headers, "Two")
    page = (await make_page(client, headers, monitors=[{"monitor_id": first}])).json()
    url = f"/api/v1/status-pages/{page['id']}"
    body = (
        await client.patch(
            url, json={"monitors": [{"monitor_id": second}, {"monitor_id": first}]}, headers=headers
        )
    ).json()
    assert [m["monitor_name"] for m in body["monitors"]] == ["Two", "One"]
    body = (await client.patch(url, json={"monitors": []}, headers=headers)).json()
    assert body["monitors"] == []


async def test_patch_slug_rules(client, headers):
    first = (await make_page(client, headers, slug="first-page")).json()
    await make_page(client, headers, slug="second-page")
    url = f"/api/v1/status-pages/{first['id']}"
    taken = await client.patch(url, json={"slug": "second-page"}, headers=headers)
    assert taken.status_code == 409
    same = await client.patch(url, json={"slug": "first-page"}, headers=headers)
    assert same.status_code == 200  # keeping your own slug is fine
    moved = await client.patch(url, json={"slug": "new-address"}, headers=headers)
    assert moved.json()["slug"] == "new-address"


async def test_delete_page(client, headers):
    page = (await make_page(client, headers)).json()
    url = f"/api/v1/status-pages/{page['id']}"
    assert (await client.delete(url, headers=headers)).status_code == 204
    assert (await client.get(url, headers=headers)).status_code == 404
    # The slug is free again.
    assert (await make_page(client, headers)).status_code == 201


async def test_deleting_a_monitor_removes_it_from_pages(client, headers):
    monitor = await make_monitor(client, headers)
    page = (await make_page(client, headers, monitors=[{"monitor_id": monitor}])).json()
    await client.delete(f"/api/v1/monitors/{monitor}", headers=headers)
    body = (await client.get(f"/api/v1/status-pages/{page['id']}", headers=headers)).json()
    assert body["monitors"] == []
