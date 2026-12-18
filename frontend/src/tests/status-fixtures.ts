import type {
  PublicDay,
  PublicMonitor,
  PublicStatus,
  StatusPage,
} from "../api/statusPages";

export function makePage(overrides: Partial<StatusPage> = {}): StatusPage {
  return {
    id: "p1",
    slug: "acme",
    title: "Acme status",
    description: null,
    is_public: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    monitors: [],
    ...overrides,
  };
}

export function pageList(items: StatusPage[]) {
  return { items };
}

export function makeDays(count = 90, uptime: number | null = 100): PublicDay[] {
  return Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10),
    uptime_percent: uptime,
  }));
}

export function makePublicMonitor(overrides: Partial<PublicMonitor> = {}): PublicMonitor {
  return {
    name: "Website",
    status: "up",
    uptime_percent: 99.95,
    days: makeDays(),
    ...overrides,
  };
}

export function makePublicStatus(overrides: Partial<PublicStatus> = {}): PublicStatus {
  return {
    title: "Acme status",
    description: "Live status of Acme services",
    overall_status: "operational",
    generated_at: new Date().toISOString(),
    monitors: [makePublicMonitor()],
    incidents: [],
    ...overrides,
  };
}
