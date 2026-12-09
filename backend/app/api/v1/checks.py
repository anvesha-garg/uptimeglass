"""Raw check history of one monitor, newest first."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from sqlalchemy import func, select

from app.api.deps import CurrentUser, DbSession
from app.models import CheckResult
from app.schemas.check import CheckList
from app.services.monitors import get_owned_monitor

router = APIRouter(prefix="/monitors", tags=["checks"])


@router.get("/{monitor_id}/checks", response_model=CheckList)
async def list_checks(
    monitor_id: UUID,
    user: CurrentUser,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    # Ownership first: someone else's monitor looks missing (404).
    monitor = await get_owned_monitor(db, user, monitor_id)
    total = await db.scalar(
        select(func.count()).select_from(CheckResult).where(CheckResult.monitor_id == monitor.id)
    )
    rows = await db.scalars(
        select(CheckResult)
        .where(CheckResult.monitor_id == monitor.id)
        .order_by(CheckResult.checked_at.desc(), CheckResult.id)
        .limit(limit)
        .offset(offset)
    )
    return CheckList(items=list(rows), total=total, limit=limit, offset=offset)
