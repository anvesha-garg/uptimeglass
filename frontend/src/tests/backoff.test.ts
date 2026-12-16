import { describe, expect, it } from "vitest";

import { BACKOFF_CAP_MS, backoffDelay } from "../lib/backoff";

describe("backoffDelay", () => {
  it("doubles each attempt (lowest jitter keeps half)", () => {
    expect([0, 1, 2, 3].map((n) => backoffDelay(n, () => 0))).toEqual([500, 1000, 2000, 4000]);
  });

  it("uses the full ceiling at highest jitter", () => {
    expect([0, 1, 2].map((n) => backoffDelay(n, () => 1))).toEqual([1000, 2000, 4000]);
  });

  it("never goes above the cap", () => {
    expect(backoffDelay(50, () => 1)).toBe(BACKOFF_CAP_MS);
    expect(backoffDelay(1000, () => 1)).toBe(BACKOFF_CAP_MS);
  });

  it("stays inside the jitter range", () => {
    for (let i = 0; i < 50; i++) {
      const delay = backoffDelay(3);
      expect(delay).toBeGreaterThanOrEqual(4000);
      expect(delay).toBeLessThanOrEqual(8000);
    }
  });

  it("treats a negative attempt as the first one", () => {
    expect(backoffDelay(-5, () => 0)).toBe(500);
  });
});
