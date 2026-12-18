import type { OverallStatus, PublicMonitorStatus } from "../api/statusPages";
import type { MonitorStatus } from "../components/glass/StatusBadge";

// These mirror the backend rules (app/schemas/status_page.py). The backend is the judge;
// checking here only saves the user a round trip.
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MIN_SLUG_LENGTH = 3;
export const MAX_SLUG_LENGTH = 40;
export const MAX_PAGES = 5;
export const MAX_MONITORS_PER_PAGE = 20;
export const RESERVED_SLUGS: readonly string[] = [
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
];

/** A message for the first problem with a slug, or null when it is fine. */
export function slugError(value: string): string | null {
  if (value.length < MIN_SLUG_LENGTH || value.length > MAX_SLUG_LENGTH) {
    return `Use ${MIN_SLUG_LENGTH} to ${MAX_SLUG_LENGTH} characters.`;
  }
  if (!SLUG_PATTERN.test(value)) {
    return "Use only lowercase letters, digits and single hyphens (like my-company).";
  }
  if (RESERVED_SLUGS.includes(value))
    return "This address is reserved. Please pick another.";
  return null;
}

export function publicUrl(
  slug: string,
  origin: string = window.location.origin,
): string {
  return `${origin}/status/${slug}`;
}

type Tone = "ok" | "warn" | "bad" | "muted";

/** The headline for each overall state. The words carry the meaning, the color only helps. */
export const OVERALL: Record<
  OverallStatus,
  { label: string; icon: string; tone: Tone }
> = {
  operational: { label: "All systems operational", icon: "✓", tone: "ok" },
  degraded: { label: "Degraded performance", icon: "!", tone: "warn" },
  partial_outage: { label: "Partial outage", icon: "▲", tone: "bad" },
  major_outage: { label: "Major outage", icon: "✕", tone: "bad" },
  unknown: { label: "Status not available yet", icon: "?", tone: "muted" },
};

export function toBadgeStatus(status: PublicMonitorStatus): MonitorStatus {
  return status.toUpperCase() as MonitorStatus;
}

/** "12 min", "3 h 5 min", "2 d 4 h". An unresolved incident counts up to `now`. */
export function incidentDuration(
  startedAt: string,
  resolvedAt: string | null,
  now: number = Date.now(),
): string {
  const end = resolvedAt ? Date.parse(resolvedAt) : now;
  const minutes = Math.max(
    0,
    Math.floor((end - Date.parse(startedAt)) / 60_000),
  );
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const rest = hours % 24;
  const days = Math.floor(hours / 24);
  return rest ? `${days} d ${rest} h` : `${days} d`;
}
