"""Builds the live events and publishes them to the owner's channel.

Publishing is best effort. A Redis problem must never stop a check from being recorded.
"""

import asyncio
import json
import logging
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from app.realtime.bus import get_bus
from app.services.results import RecordedCheck

logger = logging.getLogger(__name__)

PUBLISH_TIMEOUT_SECONDS = 3


def channel_for(user_id: UUID) -> str:
    """One channel per user, so a user can only ever receive their own events."""
    return f"user:{user_id}:events"


def make_event(name: str, data: dict[str, Any]) -> str:
    return json.dumps({"type": name, "data": data, "at": datetime.now(UTC).isoformat()})


async def publish_user_event(user_id: UUID, name: str, data: dict[str, Any]) -> None:
    bus = get_bus()
    if bus is None:
        return
    try:
        await asyncio.wait_for(
            bus.publish(channel_for(user_id), make_event(name, data)),
            timeout=PUBLISH_TIMEOUT_SECONDS,
        )
    except Exception as error:
        logger.warning("Could not publish the %s event: %s", name, error)


async def publish_recorded(recorded: RecordedCheck) -> None:
    """Tell the monitor's owner about a new check and any incident it opened or resolved."""
    result = recorded.result
    monitor_id = str(result.monitor_id)
    await publish_user_event(
        recorded.user_id,
        "check.recorded",
        {
            "monitor_id": monitor_id,
            "status": recorded.monitor_status,
            "success": result.success,
            "latency_ms": result.latency_ms,
            "checked_at": result.checked_at.isoformat(),
        },
    )
    if recorded.opened is not None:
        await publish_user_event(
            recorded.user_id,
            "incident.opened",
            {
                "incident_id": str(recorded.opened.id),
                "monitor_id": monitor_id,
                "cause": recorded.opened.cause,
            },
        )
    if recorded.resolved is not None:
        await publish_user_event(
            recorded.user_id,
            "incident.resolved",
            {"incident_id": str(recorded.resolved.id), "monitor_id": monitor_id},
        )


async def publish_channel_updated(user_id: UUID, channel_id: UUID) -> None:
    """An alert channel changed on its own (for example Telegram linked a chat)."""
    await publish_user_event(user_id, "channel.updated", {"channel_id": str(channel_id)})
