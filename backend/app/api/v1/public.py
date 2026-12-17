"""Routes anyone can call without logging in. Keep them small and safe."""

from fastapi import APIRouter, Response

from app.api.deps import DbSession
from app.schemas.status_page import PublicStatusPage
from app.services import status_pages as service

router = APIRouter(prefix="/public", tags=["public"])


@router.get("/status/{slug}", response_model=PublicStatusPage)
async def public_status_page(slug: str, db: DbSession) -> Response:
    body = await service.get_public_json(db, slug)
    # Browsers and any CDN in front may reuse this for 30 seconds.
    return Response(
        content=body,
        media_type="application/json",
        headers={"Cache-Control": "public, max-age=30"},
    )
