"""A small load test for UptimeGlass. No extra packages: it uses httpx and asyncio.

Run it from the backend folder, with the API already running:

    python scripts/loadtest.py --duration 10

Three scenarios (default: all of them, one after the other):
  health  many workers call GET /health as fast as they can (raw speed of app + database).
  reads   one signed-in user reads /monitors at a steady, polite speed (--rps).
  abuse   many workers guess a wrong password for ONE account. The rate limiter must answer
          429 quickly, and the server must never answer with a 5xx.

The rate limits are part of what is tested, so the numbers you see are what a real client
sees. Running 'reads' creates one throw-away user. Exit code 0 means every check passed.
Only test servers you own: non-local addresses need --allow-remote.
"""

import argparse
import asyncio
import json
import math
import secrets
import sys
import time
from collections import Counter
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from urllib.parse import urlparse

import httpx

LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}
PASSWORD = "load-test-password-123"


def is_local(url: str) -> bool:
    return urlparse(url).hostname in LOCAL_HOSTS


def percentile(sorted_values: list[float], p: float) -> float | None:
    """Nearest-rank percentile of an already sorted list. None for an empty list."""
    if not sorted_values:
        return None
    rank = max(1, math.ceil(p / 100 * len(sorted_values)))
    return sorted_values[rank - 1]


@dataclass
class Result:
    name: str
    elapsed_s: float = 0.0
    latencies_ms: list[float] = field(default_factory=list)
    statuses: Counter = field(default_factory=Counter)  # status code -> count
    network_errors: int = 0
    latencies_by_status: dict[int, list[float]] = field(default_factory=dict)

    def add(self, status: int | None, latency_ms: float) -> None:
        if status is None:
            self.network_errors += 1
            return
        self.statuses[status] += 1
        self.latencies_ms.append(latency_ms)
        self.latencies_by_status.setdefault(status, []).append(latency_ms)

    @property
    def requests(self) -> int:
        return sum(self.statuses.values()) + self.network_errors

    @property
    def requests_per_second(self) -> float:
        return round(self.requests / self.elapsed_s, 1) if self.elapsed_s else 0

    @property
    def server_errors(self) -> int:
        return sum(count for status, count in self.statuses.items() if status >= 500)

    def p95_for(self, status: int) -> float | None:
        return percentile(sorted(self.latencies_by_status.get(status, [])), 95)

    def summary(self) -> dict:
        ordered = sorted(self.latencies_ms)
        return {
            "scenario": self.name,
            "requests": self.requests,
            "seconds": round(self.elapsed_s, 2),
            "requests_per_second": self.requests_per_second,
            "statuses": {str(k): v for k, v in sorted(self.statuses.items())},
            "network_errors": self.network_errors,
            "p50_ms": percentile(ordered, 50),
            "p95_ms": percentile(ordered, 95),
            "p99_ms": percentile(ordered, 99),
            "max_ms": ordered[-1] if ordered else None,
        }


async def run_workers(
    client: httpx.AsyncClient,
    send: Callable[[httpx.AsyncClient], Awaitable[httpx.Response]],
    result: Result,
    *,
    workers: int,
    duration_s: float,
    pause_s: float = 0.0,
) -> None:
    """`workers` loops, each sending requests until the time is over."""
    started = time.perf_counter()
    deadline = started + duration_s

    async def worker() -> None:
        while time.perf_counter() < deadline:
            begin = time.perf_counter()
            try:
                status: int | None = (await send(client)).status_code
            except httpx.HTTPError:
                status = None
            result.add(status, (time.perf_counter() - begin) * 1000)
            if pause_s:
                await asyncio.sleep(pause_s)

    await asyncio.gather(*(worker() for _ in range(workers)))
    result.elapsed_s = time.perf_counter() - started


async def scenario_health(client, *, workers: int, duration_s: float, **_) -> Result:
    result = Result("health")
    await run_workers(
        client, lambda c: c.get("/api/v1/health"), result, workers=workers, duration_s=duration_s
    )
    return result


async def scenario_reads(client, *, workers: int, duration_s: float, rps: float, **_) -> Result:
    email = f"loadtest-{secrets.token_hex(6)}@example.com"
    body = {"email": email, "password": PASSWORD}
    registered = await client.post("/api/v1/auth/register", json=body)
    login = await client.post("/api/v1/auth/login", json=body)
    if registered.status_code != 201 or login.status_code != 200:
        raise RuntimeError(
            f"Could not create the test user (register {registered.status_code}, "
            f"login {login.status_code}). The register limit is 10 per hour per address."
        )
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    workers = max(1, min(workers, int(rps)))  # more workers than requests per second is pointless
    result = Result("reads")
    await run_workers(
        client,
        lambda c: c.get("/api/v1/monitors?limit=20", headers=headers),
        result,
        workers=workers,
        duration_s=duration_s,
        pause_s=workers / rps,  # each worker waits, so all together send about `rps` per second
    )
    return result


async def scenario_abuse(client, *, workers: int, duration_s: float, **_) -> Result:
    body = {"email": f"nobody-{secrets.token_hex(6)}@example.com", "password": "wrong-password"}
    result = Result("abuse")
    await run_workers(
        client,
        lambda c: c.post("/api/v1/auth/login", json=body),
        result,
        workers=workers,
        duration_s=duration_s,
    )
    return result


SCENARIOS = {"health": scenario_health, "reads": scenario_reads, "abuse": scenario_abuse}


def evaluate(results: list[Result], max_p95_ms: float) -> list[str]:
    """The list of problems. An empty list means everything passed."""
    problems: list[str] = []
    for r in results:
        if r.requests == 0:
            problems.append(f"{r.name}: no requests were made")
            continue
        if r.server_errors:
            problems.append(f"{r.name}: {r.server_errors} server errors (5xx)")
        if r.network_errors:
            problems.append(f"{r.name}: {r.network_errors} network errors")
        if r.name == "health":
            bad = r.requests - r.statuses.get(200, 0) - r.network_errors
            if bad:
                problems.append(f"health: {bad} answers were not 200")
            p95 = r.p95_for(200)
            if p95 is not None and p95 > max_p95_ms:
                problems.append(f"health: p95 {p95:.0f} ms is above {max_p95_ms:.0f} ms")
        elif r.name == "reads":
            if r.statuses.get(429):
                problems.append("reads: hit the rate limit. Use a lower --rps")
            if r.statuses.get(200, 0) == 0:
                problems.append("reads: no successful read")
        elif r.name == "abuse":
            if not r.statuses.get(429):
                problems.append("abuse: the rate limiter never answered 429")
            if r.statuses.get(200):
                problems.append("abuse: a wrong password was accepted")
            p95 = r.p95_for(429)
            if p95 is not None and p95 > max_p95_ms:
                problems.append(f"abuse: 429 answers are slow (p95 {p95:.0f} ms)")
    return problems


def print_table(results: list[Result]) -> None:
    header = (
        f"{'scenario':<8} {'requests':>9} {'req/s':>8} {'p50':>7} {'p95':>7} "
        f"{'p99':>7} {'max':>7}  statuses"
    )
    print(header)
    print("-" * len(header))
    for r in results:
        s = r.summary()

        def ms(value):
            return "-" if value is None else f"{value:.0f}"

        statuses = " ".join(f"{k}:{v}" for k, v in s["statuses"].items())
        if r.network_errors:
            statuses += f" errors:{r.network_errors}"
        print(
            f"{r.name:<8} {s['requests']:>9} {s['requests_per_second']:>8} {ms(s['p50_ms']):>7} "
            f"{ms(s['p95_ms']):>7} {ms(s['p99_ms']):>7} {ms(s['max_ms']):>7}  {statuses}"
        )


async def run(client: httpx.AsyncClient, names: list[str], **options) -> list[Result]:
    results = []
    for name in names:
        print(f"Running {name} for {options['duration_s']:g}s ...", flush=True)
        results.append(await SCENARIOS[name](client, **options))
    return results


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Load test for UptimeGlass.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--scenario", choices=[*SCENARIOS, "all"], default="all")
    parser.add_argument("--duration", type=float, default=10, help="seconds per scenario")
    parser.add_argument("--workers", type=int, default=20, help="parallel workers")
    parser.add_argument("--rps", type=float, default=8, help="speed of 'reads' (limit is 10/s)")
    parser.add_argument("--max-p95-ms", type=float, default=500, help="slowest allowed p95")
    parser.add_argument("--json", dest="json_path", help="also write the results to this file")
    parser.add_argument("--allow-remote", action="store_true", help="test a non-local server")
    return parser.parse_args(argv)


async def main_async(args: argparse.Namespace) -> int:
    if not is_local(args.base_url) and not args.allow_remote:
        print("Refusing to load test a non-local server without --allow-remote.", file=sys.stderr)
        return 2
    names = list(SCENARIOS) if args.scenario == "all" else [args.scenario]
    limits = httpx.Limits(max_connections=args.workers * 2)
    async with httpx.AsyncClient(base_url=args.base_url, timeout=10, limits=limits) as client:
        try:
            results = await run(
                client, names, workers=args.workers, duration_s=args.duration, rps=args.rps
            )
        except (RuntimeError, httpx.HTTPError) as error:
            print(f"Could not run the test: {error}", file=sys.stderr)
            return 2

    print()
    print_table(results)
    if args.json_path:
        with open(args.json_path, "w", encoding="utf-8") as file:
            json.dump([r.summary() for r in results], file, indent=2)
    problems = evaluate(results, args.max_p95_ms)
    print()
    if problems:
        print("FAILED:")
        for problem in problems:
            print(f"  - {problem}")
        return 1
    print("PASSED")
    return 0


def main() -> None:
    sys.exit(asyncio.run(main_async(parse_args())))


if __name__ == "__main__":
    main()
