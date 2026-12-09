from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class CheckOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    checked_at: datetime
    success: bool
    status_code: int | None
    latency_ms: int | None
    error_type: str | None
    error_detail: str | None


class CheckList(BaseModel):
    items: list[CheckOut]
    total: int
    limit: int
    offset: int
