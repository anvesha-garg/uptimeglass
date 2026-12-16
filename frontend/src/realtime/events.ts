/** Messages the server sends over /api/v1/ws (see backend/app/realtime/events.py). */

export type LiveEvent =
  | { type: "check.recorded"; data: { monitor_id: string } }
  | { type: "incident.opened"; data: { monitor_id: string; incident_id: string } }
  | { type: "incident.resolved"; data: { monitor_id: string; incident_id: string } }
  | { type: "channel.updated"; data: { channel_id: string } };

export type ServerMessage = { kind: "ready" } | { kind: "ping" } | { kind: "event"; event: LiveEvent };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/** Turns raw socket text into a typed message, or null if it is not one we know. */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (typeof raw !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;

  const { type, data } = parsed;
  if (type === "ready") return { kind: "ready" };
  if (type === "ping") return { kind: "ping" };
  if (!isRecord(data)) return null;

  if (type === "check.recorded" && isString(data.monitor_id)) {
    return { kind: "event", event: { type, data: { monitor_id: data.monitor_id } } };
  }
  if ((type === "incident.opened" || type === "incident.resolved") && isString(data.monitor_id)) {
    const incidentId = isString(data.incident_id) ? data.incident_id : "";
    return {
      kind: "event",
      event: { type, data: { monitor_id: data.monitor_id, incident_id: incidentId } },
    };
  }
  if (type === "channel.updated" && isString(data.channel_id)) {
    return { kind: "event", event: { type, data: { channel_id: data.channel_id } } };
  }
  return null; // unknown events are ignored, so the server can add new ones safely
}
