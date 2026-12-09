import type { TimeseriesPoint } from "../api/monitorDetail";

export type HeatLevel = "none" | "ok" | "minor" | "warn" | "bad";

export interface HeatDay {
  date: string; // YYYY-MM-DD, in UTC like the backend's daily buckets
  uptime: number | null;
  checks: number;
  level: HeatLevel;
}

const DAY_MS = 86_400_000;

export function heatLevel(uptime: number | null): HeatLevel {
  if (uptime === null) return "none";
  if (uptime >= 99.9) return "ok";
  if (uptime >= 99) return "minor";
  if (uptime >= 95) return "warn";
  return "bad";
}

/** One cell per day for the last `days` days, ending today. Days without data stay empty. */
export function buildHeatmapDays(
  points: TimeseriesPoint[],
  days = 90,
  now: number = Date.now(),
): HeatDay[] {
  const byDate = new Map<string, TimeseriesPoint>();
  for (const point of points) {
    byDate.set(new Date(point.time).toISOString().slice(0, 10), point);
  }

  const current = new Date(now);
  const todayStart = Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate());

  const result: HeatDay[] = [];
  for (let back = days - 1; back >= 0; back -= 1) {
    const date = new Date(todayStart - back * DAY_MS).toISOString().slice(0, 10);
    const point = byDate.get(date);
    const uptime = point ? point.uptime_percent : null;
    result.push({ date, uptime, checks: point?.checks ?? 0, level: heatLevel(uptime) });
  }
  return result;
}
