"""Fills a DEVELOPMENT database with realistic demo data, so the app looks alive at once.

Run it from the backend folder, with the database running and migrated:

    python -m scripts.seed_demo            create the demo account and its data
    python -m scripts.seed_demo --reset    delete the demo account, then create it again
    python -m scripts.seed_demo --delete   delete the demo account and everything it owns

The data goes through the same code as real checks (record_check), so statuses, incidents
and counters are exactly what the app would have produced. It creates:
  - the account demo@example.com (password below) with 5 monitors and 48 hours of history,
  - one resolved incident, one open incident, one slow period and one paused monitor,
  - hourly roll-ups, and a public status page at /status/demo.

Safety: it refuses to run with ENV=production, and refuses a database that is not on this
computer unless you add --allow-remote-db. It only ever touches the demo account.
"""

import argparse
import asyncio
import math
import random
import sys
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.core.security import hash_password
from app.db.session import SessionLocal, engine
from app.models import (
    CheckResult,
    CheckRollupHourly,
    Incident,
    Monitor,
    StatusPage,
    StatusPageMonitor,
    User,
)
from app.services.analytics import rollup_hours
from app.services.checker import CheckOutcome
from app.services.results import record_check

DEMO_EMAIL = "demo@example.com"
DEMO_PASSWORD = "demo-password-123"
STATUS_SLUG = "demo"
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}
MIN_HOURS = 33  # the oldest event (an outage 30 hours ago) must fit in the history
MAX_HOURS = 168
INTERVAL_SECONDS = 300


@dataclass(frozen=True)
class Event:
    """Something that happens to a monitor, described in minutes before "now"."""

    started_minutes_ago: int
    length_minutes: int
    kind: str  # "slow" | "http503" | "dns"
    factor: float = 1.0  # for "slow": how many times slower than normal


@dataclass(frozen=True)
class MonitorSpec:
    name: str
    url: str
    base_ms: int
    events: tuple[Event, ...] = ()
    paused: bool = False
    ssl_days: int | None = 60  # None: no certificate information
    public_name: str | None = None


# Real, polite public sites for the three healthy monitors. The fourth ends in .invalid,
# a name that can never exist, so it stays DOWN (with an open incident) for real.
SPECS = (
    MonitorSpec(
        "Marketing site",
        "https://example.com",
        130,
        events=(Event(540, 25, "slow", 4.0),),
        public_name="Website",
    ),
    MonitorSpec(
        "API (production)",
        "https://www.python.org",
        95,
        events=(Event(1800, 35, "http503"),),
        public_name="API",
    ),
    MonitorSpec("Docs", "https://docs.python.org", 160, ssl_days=12, public_name="Docs"),
    MonitorSpec(
        "Legacy service",
        "https://legacy-service.invalid",
        70,
        events=(Event(90, 90, "dns"),),
        ssl_days=None,
        public_name="Legacy service",
    ),
    MonitorSpec("Staging (paused)", "https://example.org", 110, paused=True, ssl_days=None),
)


@dataclass
class SeedReport:
    monitors: int = 0
    checks: int = 0
    rollups: int = 0
    open_incidents: int = 0
    resolved_incidents: int = 0
    notes: list[str] = field(default_factory=list)


class SeedError(Exception):
    """A problem the person can fix. Shown without a traceback."""


def is_local_database(url: str) -> bool:
    return make_url(url).host in LOCAL_HOSTS


def safety_problem(allow_remote_db: bool) -> str | None:
    """A reason to refuse to run, or None if it is safe."""
    if settings.env == "production":
        return "Refusing to run with ENV=production. This script is for development data."
    if not allow_remote_db and not is_local_database(settings.database_url):
        return "Refusing to touch a database that is not on this computer (add --allow-remote-db)."
    return None


def active_event(spec: MonitorSpec, minutes_ago: float) -> Event | None:
    for event in spec.events:
        if (
            event.started_minutes_ago
            >= minutes_ago
            > event.started_minutes_ago - event.length_minutes
        ):
            return event
    return None


def build_timeline(
    spec: MonitorSpec, now: datetime, hours: int, step_minutes: int
) -> list[tuple[datetime, CheckOutcome]]:
    """The checks of one monitor, oldest first. The same inputs always give the same output."""
    rng = random.Random(f"uptimeglass-demo-{spec.name}")
    steps = hours * 60 // step_minutes
    timeline = []
    for index in range(steps):
        moment = now - timedelta(minutes=(steps - index) * step_minutes)
        ago = (now - moment).total_seconds() / 60
        active = active_event(spec, ago)
        timeline.append((moment, _outcome(spec, moment, now, active, rng)))
    return timeline


def _outcome(
    spec: MonitorSpec,
    moment: datetime,
    now: datetime,
    event: Event | None,
    rng: random.Random,
) -> CheckOutcome:
    if event is not None and event.kind == "dns":
        return CheckOutcome(
            success=False,
            error_type="dns",
            error_detail="The host name could not be resolved.",
        )
    if event is not None and event.kind == "http503":
        return CheckOutcome(
            success=False,
            status_code=503,
            latency_ms=int(spec.base_ms * 1.5),
            error_type="status_code",
            error_detail="Expected status 200 but got 503.",
        )
    # A gentle daily wave (busier in the afternoon) plus random noise.
    wave = 1 + 0.15 * math.sin(2 * math.pi * (moment.hour - 9) / 24)
    latency = spec.base_ms * wave * rng.lognormvariate(0, 0.12)
    if event is not None and event.kind == "slow":
        latency *= event.factor
    ssl_expires = now + timedelta(days=spec.ssl_days) if spec.ssl_days is not None else None
    return CheckOutcome(
        success=True,
        status_code=200,
        latency_ms=max(5, int(latency)),
        ssl_expires_at=ssl_expires,
    )


async def delete_demo_user(db: AsyncSession) -> bool:
    """Deletes the demo account. The database removes everything it owns (ON DELETE CASCADE)."""
    result = await db.execute(delete(User).where(User.email == DEMO_EMAIL))
    await db.commit()
    return result.rowcount > 0


async def seed_demo(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    now: datetime | None = None,
    hours: int = 48,
    step_minutes: int = 5,
) -> SeedReport:
    """Creates the demo data. Raises SeedError if the demo account already exists."""
    if not MIN_HOURS <= hours <= MAX_HOURS:
        raise SeedError(f"--hours must be between {MIN_HOURS} and {MAX_HOURS}.")
    if not 1 <= step_minutes <= 60:
        raise SeedError("--step-minutes must be between 1 and 60.")
    now = (now or datetime.now(UTC)).astimezone(UTC).replace(second=0, microsecond=0)
    start = now - timedelta(hours=hours)

    async with session_factory() as db:
        if await db.scalar(select(User.id).where(User.email == DEMO_EMAIL)):
            raise SeedError("The demo account already exists. Use --reset to rebuild it.")
        taken = await db.scalar(select(StatusPage.id).where(StatusPage.slug == STATUS_SLUG))
        if taken:
            raise SeedError(f"Another account already uses the status page slug '{STATUS_SLUG}'.")

        user = User(email=DEMO_EMAIL, password_hash=hash_password(DEMO_PASSWORD))
        db.add(user)
        await db.flush()
        monitors = []
        for spec in SPECS:
            monitor = Monitor(
                user_id=user.id,
                name=spec.name,
                url=spec.url,
                method="GET",
                interval_seconds=INTERVAL_SECONDS,
                timeout_seconds=10,
                expected_status=200,
                is_paused=spec.paused,
                status="PAUSED" if spec.paused else "PENDING",
                next_check_at=start,
            )
            db.add(monitor)
            monitors.append((spec, monitor))
        await db.commit()
        user_id = user.id
        monitor_ids = [(spec, monitor.id) for spec, monitor in monitors]

    report = SeedReport(monitors=len(SPECS))
    for spec, monitor_id in monitor_ids:
        if spec.paused:
            continue
        # One session per monitor, like the real scheduler (one session per check).
        async with session_factory() as db:
            for moment, outcome in build_timeline(spec, now, hours, step_minutes):
                await record_check(db, monitor_id, outcome, now=moment)
                report.checks += 1

    async with session_factory() as db:
        report.rollups = await rollup_hours(db, start, now)
        await db.commit()

        page = StatusPage(
            user_id=user_id,
            slug=STATUS_SLUG,
            title="UptimeGlass Demo",
            description="Sample data created by scripts/seed_demo.py.",
            is_public=True,
        )
        db.add(page)
        await db.flush()
        shown = [(spec, mid) for spec, mid in monitor_ids if spec.public_name]
        for position, (spec, monitor_id) in enumerate(shown):
            db.add(
                StatusPageMonitor(
                    status_page_id=page.id,
                    monitor_id=monitor_id,
                    position=position,
                    display_name=spec.public_name,
                )
            )
        await db.commit()

        ids = [monitor_id for _, monitor_id in monitor_ids]
        report.open_incidents = await db.scalar(
            select(func.count()).where(Incident.monitor_id.in_(ids), Incident.status == "open")
        )
        report.resolved_incidents = await db.scalar(
            select(func.count()).where(Incident.monitor_id.in_(ids), Incident.status == "resolved")
        )
    return report


async def count_rows(session_factory: async_sessionmaker[AsyncSession]) -> dict[str, int]:
    async with session_factory() as db:
        return {
            "check_results": await db.scalar(select(func.count()).select_from(CheckResult)),
            "rollups": await db.scalar(select(func.count()).select_from(CheckRollupHourly)),
        }


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Create demo data for UptimeGlass.")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--reset", action="store_true", help="delete the demo account first")
    group.add_argument("--delete", action="store_true", help="only delete the demo account")
    parser.add_argument("--hours", type=int, default=48, help="how much history to create")
    parser.add_argument("--step-minutes", type=int, default=5, help="time between checks")
    parser.add_argument("--allow-remote-db", action="store_true", help="allow a non-local database")
    return parser.parse_args(argv)


async def main_async(args: argparse.Namespace) -> int:
    problem = safety_problem(args.allow_remote_db)
    if problem:
        print(problem, file=sys.stderr)
        return 2

    try:
        if args.reset or args.delete:
            async with SessionLocal() as db:
                removed = await delete_demo_user(db)
            print("Deleted the demo account." if removed else "There was no demo account.")
            if args.delete:
                return 0
        print("Creating demo data (this takes a little while)...", flush=True)
        report = await seed_demo(SessionLocal, hours=args.hours, step_minutes=args.step_minutes)
    except SeedError as error:
        print(error, file=sys.stderr)
        return 1
    finally:
        await engine.dispose()

    print(
        f"Done: {report.monitors} monitors, {report.checks} checks, {report.rollups} hourly "
        f"roll-ups, {report.open_incidents} open and {report.resolved_incidents} resolved incident."
    )
    print()
    print(f"Log in with  {DEMO_EMAIL}  /  {DEMO_PASSWORD}")
    print(f"Public status page:  /status/{STATUS_SLUG}")
    return 0


def main() -> None:
    sys.exit(asyncio.run(main_async(parse_args())))


if __name__ == "__main__":
    main()
