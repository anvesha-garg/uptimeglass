"""AI features (Groq). Read-only: the model gets facts and returns plain text."""

from uuid import UUID

from fastapi import APIRouter

from app.api.deps import CurrentUser, DbSession
from app.schemas.ai import AiStatusOut, AskIn, AskOut, DigestOut, ExplainIn, ExplainOut
from app.services.ai import service
from app.services.ai.groq import get_llm, require_llm
from app.services.monitors import get_owned_monitor

router = APIRouter(tags=["ai"])


@router.get("/ai/status", response_model=AiStatusOut)
async def ai_status(user: CurrentUser):
    """The frontend asks this first, to show or hide the AI buttons."""
    return AiStatusOut(enabled=get_llm() is not None)


@router.post("/monitors/{monitor_id}/ai/explain-anomaly", response_model=ExplainOut)
async def explain_anomaly(monitor_id: UUID, body: ExplainIn, user: CurrentUser, db: DbSession):
    monitor = await get_owned_monitor(db, user, monitor_id)
    llm = require_llm()
    return await service.explain_anomaly(db, llm, user, monitor, body.window)


@router.post("/monitors/{monitor_id}/ai/ask", response_model=AskOut)
async def ask(monitor_id: UUID, body: AskIn, user: CurrentUser, db: DbSession):
    monitor = await get_owned_monitor(db, user, monitor_id)
    llm = require_llm()
    answer = await service.ask_about_monitor(db, llm, user, monitor, body.question)
    return AskOut(answer=answer)


@router.post("/ai/digest", response_model=DigestOut)
async def digest(user: CurrentUser, db: DbSession):
    llm = require_llm()
    return await service.weekly_digest(db, llm, user)
