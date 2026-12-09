import { describe, expect, it } from "vitest";

import { daysUntil, formatDuration, formatMs, formatPercent, sslLabel } from "../lib/detailFormat";

const NOW = Date.parse("2026-01-10T12:00:00Z");

describe("formatPercent and formatMs", () => {
  it("shows an en dash when there is no data", () => {
    expect(formatPercent(null)).toBe("–");
    expect(formatMs(null)).toBe("–");
  });

  it("formats numbers", () => {
    expect(formatPercent(99.5)).toBe("99.5%");
    expect(formatPercent(0)).toBe("0%");
    expect(formatMs(120.4)).toBe("120 ms");
  });
});

describe("formatDuration", () => {
  const start = "2026-01-10T00:00:00Z";

  it.each([
    ["2026-01-10T00:00:45Z", "45 s"],
    ["2026-01-10T00:12:00Z", "12 min"],
    ["2026-01-10T03:05:00Z", "3 h 5 min"],
    ["2026-01-10T03:00:00Z", "3 h"],
    ["2026-01-12T04:00:00Z", "2 d 4 h"],
    ["2026-01-12T00:00:00Z", "2 d"],
  ])("formats a duration ending at %s as %s", (end, expected) => {
    expect(formatDuration(start, end, NOW)).toBe(expected);
  });

  it("measures an open incident up to now", () => {
    expect(formatDuration("2026-01-10T11:30:00Z", null, NOW)).toBe("30 min");
  });

  it("never goes negative", () => {
    expect(formatDuration("2026-01-10T13:00:00Z", null, NOW)).toBe("0 s");
  });
});

describe("daysUntil and sslLabel", () => {
  it("counts whole days", () => {
    expect(daysUntil("2026-01-20T12:00:00Z", NOW)).toBe(10);
    expect(daysUntil("2026-01-10T18:00:00Z", NOW)).toBe(0);
  });

  it("describes the certificate", () => {
    expect(sslLabel(null, NOW)).toBe("No certificate info");
    expect(sslLabel("2026-01-20T12:00:00Z", NOW)).toBe("Certificate expires in 10 d");
    expect(sslLabel("2026-01-10T18:00:00Z", NOW)).toBe("Certificate expires today");
    expect(sslLabel("2026-01-07T12:00:00Z", NOW)).toBe("Certificate expired 3 d ago");
  });
});
