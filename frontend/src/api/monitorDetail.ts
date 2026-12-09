import { apiFetch } from "./client";
import type { IncidentPage } from "./incidents";
import type { Monitor } from "./monitors";

export type TimeWindow = "24h" | "7d" | "30d" | "90d";
export type Bucket = "hour" | "day";

export interface Summary {
  window: string;
  status: string;
  checks: number;
  failures: number;
  uptime_percent: number | null; // null means "no data", not 100%
  avg_ms: number | null;
  p50_ms: number | null;
  p95_ms: number | null;
  p99_ms: number | null;
}

export interface TimeseriesPoint {
  time: string;
  checks: number;
  failures: number;
  uptime_percent: number | null;
  avg_ms: number | null;
  p95_ms: number | null;
}

export interface Timeseries {
  window: string;
  bucket: string;
  points: TimeseriesPoint[];
}

export interface CheckRow {
  id: string;
  checked_at: string;
  success: boolean;
  status_code: number | null;
  latency_ms: number | null;
  error_type: string | null;
  error_detail: string | null;
}

export interface CheckPage {
  items: CheckRow[];
  total: number;
  limit: number;
  offset: number;
}

export function getMonitor(id: string): Promise<Monitor> {
  return apiFetch<Monitor>(`/api/v1/monitors/${id}`);
}

export function getSummary(id: string, window: TimeWindow): Promise<Summary> {
  return apiFetch<Summary>(`/api/v1/monitors/${id}/summary?window=${window}`);
}

export function getTimeseries(id: string, window: TimeWindow, bucket: Bucket): Promise<Timeseries> {
  return apiFetch<Timeseries>(`/api/v1/monitors/${id}/timeseries?window=${window}&bucket=${bucket}`);
}

export function listChecks(id: string, limit = 20): Promise<CheckPage> {
  return apiFetch<CheckPage>(`/api/v1/monitors/${id}/checks?limit=${limit}`);
}

export function listMonitorIncidents(id: string, limit = 10): Promise<IncidentPage> {
  return apiFetch<IncidentPage>(`/api/v1/incidents?monitor_id=${id}&limit=${limit}`);
}
