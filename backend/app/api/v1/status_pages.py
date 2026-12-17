"""Manage your own status pages. Every route needs login."""

from uuid import UUID

from fastapi import APIRouter

from app.api.deps import CurrentUser, DbSession
from app.schemas.status_page import (
    StatusPageCreate,
    StatusPageList,
    StatusPageOut,
    StatusPageUpdate,
)
from app.services import status_pages as service

router = APIRouter(prefix="/status-pages", tags=["status-pages"])

# Columns that cannot be null: sending null for them is a mistake, not "remove".
NOT_NULLABLE_FIELDS = ("slug", "title", "is_public", "monitors")


@router.post("", response_model=StatusPageOut, status_code=201)
async def create_status_page(body: StatusPageCreate, user: CurrentUser, db: DbSession):
    data = body.model_dump()
    data["monitors"] = list(body.monitors)  # keep them as objects, not dicts
    return await service.create_page(db, user, data)


@router.get("", response_model=StatusPageList)
async def list_status_pages(user: CurrentUser, db: DbSession):
    return StatusPageList(items=await service.list_pages(db, user))


@router.get("/{page_id}", response_model=StatusPageOut)
async def get_status_page(page_id: UUID, user: CurrentUser, db: DbSession):
    page = await service.get_owned_page(db, user, page_id)
    return await service.page_out(db, page)


@router.patch("/{page_id}", response_model=StatusPageOut)
async def update_status_page(
    page_id: UUID, body: StatusPageUpdate, user: CurrentUser, db: DbSession
):
    page = await service.get_owned_page(db, user, page_id)
    changes = body.model_dump(exclude_unset=True)
    if "monitors" in changes and body.monitors is not None:
        changes["monitors"] = list(body.monitors)
    for field in NOT_NULLABLE_FIELDS:
        if field in changes and changes[field] is None:
            del changes[field]
    return await service.update_page(db, user, page, changes)


@router.delete("/{page_id}", status_code=204)
async def delete_status_page(page_id: UUID, user: CurrentUser, db: DbSession) -> None:
    page = await service.get_owned_page(db, user, page_id)
    await service.delete_page(db, page)
