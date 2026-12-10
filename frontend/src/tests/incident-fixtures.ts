import type { Incident, IncidentPage } from "../api/incidents";

export function makeIncident(overrides: Partial<Incident> = {}): Incident {
  return {
    id: "i1",
    monitor_id: "m1",
    started_at: "2026-01-01T10:00:00Z",
    resolved_at: null,
    status: "open",
    cause: "3 checks failed in a row",
    details: {},
    ai_summary: null,
    ...overrides,
  };
}

export function incidentPage(
  items: Incident[],
  overrides: Partial<IncidentPage> = {},
): IncidentPage {
  return { items, total: items.length, limit: 20, offset: 0, ...overrides };
}
