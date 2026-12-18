import { describe, expect, it } from "vitest";

import { OVERALL, incidentDuration, publicUrl, slugError, toBadgeStatus } from "../lib/statusPage";

describe("slugError", () => {
  it("accepts good slugs", () => {
    for (const slug of ["acme", "my-company", "a1b", "x".repeat(40), "team-42-status"]) {
      expect(slugError(slug)).toBeNull();
    }
  });

  it("rejects bad length", () => {
    expect(slugError("ab")).toMatch(/3 to 40/);
    expect(slugError("x".repeat(41))).toMatch(/3 to 40/);
    expect(slugError("")).toMatch(/3 to 40/);
  });

  it("rejects bad characters", () => {
    for (const slug of ["UPPER", "has space", "-lead", "trail-", "double--hyphen", "under_score"]) {
      expect(slugError(slug)).toMatch(/lowercase/);
    }
  });

  it("rejects reserved words", () => {
    expect(slugError("admin")).toMatch(/reserved/);
    expect(slugError("status")).toMatch(/reserved/);
  });
});

describe("publicUrl", () => {
  it("joins the origin and the slug", () => {
    expect(publicUrl("acme", "https://uptime.example.com")).toBe(
      "https://uptime.example.com/status/acme",
    );
  });
});

describe("incidentDuration", () => {
  const start = "2026-01-01T00:00:00Z";
  const at = (minutes: number) => new Date(Date.parse(start) + minutes * 60_000).toISOString();

  it("formats resolved incidents", () => {
    expect(incidentDuration(start, at(0))).toBe("less than a minute");
    expect(incidentDuration(start, at(12))).toBe("12 min");
    expect(incidentDuration(start, at(60))).toBe("1 h");
    expect(incidentDuration(start, at(185))).toBe("3 h 5 min");
    expect(incidentDuration(start, at(24 * 60))).toBe("1 d");
    expect(incidentDuration(start, at(52 * 60))).toBe("2 d 4 h");
  });

  it("counts an open incident up to now", () => {
    expect(incidentDuration(start, null, Date.parse(start) + 5 * 60_000)).toBe("5 min");
  });

  it("never goes negative", () => {
    expect(incidentDuration(at(10), at(0))).toBe("less than a minute");
  });
});

describe("labels", () => {
  it("has a word for every overall state", () => {
    expect(Object.keys(OVERALL).sort()).toEqual(
      ["degraded", "major_outage", "operational", "partial_outage", "unknown"].sort(),
    );
    for (const item of Object.values(OVERALL)) expect(item.label.length).toBeGreaterThan(3);
  });

  it("maps public statuses to badge statuses", () => {
    expect(toBadgeStatus("up")).toBe("UP");
    expect(toBadgeStatus("degraded")).toBe("DEGRADED");
  });
});
