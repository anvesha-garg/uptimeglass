import { describe, expect, it } from "vitest";

import { ApiError } from "../api/client";
import { aiErrorMessage, isQuestionValid } from "../lib/ai";

describe("aiErrorMessage", () => {
  it("explains the rate limit in plain words", () => {
    const text = aiErrorMessage(new ApiError(429, "rate_limited", "Too many AI requests."));
    expect(text).toMatch(/this hour/);
  });

  it("hides provider details behind friendly messages", () => {
    expect(aiErrorMessage(new ApiError(502, "ai_error", "raw"))).toMatch(/could not answer/);
    expect(aiErrorMessage(new ApiError(503, "ai_unavailable", "raw"))).toMatch(/not available/);
  });

  it("falls back to the normal error text for other errors", () => {
    expect(aiErrorMessage(new ApiError(404, "not_found", "Monitor not found."))).toBe(
      "Monitor not found.",
    );
    expect(aiErrorMessage(new Error("boom"))).toMatch(/Something went wrong/);
  });
});

describe("isQuestionValid", () => {
  it.each([
    ["", false],
    ["  ab  ", false],
    ["abc", true],
    ["  Is it up?  ", true],
    ["x".repeat(300), true],
    ["x".repeat(301), false],
  ])("%j -> %s", (question, expected) => {
    expect(isQuestionValid(question)).toBe(expected);
  });
});
