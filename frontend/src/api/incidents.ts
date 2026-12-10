import { apiFetch } from "./client";

export interface Incident {
  id: string;
  monitor_id: string;
  started_at: string;
  resolved_at: string | null;
  status: "open" | "resolved";
  cause: string;
  details: Record<string, unknown>;
  ai_summary: string | null;
}

export interface IncidentPage {
  items: Incident[];
  total: number;
  limit: number;
  offset: number;
}

/** "all" means no status filter. */
export type IncidentStatusFilter = "all" | "open" | "resolved";

export interface IncidentFilters {
  status: IncidentStatusFilter;
  /** An empty string means "every monitor". */
  monitorId: string;
  limit: number;
  offset: number;
}

/** Only the total is needed, so ask for one row. */
export async function countOpenIncidents(): Promise<number> {
  const page = await apiFetch<IncidentPage>("/api/v1/incidents?status=open&limit=1");
  return page.total;
}

/** One page of the user's incidents, newest first, narrowed by the filters. */
export function listIncidents(filters: IncidentFilters): Promise<IncidentPage> {
  const params = new URLSearchParams();
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.monitorId) params.set("monitor_id", filters.monitorId);
  params.set("limit", String(filters.limit));
  params.set("offset", String(filters.offset));
  return apiFetch<IncidentPage>(`/api/v1/incidents?${params.toString()}`);
}
