import type { CheckRow, Summary, TimeseriesPoint } from "../api/monitorDetail";
import { AUTH_ROUTES, makeMonitor } from "./fixtures";
import { json } from "./mock-fetch";
import type { Handler } from "./mock-fetch";

export const SUMMARY: Summary = {
  window: "24h",
  status: "UP",
  checks: 200,
  failures: 1,
  uptime_percent: 99.5,
  avg_ms: 120,
  p50_ms: 110,
  p95_ms: 300,
  p99_ms: 400,
};

export function makePoint(overrides: Partial<TimeseriesPoint> = {}): TimeseriesPoint {
  return {
    time: "2026-01-01T10:00:00Z",
    checks: 60,
    failures: 0,
    uptime_percent: 100,
    avg_ms: 120,
    p95_ms: 300,
    ...overrides,
  };
}

export const CHECKS: CheckRow[] = [
  {
    id: "c1",
    checked_at: "2026-01-01T10:01:00Z",
    success: true,
    status_code: 200,
    latency_ms: 123,
    error_type: null,
    error_detail: null,
  },
  {
    id: "c2",
    checked_at: "2026-01-01T10:00:00Z",
    success: false,
    status_code: null,
    latency_ms: null,
    error_type: "timeout",
    error_detail: "No answer within 10 seconds.",
  },
];

export const KEYS = {
  monitor: "GET /api/v1/monitors/m1",
  summary24: "GET /api/v1/monitors/m1/summary?window=24h",
  summary7: "GET /api/v1/monitors/m1/summary?window=7d",
  series24: "GET /api/v1/monitors/m1/timeseries?window=24h&bucket=hour",
  series7: "GET /api/v1/monitors/m1/timeseries?window=7d&bucket=hour",
  heat: "GET /api/v1/monitors/m1/timeseries?window=90d&bucket=day",
  checks: "GET /api/v1/monitors/m1/checks?limit=20",
  incidents: "GET /api/v1/incidents?monitor_id=m1&limit=10",
  channels: "GET /api/v1/alert-channels",
  monitorChannels: "GET /api/v1/monitors/m1/alert-channels",
};

/** A signed-in visitor looking at monitor m1, with data for every section. */
export function detailRoutes(overrides: Record<string, Handler> = {}): Record<string, Handler> {
  const series = () =>
    json(200, { window: "24h", bucket: "hour", points: [makePoint(), makePoint({ time: "2026-01-01T11:00:00Z" })] });
  return {
    ...AUTH_ROUTES,
    [KEYS.monitor]: () => json(200, makeMonitor()),
    [KEYS.summary24]: () => json(200, SUMMARY),
    [KEYS.series24]: series,
    [KEYS.heat]: () =>
      json(200, { window: "90d", bucket: "day", points: [makePoint({ time: "2026-01-01T00:00:00Z" })] }),
    [KEYS.checks]: () => json(200, { items: CHECKS, total: 2, limit: 20, offset: 0 }),
    [KEYS.incidents]: () => json(200, { items: [], total: 0, limit: 10, offset: 0 }),
    [KEYS.channels]: () => json(200, { items: [], total: 0 }),
    [KEYS.monitorChannels]: () => json(200, { items: [], total: 0 }),
    ...overrides,
  };
}
