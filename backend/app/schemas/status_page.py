import re
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

SLUG_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
MIN_SLUG_LENGTH = 3
MAX_SLUG_LENGTH = 40
MAX_MONITORS_PER_PAGE = 20

# Words that would clash with our own pages or look official.
RESERVED_SLUGS = frozenset(
    {
        "admin",
        "alerts",
        "api",
        "app",
        "assets",
        "dashboard",
        "health",
        "incidents",
        "login",
        "monitors",
        "public",
        "register",
        "settings",
        "static",
        "status",
        "www",
    }
)


def check_slug(value: str) -> str:
    if not SLUG_PATTERN.fullmatch(value):
        raise ValueError("slug may only have lowercase letters, digits and single hyphens")
    if value in RESERVED_SLUGS:
        raise ValueError("this slug is reserved, please pick another")
    return value


class StatusPageMonitorIn(BaseModel):
    monitor_id: UUID
    # Empty or missing means "show the monitor's own name".
    display_name: str | None = Field(default=None, min_length=1, max_length=100)


def _check_unique(items: list[StatusPageMonitorIn] | None) -> list[StatusPageMonitorIn] | None:
    if items is not None:
        ids = [item.monitor_id for item in items]
        if len(ids) != len(set(ids)):
            raise ValueError("a monitor can be listed only once")
    return items


class StatusPageCreate(BaseModel):
    slug: str = Field(min_length=MIN_SLUG_LENGTH, max_length=MAX_SLUG_LENGTH)
    title: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, min_length=1, max_length=500)
    is_public: bool = True
    monitors: list[StatusPageMonitorIn] = Field(
        default_factory=list, max_length=MAX_MONITORS_PER_PAGE
    )

    _slug = field_validator("slug")(check_slug)
    _unique = field_validator("monitors")(_check_unique)


class StatusPageUpdate(BaseModel):
    """Every field is optional. Only the fields that are sent get changed."""

    slug: str | None = Field(default=None, min_length=MIN_SLUG_LENGTH, max_length=MAX_SLUG_LENGTH)
    title: str | None = Field(default=None, min_length=1, max_length=100)
    # Sending "description": null removes the description.
    description: str | None = Field(default=None, min_length=1, max_length=500)
    is_public: bool | None = None
    # When sent, this list REPLACES the page's monitors (and sets their order).
    monitors: list[StatusPageMonitorIn] | None = Field(
        default=None, max_length=MAX_MONITORS_PER_PAGE
    )

    @field_validator("slug")
    @classmethod
    def _slug(cls, value: str | None) -> str | None:
        return None if value is None else check_slug(value)

    _unique = field_validator("monitors")(_check_unique)


class StatusPageMonitorOut(BaseModel):
    monitor_id: UUID
    monitor_name: str  # the real name, for the owner's editor
    display_name: str | None
    position: int


class StatusPageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    slug: str
    title: str
    description: str | None
    is_public: bool
    created_at: datetime
    updated_at: datetime
    monitors: list[StatusPageMonitorOut]


class StatusPageList(BaseModel):
    items: list[StatusPageOut]


# ---- What the public sees. Deliberately small: no URLs, no ids, no error details. ----

PublicMonitorStatus = Literal["up", "degraded", "down", "paused", "pending"]
OverallStatus = Literal["operational", "degraded", "partial_outage", "major_outage", "unknown"]


class PublicDay(BaseModel):
    date: date
    uptime_percent: float | None  # None = no data that day


class PublicMonitor(BaseModel):
    name: str
    status: PublicMonitorStatus
    uptime_percent: float | None  # over the shown days
    days: list[PublicDay]


class PublicIncident(BaseModel):
    monitor_name: str
    status: Literal["open", "resolved"]
    started_at: datetime
    resolved_at: datetime | None


class PublicStatusPage(BaseModel):
    title: str
    description: str | None
    overall_status: OverallStatus
    generated_at: datetime
    monitors: list[PublicMonitor]
    incidents: list[PublicIncident]
