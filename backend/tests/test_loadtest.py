import json

import httpx
import pytest

from app.api import rate_limits
from app.main import app
from scripts import loadtest
from scripts.loadtest import Result, evaluate, is_local, percentile


def result(name, statuses, latency=10.0, errors=0):
    r = Result(name, elapsed_s=1.0)
    for status, count in statuses.items():
        for _ in range(count):
            r.add(status, latency)
    r.network_errors += errors
    return r


# ---- helpers ----


def test_percentile_uses_nearest_rank():
    values = [float(n) for n in range(1, 101)]
    assert percentile(values, 50) == 50
    assert percentile(values, 95) == 95
    assert percentile(values, 100) == 100
    assert percentile([7.0], 99) == 7.0
    assert percentile([], 95) is None


@pytest.mark.parametrize(
    ("url", "local"),
    [
        ("http://127.0.0.1:8000", True),
        ("http://localhost:8000", True),
        ("https://uptimeglass.example.com", False),
        ("http://10.0.0.5", False),
    ],
)
def test_only_local_addresses_are_local(url, local):
    assert is_local(url) is local


def test_summary_is_plain_json():
    r = result("health", {200: 9, 503: 1})
    summary = r.summary()
    assert summary["requests"] == 10
    assert summary["statuses"] == {"200": 9, "503": 1}
    assert summary["p95_ms"] == 10.0
    json.dumps(summary)  # must not raise


def test_a_result_with_no_data_still_summarises():
    assert Result("x").summary()["p50_ms"] is None


# ---- the pass or fail rules ----


def test_healthy_runs_pass():
    results = [
        result("health", {200: 100}),
        result("reads", {200: 50}),
        result("abuse", {401: 10, 429: 200}),
    ]
    assert evaluate(results, 500) == []


def test_server_errors_fail_every_scenario():
    problems = evaluate([result("abuse", {429: 5, 500: 1})], 500)
    assert any("server errors" in p for p in problems)


def test_network_errors_fail():
    assert any("network" in p for p in evaluate([result("health", {200: 5}, errors=2)], 500))


def test_health_must_answer_200_and_be_fast():
    assert any("not 200" in p for p in evaluate([result("health", {200: 5, 429: 1})], 500))
    assert any("p95" in p for p in evaluate([result("health", {200: 5}, latency=900)], 500))


def test_reads_must_stay_under_the_limit():
    assert any("rate limit" in p for p in evaluate([result("reads", {200: 5, 429: 3})], 500))
    assert any("no successful" in p for p in evaluate([result("reads", {401: 3})], 500))


def test_abuse_must_be_stopped_quickly():
    assert any("never answered 429" in p for p in evaluate([result("abuse", {401: 50})], 500))
    assert any("accepted" in p for p in evaluate([result("abuse", {200: 1, 429: 5})], 500))
    slow = result("abuse", {401: 3, 429: 5}, latency=900)
    assert any("slow" in p for p in evaluate([slow], 500))


def test_no_requests_is_a_failure():
    assert evaluate([Result("health")], 500) == ["health: no requests were made"]


# ---- the scenarios, run against the real app inside the test process ----


@pytest.fixture
async def asgi_client(engine, client):
    # `client` already points the app at the test database. Reuse the same app.
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def test_health_scenario_gets_only_200(asgi_client):
    r = await loadtest.scenario_health(asgi_client, workers=3, duration_s=0.4)
    assert r.requests > 0
    assert set(r.statuses) == {200}
    assert evaluate([r], 5000) == []


async def test_reads_scenario_creates_a_user_and_reads(asgi_client):
    r = await loadtest.scenario_reads(asgi_client, workers=4, duration_s=0.6, rps=5)
    assert r.statuses[200] >= 1
    assert 429 not in r.statuses


async def test_abuse_scenario_is_stopped_by_the_limiter(asgi_client, monkeypatch):
    monkeypatch.setattr(rate_limits, "LOGIN_PER_EMAIL_15MIN", 3)
    r = await loadtest.scenario_abuse(asgi_client, workers=3, duration_s=0.8)
    assert r.statuses[429] >= 1
    assert r.statuses[401] == 3
    assert r.server_errors == 0
    assert evaluate([r], 5000) == []


# ---- the command line ----


async def test_remote_servers_are_refused_without_the_flag(capsys):
    args = loadtest.parse_args(["--base-url", "https://uptimeglass.example.com"])
    assert await loadtest.main_async(args) == 2
    assert "--allow-remote" in capsys.readouterr().err


async def test_an_unreachable_server_is_a_clean_failure(capsys):
    base = ["--base-url", "http://127.0.0.1:9", "--duration", "0.2"]
    # health: every request fails, so the checks fail (exit 1)
    assert await loadtest.main_async(loadtest.parse_args([*base, "--scenario", "health"])) == 1
    assert "FAILED" in capsys.readouterr().out
    # reads: the test user cannot even be created, so the test cannot run (exit 2)
    assert await loadtest.main_async(loadtest.parse_args([*base, "--scenario", "reads"])) == 2
    assert "Could not run the test" in capsys.readouterr().err


def test_defaults_are_the_documented_ones():
    args = loadtest.parse_args([])
    assert (args.scenario, args.duration, args.workers, args.rps) == ("all", 10, 20, 8)
