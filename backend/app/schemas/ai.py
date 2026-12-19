from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class AiStatusOut(BaseModel):
    enabled: bool


class ExplainIn(BaseModel):
    window: Literal["24h", "7d", "30d"] = "24h"


class AnomalyOut(BaseModel):
    time: datetime
    p95_ms: float | None
    checks: int
    failures: int


class ExplainOut(BaseModel):
    explanation: str
    anomalies: list[AnomalyOut]
    generated_at: datetime
    cached: bool = False


class AskIn(BaseModel):
    question: str = Field(min_length=3, max_length=300)

    @field_validator("question")
    @classmethod
    def not_blank(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 3:
            raise ValueError("question is too short")
        return value


class AskOut(BaseModel):
    answer: str


class DigestOut(BaseModel):
    digest: str
    period_start: datetime
    period_end: datetime
    generated_at: datetime
    cached: bool = False
