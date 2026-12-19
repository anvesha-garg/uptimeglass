import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DigestResult, ExplainResult } from "../api/ai";
import { resetApiClientState } from "../api/client";
import { detailRoutes, KEYS, makePoint, SUMMARY } from "./detail-fixtures";
import { AUTH_ROUTES, makeMonitor, monitorPage } from "./fixtures";
import { apiError, json, mockFetch } from "./mock-fetch";
import type { Handler } from "./mock-fetch";
import { renderRoute } from "./render-app";

// jsdom has no layout, so the charts are replaced by simple stand-ins in these tests.
vi.mock("recharts", async () => {
  const React = await import("react");
  const Passthrough = ({ children }: { children?: unknown }) =>
    React.createElement("div", null, children as never);
  const Empty = () => null;
  return {
    ResponsiveContainer: Passthrough,
    LineChart: Passthrough,
    Line: Empty,
    XAxis: Empty,
    YAxis: Empty,
    CartesianGrid: Empty,
    Tooltip: Empty,
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetApiClientState();
});

const STATUS = "GET /api/v1/ai/status";
const EXPLAIN = "POST /api/v1/monitors/m1/ai/explain-anomaly";
const ASK = "POST /api/v1/monitors/m1/ai/ask";
const DIGEST = "POST /api/v1/ai/digest";

const ON: Handler = () => json(200, { enabled: true });

const EXPLAINED: ExplainResult = {
  explanation: "Latency rose at 10:00.\nThis is a guess.",
  anomalies: [{ time: "2026-01-01T10:00:00Z", p95_ms: 900, checks: 12, failures: 2 }],
  generated_at: "2026-01-01T12:00:00Z",
  cached: false,
};

const DIGESTED: DigestResult = {
  digest: "All good this week.",
  period_start: "2025-12-25T00:00:00Z",
  period_end: "2026-01-01T00:00:00Z",
  generated_at: "2026-01-01T00:00:00Z",
  cached: false,
};

function aiCalled(fetch: { mock: { calls: unknown[][] } }): boolean {
  return fetch.mock.calls.some((call) => String(call[0]) === "/api/v1/ai/status");
}

describe("AI on the monitor page", () => {
  it("is hidden when the server has no AI configured", async () => {
    const { fetch } = mockFetch(detailRoutes());
    await renderRoute("/monitors/m1");

    await screen.findByTestId("stat-uptime");
    await waitFor(() => expect(aiCalled(fetch)).toBe(true));
    expect(screen.queryByText("Explain anomalies")).not.toBeInTheDocument();
    expect(screen.queryByText("Ask about this monitor")).not.toBeInTheDocument();
  });

  it("stays hidden, without breaking the page, when the status check fails", async () => {
    mockFetch(detailRoutes({ [STATUS]: () => apiError(500, "internal_error", "boom") }));
    await renderRoute("/monitors/m1");

    expect(await screen.findByTestId("stat-uptime")).toBeInTheDocument();
    expect(screen.queryByText("Explain anomalies")).not.toBeInTheDocument();
  });

  it("explains anomalies on request and shows the unusual hours", async () => {
    const { calls } = mockFetch(
      detailRoutes({ [STATUS]: ON, [EXPLAIN]: () => json(200, EXPLAINED) }),
    );
    await renderRoute("/monitors/m1");
    const user = userEvent.setup();

    // Nothing is sent until the person clicks.
    const button = await screen.findByRole("button", { name: "Explain anomalies" });
    expect(calls.some((c) => c.key === EXPLAIN)).toBe(false);

    await user.click(button);

    expect(await screen.findByText(/Latency rose at 10:00/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === EXPLAIN)?.body).toEqual({ window: "24h" });
    expect(screen.getByRole("list", { name: "Unusual hours" })).toHaveTextContent(
      "p95 900 ms, 2 failed of 12 checks",
    );
    expect(screen.getByText(/can be wrong/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explain again" })).toBeInTheDocument();
  });

  it("shows AI text as plain text, never as HTML", async () => {
    mockFetch(
      detailRoutes({
        [STATUS]: ON,
        [EXPLAIN]: () =>
          json(200, { ...EXPLAINED, explanation: '<img src="x" alt="evil"> <b>bold</b>' }),
      }),
    );
    await renderRoute("/monitors/m1");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Explain anomalies" }));

    expect(await screen.findByText(/<img src="x" alt="evil">/)).toBeInTheDocument();
    expect(screen.queryByAltText("evil")).not.toBeInTheDocument();
  });

  it("says when the result is a saved one", async () => {
    mockFetch(
      detailRoutes({
        [STATUS]: ON,
        [EXPLAIN]: () => json(200, { ...EXPLAINED, cached: true }),
      }),
    );
    await renderRoute("/monitors/m1");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Explain anomalies" }));
    expect(await screen.findByText(/Saved result/)).toBeInTheDocument();
  });

  it("shows a friendly message when the hourly limit is reached", async () => {
    mockFetch(
      detailRoutes({
        [STATUS]: ON,
        [EXPLAIN]: () => apiError(429, "rate_limited", "Too many AI requests."),
      }),
    );
    await renderRoute("/monitors/m1");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Explain anomalies" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/this hour/);
    // The button works again, so the person can retry later.
    expect(screen.getByRole("button", { name: "Explain anomalies" })).toBeEnabled();
  });

  it("shows a friendly message when the AI provider fails", async () => {
    mockFetch(
      detailRoutes({
        [STATUS]: ON,
        [EXPLAIN]: () => apiError(502, "ai_error", "provider details"),
      }),
    );
    await renderRoute("/monitors/m1");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Explain anomalies" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/could not answer/);
    expect(alert).not.toHaveTextContent("provider details");
  });

  it("asks for the range that is selected, and 30 days for 90 days", async () => {
    const { calls } = mockFetch(
      detailRoutes({
        [STATUS]: ON,
        [EXPLAIN]: () => json(200, EXPLAINED),
        [KEYS.summary7]: () => json(200, { ...SUMMARY, window: "7d" }),
        [KEYS.series7]: () =>
          json(200, { window: "7d", bucket: "hour", points: [makePoint()] }),
        "GET /api/v1/monitors/m1/summary?window=90d": () =>
          json(200, { ...SUMMARY, window: "90d" }),
      }),
    );
    await renderRoute("/monitors/m1");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "7 days" }));
    await user.click(await screen.findByRole("button", { name: "Explain anomalies" }));
    await screen.findByText(/Latency rose/);
    expect(calls.filter((c) => c.key === EXPLAIN).at(-1)?.body).toEqual({ window: "7d" });

    // Changing the range clears the old answer, so it never describes the wrong period.
    await user.click(screen.getByRole("button", { name: "90 days" }));
    await waitFor(() => expect(screen.queryByText(/Latency rose/)).not.toBeInTheDocument());
    await user.click(await screen.findByRole("button", { name: "Explain anomalies" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.key === EXPLAIN).at(-1)?.body).toEqual({ window: "30d" }),
    );
  });

  it("asks a question, trimmed, and shows the answer", async () => {
    const { calls } = mockFetch(
      detailRoutes({ [STATUS]: ON, [ASK]: () => json(200, { answer: "It was steady." }) }),
    );
    await renderRoute("/monitors/m1");
    const user = userEvent.setup();

    const send = await screen.findByRole("button", { name: "Ask" });
    expect(send).toBeDisabled(); // an empty question cannot be sent

    const box = screen.getByLabelText("Your question");
    await user.type(box, "hi");
    expect(send).toBeDisabled(); // still too short
    await user.clear(box);
    await user.type(box, "  Was it slow today?  ");
    expect(send).toBeEnabled();
    await user.click(send);

    expect(await screen.findByText("It was steady.")).toBeInTheDocument();
    expect(calls.find((c) => c.key === ASK)?.body).toEqual({ question: "Was it slow today?" });
  });

  it("limits the question length in the box", async () => {
    mockFetch(detailRoutes({ [STATUS]: ON }));
    await renderRoute("/monitors/m1");

    const box = await screen.findByLabelText("Your question");
    expect(box).toHaveAttribute("maxlength", "300");
  });

  it("shows an error when asking fails", async () => {
    mockFetch(
      detailRoutes({
        [STATUS]: ON,
        [ASK]: () => apiError(429, "rate_limited", "Too many AI requests."),
      }),
    );
    await renderRoute("/monitors/m1");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Your question"), "Is it fast?");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/this hour/);
  });
});

describe("AI digest on the dashboard", () => {
  const LIST = "GET /api/v1/monitors?limit=100";
  const base = (extra: Record<string, Handler> = {}) => ({
    ...AUTH_ROUTES,
    [LIST]: () => json(200, monitorPage([makeMonitor()])),
    ...extra,
  });

  it("is hidden when AI is off", async () => {
    const { fetch } = mockFetch(base());
    await renderRoute("/");

    await screen.findByText("Total monitors");
    await waitFor(() => expect(aiCalled(fetch)).toBe(true));
    expect(screen.queryByTestId("digest-card")).not.toBeInTheDocument();
  });

  it("makes the digest only when asked", async () => {
    const { calls } = mockFetch(base({ [STATUS]: ON, [DIGEST]: () => json(200, DIGESTED) }));
    await renderRoute("/");
    const user = userEvent.setup();

    const button = await screen.findByRole("button", { name: "Generate digest" });
    expect(calls.some((c) => c.key === DIGEST)).toBe(false);

    await user.click(button);
    expect(await screen.findByText("All good this week.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh digest" })).toBeInTheDocument();
    expect(calls.filter((c) => c.key === DIGEST)).toHaveLength(1);
  });

  it("shows an error and lets the person try again", async () => {
    let attempts = 0;
    mockFetch(
      base({
        [STATUS]: ON,
        [DIGEST]: () => {
          attempts += 1;
          return attempts === 1 ? apiError(502, "ai_error", "raw") : json(200, DIGESTED);
        },
      }),
    );
    await renderRoute("/");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Generate digest" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not answer/);

    await user.click(screen.getByRole("button", { name: "Generate digest" }));
    expect(await screen.findByText("All good this week.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
