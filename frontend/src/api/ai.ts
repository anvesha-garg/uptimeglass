import { apiFetch } from "./client";

/** Matches the AI routes in the backend. */
export type ExplainWindow = "24h" | "7d" | "30d";

export interface AiStatus {
  enabled: boolean;
}

export interface Anomaly {
  time: string;
  p95_ms: number | null;
  checks: number;
  failures: number;
}

export interface ExplainResult {
  explanation: string;
  anomalies: Anomaly[];
  generated_at: string;
  cached: boolean;
}

export interface AskResult {
  answer: string;
}

export interface DigestResult {
  digest: string;
  period_start: string;
  period_end: string;
  generated_at: string;
  cached: boolean;
}

export function getAiStatus(): Promise<AiStatus> {
  return apiFetch<AiStatus>("/api/v1/ai/status");
}

export function explainAnomaly(monitorId: string, window: ExplainWindow): Promise<ExplainResult> {
  return apiFetch<ExplainResult>(`/api/v1/monitors/${monitorId}/ai/explain-anomaly`, {
    method: "POST",
    body: { window },
  });
}

export function askMonitor(monitorId: string, question: string): Promise<AskResult> {
  return apiFetch<AskResult>(`/api/v1/monitors/${monitorId}/ai/ask`, {
    method: "POST",
    body: { question },
  });
}

export function createDigest(): Promise<DigestResult> {
  return apiFetch<DigestResult>("/api/v1/ai/digest", { method: "POST" });
}
