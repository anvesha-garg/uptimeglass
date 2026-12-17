"""Status pages: the owner's management rules, and the public page builder."""

from datetime import UTC, date, datetime, timedelta
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache_delete, cache_get, cache_set
from app.core.errors import AppError
from app.models import Incident, Monitor, StatusPage, StatusPageMonitor, User
from app.schemas.status_page import (
    MAX_SLUG_LENGTH,
    SLUG_PATTERN,
    PublicDay,
    PublicIncident,
    PublicMonitor,
    PublicStatusPage,
    StatusPageMonitorIn,
)
from app.services import analytics

MAX_PAGES_PER_USER = 5
PUBLIC_DAYS = 90
INCIDENT_DAYS = 14
MAX_PUBLIC_INCIDENTS = 30
CACHE_TTL_SECONDS = 30


def cache_key(slug: str) -> str:
    return f"status_page:{slug}"


# ---------------------------------------------------------------- owner side


async def get_owned_page(db: AsyncSession, user: User, page_id: UUID) -> StatusPage:
    """Load a page only if it belongs to the user. Someone else's page looks missing."""
    page = await db.scalar(
        select(StatusPage).where(StatusPage.id == page_id, StatusPage.user_id == user.id)
    )
    if page is None:
        raise AppError(404, "not_found", "Status page not found.")
    return page


async def page_out(db: AsyncSession, page: StatusPage) -> dict:
    rows = await db.execute(
        select(StatusPageMonitor, Monitor.name)
        .join(Monitor, Monitor.id == StatusPageMonitor.monitor_id)
        .where(StatusPageMonitor.status_page_id == page.id)
        .order_by(StatusPageMonitor.position)
    )
    return {
        "id": page.id,
        "slug": page.slug,
        "title": page.title,
        "description": page.description,
        "is_public": page.is_public,
        "created_at": page.created_at,
        "updated_at": page.updated_at,
        "monitors": [
            {
                "monitor_id": link.monitor_id,
                "monitor_name": name,
                "display_name": link.display_name,
                "position": link.position,
            }
            for link, name in rows
        ],
    }


async def list_pages(db: AsyncSession, user: User) -> list[dict]:
    pages = await db.scalars(
        select(StatusPage)
        .where(StatusPage.user_id == user.id)
        .order_by(StatusPage.created_at, StatusPage.id)
    )
    return [await page_out(db, page) for page in pages]  # at most 5 pages, so no worry


async def _check_monitors_are_owned(
    db: AsyncSession, user: User, items: list[StatusPageMonitorIn]
) -> None:
    ids = {item.monitor_id for item in items}
    if not ids:
        return
    found = await db.scalars(
        select(Monitor.id).where(Monitor.user_id == user.id, Monitor.id.in_(ids))
    )
    if set(found) != ids:
        # Same message for "does not exist" and "is not yours".
        raise AppError(422, "invalid_monitors", "One or more monitors were not found.")


async def _replace_monitors(
    db: AsyncSession, page: StatusPage, items: list[StatusPageMonitorIn]
) -> None:
    await db.execute(delete(StatusPageMonitor).where(StatusPageMonitor.status_page_id == page.id))
    db.add_all(
        StatusPageMonitor(
            status_page_id=page.id,
            monitor_id=item.monitor_id,
            position=position,
            display_name=item.display_name,
        )
        for position, item in enumerate(items)
    )


async def _slug_is_taken(db: AsyncSession, slug: str) -> bool:
    return await db.scalar(select(StatusPage.id).where(StatusPage.slug == slug)) is not None


def _slug_taken_error() -> AppError:
    return AppError(409, "slug_taken", "That address is already in use. Please pick another.")


async def create_page(db: AsyncSession, user: User, data: dict) -> dict:
    count = await db.scalar(
        select(func.count()).select_from(StatusPage).where(StatusPage.user_id == user.id)
    )
    if count >= MAX_PAGES_PER_USER:
        raise AppError(
            409, "page_limit", f"You can have at most {MAX_PAGES_PER_USER} status pages."
        )
    if await _slug_is_taken(db, data["slug"]):
        raise _slug_taken_error()

    items: list[StatusPageMonitorIn] = data.pop("monitors", [])
    await _check_monitors_are_owned(db, user, items)
    page = StatusPage(user_id=user.id, **data)
    db.add(page)
    try:
        await db.flush()
        await _replace_monitors(db, page, items)
        await db.commit()
    except IntegrityError:
        # Two people claimed the same slug at the same moment; the database decided.
        await db.rollback()
        raise _slug_taken_error() from None
    return await page_out(db, page)


async def update_page(db: AsyncSession, user: User, page: StatusPage, changes: dict) -> dict:
    old_slug = page.slug
    items: list[StatusPageMonitorIn] | None = changes.pop("monitors", None)

    new_slug = changes.get("slug")
    if new_slug is not None and new_slug != old_slug and await _slug_is_taken(db, new_slug):
        raise _slug_taken_error()
    if items is not None:
        await _check_monitors_are_owned(db, user, items)

    for field, value in changes.items():
        setattr(page, field, value)
    try:
        if items is not None:
            await _replace_monitors(db, page, items)
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise _slug_taken_error() from None
    await db.refresh(page)
    await cache_delete(cache_key(old_slug), cache_key(page.slug))
    return await page_out(db, page)


async def delete_page(db: AsyncSession, page: StatusPage) -> None:
    slug = page.slug
    await db.delete(page)
    await db.commit()
    await cache_delete(cache_key(slug))


# ---------------------------------------------------------------- public side


def overall_status(statuses: list[str]) -> str:
    """One headline for the page. Paused and pending monitors say nothing about health."""
    counted = [s for s in statuses if s in ("up", "degraded", "down")]
    if not counted:
        return "unknown"
    down = counted.count("down")
    if down == len(counted):
        return "major_outage"
    if down:
        return "partial_outage"
    if "degraded" in counted:
        return "degraded"
    return "operational"


async def _public_monitor(
    db: AsyncSession, monitor: Monitor, name: str, now: datetime
) -> PublicMonitor:
    since = now - timedelta(days=PUBLIC_DAYS)
    points = await analytics.load_points(db, monitor.id, since, now)
    per_day = {p.hour.date(): p for p in analytics.bucket_by_day(points)}

    today = now.astimezone(UTC).date()
    days: list[PublicDay] = []
    for offset in range(PUBLIC_DAYS - 1, -1, -1):
        day: date = today - timedelta(days=offset)
        point = per_day.get(day)
        percent = analytics.uptime_percent(point.checks, point.failures) if point else None
        days.append(PublicDay(date=day, uptime_percent=percent))

    summary = analytics.summarize(points)
    return PublicMonitor(
        name=name,
        status=monitor.status.lower(),
        uptime_percent=summary.uptime_percent,
        days=days,
    )


async def build_public_page(db: AsyncSession, page: StatusPage, now: datetime) -> PublicStatusPage:
    rows = (
        await db.execute(
            select(StatusPageMonitor, Monitor)
            .join(Monitor, Monitor.id == StatusPageMonitor.monitor_id)
            .where(StatusPageMonitor.status_page_id == page.id)
            .order_by(StatusPageMonitor.position)
        )
    ).all()

    names = {monitor.id: (link.display_name or monitor.name) for link, monitor in rows}
    monitors = [await _public_monitor(db, monitor, names[monitor.id], now) for _, monitor in rows]

    incidents: list[PublicIncident] = []
    if names:
        since = now - timedelta(days=INCIDENT_DAYS)
        found = await db.scalars(
            select(Incident)
            .where(
                Incident.monitor_id.in_(names),
                (Incident.status == "open") | (Incident.started_at >= since),
            )
            .order_by(Incident.started_at.desc(), Incident.id)
            .limit(MAX_PUBLIC_INCIDENTS)
        )
        incidents = [
            PublicIncident(
                monitor_name=names[incident.monitor_id],
                status=incident.status,
                started_at=incident.started_at,
                resolved_at=incident.resolved_at,
            )
            for incident in found
        ]

    return PublicStatusPage(
        title=page.title,
        description=page.description,
        overall_status=overall_status([m.status for m in monitors]),
        generated_at=now,
        monitors=monitors,
        incidents=incidents,
    )


def _not_found() -> AppError:
    # One answer for "no such page" and "page is private", so nobody can probe for slugs.
    return AppError(404, "not_found", "Status page not found.")


async def get_public_json(db: AsyncSession, slug: str, now: datetime | None = None) -> str:
    """The public page as JSON text, from the cache when possible."""
    if len(slug) > MAX_SLUG_LENGTH or not SLUG_PATTERN.fullmatch(slug):
        raise _not_found()

    cached = await cache_get(cache_key(slug))
    if cached is not None:
        return cached

    page = await db.scalar(
        select(StatusPage).where(StatusPage.slug == slug, StatusPage.is_public.is_(True))
    )
    if page is None:
        raise _not_found()  # misses are not cached, so strangers cannot fill the cache

    payload = await build_public_page(db, page, now or datetime.now(UTC))
    body = payload.model_dump_json()
    await cache_set(cache_key(slug), body, CACHE_TTL_SECONDS)
    return body
