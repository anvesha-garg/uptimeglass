import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetApiClientState } from "../api/client";
import { detailRoutes, KEYS, makePoint, SUMMARY } from "./detail-fixtures";
import { makeMonitor, monitorPage } from "./fixtures";
import { apiError, json, mockFetch } from "./mock-fetch";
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

describe("Monitor detail page", () => {
  it("shows the monitor, its status and its address", async () => {
    mockFetch(detailRoutes());
    await renderRoute("/monitors/m1");

    expect(await screen.findByRole("heading", { name: "Site A" })).toBeInTheDocument();
    expect(screen.getByText("Up")).toBeInTheDocument();
    expect(screen.getByText("https://example.com")).toBeInTheDocument();
    expect(screen.getByText(/Certificate|No certificate info/)).toBeInTheDocument();
  });

  it("shows the summary numbers", async () => {
    mockFetch(detailRoutes());
    await renderRoute("/monitors/m1");

    // Wait for the summary to load before looking inside its cards.
    const uptime = await screen.findByTestId("stat-uptime");
    expect(within(uptime).getByText("99.5%")).toBeInTheDocument();
    const stat = (id: string) => within(screen.getByTestId(`stat-${id}`));
    expect(stat("avg").getByText("120 ms")).toBeInTheDocument();
    expect(stat("p95").getByText("300 ms")).toBeInTheDocument();
    expect(stat("checks").getByText("200")).toBeInTheDocument();
  });

  it("shows no data as a dash, never as 100%", async () => {
    mockFetch(
      detailRoutes({
        [KEYS.summary24]: () =>
          json(200, {
            ...SUMMARY,
            checks: 0,
            failures: 0,
            uptime_percent: null,
            avg_ms: null,
            p95_ms: null,
          }),
        [KEYS.series24]: () => json(200, { window: "24h", bucket: "hour", points: [] }),
      }),
    );
    await renderRoute("/monitors/m1");

    const uptime = await screen.findByTestId("stat-uptime");
    expect(within(uptime).getByText("–")).toBeInTheDocument();
    expect(await screen.findByText("No latency data yet")).toBeInTheDocument();
  });

  it("describes the latency chart for screen readers", async () => {
    mockFetch(detailRoutes());
    await renderRoute("/monitors/m1");
    expect(
      await screen.findByRole("img", {
        name: /Latency chart with 2 points.*120 and 120 milliseconds/,
      }),
    ).toBeInTheDocument();
  });

  it("loads another time range when asked", async () => {
    const { calls } = mockFetch(
      detailRoutes({
        [KEYS.summary7]: () => json(200, { ...SUMMARY, window: "7d", checks: 1400 }),
        [KEYS.series7]: () => json(200, { window: "7d", bucket: "hour", points: [makePoint()] }),
      }),
    );
    const user = userEvent.setup();
    await renderRoute("/monitors/m1");
    await screen.findByTestId("stat-checks");

    expect(screen.getByRole("button", { name: "24 hours" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "7 days" }));

    expect(await within(screen.getByTestId("stat-checks")).findByText("1400")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
    expect(calls.some((call) => call.key === KEYS.summary7)).toBe(true);
  });

  it("draws one heatmap cell per day for 90 days", async () => {
    mockFetch(detailRoutes());
    await renderRoute("/monitors/m1");

    const heatmap = await screen.findByRole("list", { name: "Uptime by day, last 90 days" });
    expect(within(heatmap).getAllByRole("listitem")).toHaveLength(90);
  });

  it("lists the recent checks with their result and error", async () => {
    mockFetch(detailRoutes());
    await renderRoute("/monitors/m1");

    const table = await screen.findByRole("table", { name: "Recent checks" });
    expect(within(table).getAllByRole("row")).toHaveLength(3); // header and two checks
    expect(within(table).getByText("Success")).toBeInTheDocument();
    expect(within(table).getByText("Failed")).toBeInTheDocument();
    expect(within(table).getByText("timeout")).toBeInTheDocument();
    expect(within(table).getByText("123 ms")).toBeInTheDocument();
  });

  it("lists the monitor's incidents", async () => {
    mockFetch(
      detailRoutes({
        [KEYS.incidents]: () =>
          json(200, {
            items: [
              {
                id: "i1",
                monitor_id: "m1",
                started_at: "2026-01-01T10:00:00Z",
                resolved_at: null,
                status: "open",
                cause: "status_code",
                details: {},
                ai_summary: null,
              },
            ],
            total: 1,
            limit: 10,
            offset: 0,
          }),
      }),
    );
    await renderRoute("/monitors/m1");

    const card = within(await screen.findByTestId("monitor-incidents"));
    expect(await card.findByText("Open")).toBeInTheDocument();
    expect(card.getByText("status_code")).toBeInTheDocument();
  });

  it("says so when there are no incidents", async () => {
    mockFetch(detailRoutes());
    await renderRoute("/monitors/m1");
    expect(await screen.findByText(/No incidents/)).toBeInTheDocument();
  });

  it("shows an error in one section and lets the user retry it", async () => {
    let attempts = 0;
    mockFetch(
      detailRoutes({
        [KEYS.checks]: () => {
          attempts += 1;
          return attempts === 1
            ? apiError(500, "internal_error", "Something went wrong on our side.")
            : json(200, { items: [], total: 0, limit: 20, offset: 0 });
        },
      }),
    );
    const user = userEvent.setup();
    await renderRoute("/monitors/m1");

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on our side.");
    // The rest of the page still works.
    expect(screen.getByRole("heading", { name: "Site A" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No checks yet")).toBeInTheDocument();
  });

  it("shows a clear page for a monitor that does not exist", async () => {
    mockFetch(
      detailRoutes({
        [KEYS.monitor]: () => apiError(404, "not_found", "Monitor not found."),
      }),
    );
    await renderRoute("/monitors/m1");

    expect(await screen.findByRole("heading", { name: "Monitor not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to monitors" })).toHaveAttribute(
      "href",
      "/monitors",
    );
  });

  it("is reached from the monitor list", async () => {
    mockFetch({
      ...detailRoutes(),
      "GET /api/v1/monitors?limit=100": () => json(200, monitorPage([makeMonitor()])),
    });
    await renderRoute("/monitors");

    expect(await screen.findByRole("link", { name: "Site A" })).toHaveAttribute(
      "href",
      "/monitors/m1",
    );
  });
});
