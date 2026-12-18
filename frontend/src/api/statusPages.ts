import { apiFetch } from "./client";

/** Matches StatusPageOut in the backend (the owner's view). */
export interface StatusPageMonitor {
  monitor_id: string;
  /** The real name, for the editor. The public sees display_name, or this if it is empty. */
  monitor_name: string;
  display_name: string | null;
  position: number;
}

export interface StatusPage {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  is_public: boolean;
  created_at: string;
  updated_at: string;
  monitors: StatusPageMonitor[];
}

export interface StatusPageList {
  items: StatusPage[];
}

/** What the form sends. The monitors list is ordered, and replaces the old list. */
export interface StatusPageInput {
  slug: string;
  title: string;
  description: string | null;
  is_public: boolean;
  monitors: { monitor_id: string; display_name: string | null }[];
}

export function listStatusPages(): Promise<StatusPageList> {
  return apiFetch<StatusPageList>("/api/v1/status-pages");
}

export function createStatusPage(input: StatusPageInput): Promise<StatusPage> {
  return apiFetch<StatusPage>("/api/v1/status-pages", {
    method: "POST",
    body: input,
  });
}

export function updateStatusPage(
  id: string,
  input: StatusPageInput,
): Promise<StatusPage> {
  return apiFetch<StatusPage>(`/api/v1/status-pages/${id}`, {
    method: "PATCH",
    body: input,
  });
}

export function deleteStatusPage(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/status-pages/${id}`, { method: "DELETE" });
}

// ---- The public page. Matches PublicStatusPage in the backend. ----

export type OverallStatus =
  "operational" | "degraded" | "partial_outage" | "major_outage" | "unknown";

export type PublicMonitorStatus =
  "up" | "degraded" | "down" | "paused" | "pending";

export interface PublicDay {
  date: string; // YYYY-MM-DD, UTC
  uptime_percent: number | null; // null = no data that day
}

export interface PublicMonitor {
  name: string;
  status: PublicMonitorStatus;
  uptime_percent: number | null;
  days: PublicDay[];
}

export interface PublicIncident {
  monitor_name: string;
  status: "open" | "resolved";
  started_at: string;
  resolved_at: string | null;
}

export interface PublicStatus {
  title: string;
  description: string | null;
  overall_status: OverallStatus;
  generated_at: string;
  monitors: PublicMonitor[];
  incidents: PublicIncident[];
}

/** No login: visitors have no token, and a 401 here must never trigger a refresh. */
export function getPublicStatus(slug: string): Promise<PublicStatus> {
  return apiFetch<PublicStatus>(
    `/api/v1/public/status/${encodeURIComponent(slug)}`,
    {
      auth: false,
    },
  );
}
