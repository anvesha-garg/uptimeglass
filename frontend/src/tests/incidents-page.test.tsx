import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetApiClientState } from "../api/client";
import { AUTH_ROUTES, makeMonitor, monitorPage } from "./fixtures";
import { incidentPage, makeIncident } from "./incident-fixtures";
import { apiError, json, mockFetch } from "./mock-fetch";
import type { Handler } from "./mock-fetch";
import { renderRoute } from "./render-app";

const KEYS = {
  all: "GET /api/v1/incidents?limit=20&offset=0",
  open: "GET /api/v1/incidents?status=open&limit=20&offset=0",
  resolved: "GET /api/v1/incidents?status=resolved&limit=20&offset=0",
  monitor: "GET /api/v1/incidents?monitor_id=m1&limit=20&offset=0",
  page2: "GET /api/v1/incidents?limit=20&offset=20",
};

/** A signed-in visitor with one monitor (m1, "Site A") and the given incident answers. */
function routes(overrides: Record<string, Handler> = {}): Record<string, Handler> {
  return {
    ...AUTH_ROUTES,
    "GET /api/v1/monitors?limit=100": () => json(200, monitorPage([makeMonitor()])),
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetApiClientState();
});

describe("Incidents page", () => {
  it("lists incidents with the monitor name, status and cause", async () => {
    mockFetch(
      routes({
        [KEYS.all]: () =>
          json(
            200,
            incidentPage([
              makeIncident(),
              makeIncident({
                id: "i2",
                status: "resolved",
                resolved_at: "2026-01-01T10:30:00Z",
                cause: "Timeout",
              }),
            ]),
          ),
      }),
    );
    await renderRoute("/incidents");

    const list = await screen.findByRole("list", { name: "Incidents" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Open")).toBeInTheDocument();
    expect(within(rows[0]).getByText("3 checks failed in a row")).toBeInTheDocument();
    expect(within(rows[0]).getByRole("link", { name: "Site A" })).toHaveAttribute(
      "href",
      "/monitors/m1",
    );
    expect(within(rows[1]).getByText("Resolved")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Timeout")).toBeInTheDocument();
  });

  it("explains an empty list when nothing has ever gone down", async () => {
    mockFetch(routes({ [KEYS.all]: () => json(200, incidentPage([])) }));
    await renderRoute("/incidents");

    expect(await screen.findByText("No incidents yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });

  it("narrows the list by status", async () => {
    const { calls } = mockFetch(
      routes({
        [KEYS.all]: () => json(200, incidentPage([makeIncident({ cause: "From the full list" })])),
        [KEYS.open]: () => json(200, incidentPage([makeIncident({ cause: "Only open ones" })])),
      }),
    );
    const user = userEvent.setup();
    await renderRoute("/incidents");
    await screen.findByText("From the full list");

    await user.selectOptions(screen.getByLabelText("Status"), "open");

    expect(await screen.findByText("Only open ones")).toBeInTheDocument();
    expect(calls.map((call) => call.key)).toContain(KEYS.open);
  });

  it("narrows the list by monitor", async () => {
    const { calls } = mockFetch(
      routes({
        [KEYS.all]: () => json(200, incidentPage([makeIncident({ cause: "From the full list" })])),
        [KEYS.monitor]: () => json(200, incidentPage([makeIncident({ cause: "Only Site A" })])),
      }),
    );
    const user = userEvent.setup();
    await renderRoute("/incidents");
    await screen.findByText("From the full list");
    await screen.findByRole("option", { name: "Site A" });

    await user.selectOptions(screen.getByLabelText("Monitor"), "m1");

    expect(await screen.findByText("Only Site A")).toBeInTheDocument();
    expect(calls.map((call) => call.key)).toContain(KEYS.monitor);
  });

  it("starts from the filters in the address and lets you clear them", async () => {
    mockFetch(
      routes({
        [KEYS.resolved]: () => json(200, incidentPage([])),
        [KEYS.all]: () => json(200, incidentPage([makeIncident({ cause: "Back to everything" })])),
      }),
    );
    const user = userEvent.setup();
    await renderRoute("/incidents?status=resolved");

    expect(await screen.findByText("No incidents match these filters")).toBeInTheDocument();
    expect(screen.getByLabelText("Status")).toHaveValue("resolved");

    await user.click(screen.getAllByRole("button", { name: "Clear filters" })[0]);

    expect(await screen.findByText("Back to everything")).toBeInTheDocument();
    expect(screen.getByLabelText("Status")).toHaveValue("all");
  });

  it("moves between pages", async () => {
    const { calls } = mockFetch(
      routes({
        [KEYS.all]: () =>
          json(200, incidentPage([makeIncident({ cause: "First page" })], { total: 45 })),
        [KEYS.page2]: () =>
          json(
            200,
            incidentPage([makeIncident({ id: "i2", cause: "Second page" })], {
              total: 45,
              offset: 20,
            }),
          ),
      }),
    );
    const user = userEvent.setup();
    await renderRoute("/incidents");
    await screen.findByText("First page");
    expect(screen.getByText("Showing 1–20 of 45")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText("Second page")).toBeInTheDocument();
    expect(screen.getByText("Showing 21–40 of 45")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
    expect(calls.map((call) => call.key)).toContain(KEYS.page2);
  });

  it("shows the server's message and a retry button when loading fails", async () => {
    let attempts = 0;
    mockFetch(
      routes({
        [KEYS.all]: () => {
          attempts += 1;
          return attempts === 1
            ? apiError(500, "server_error", "The incident list is unavailable.")
            : json(200, incidentPage([makeIncident({ cause: "Loaded after retry" })]));
        },
      }),
    );
    const user = userEvent.setup();
    await renderRoute("/incidents");

    expect(await screen.findByRole("alert")).toHaveTextContent("The incident list is unavailable.");
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Loaded after retry")).toBeInTheDocument();
  });

  it("is reachable from the sidebar", async () => {
    mockFetch(routes({ [KEYS.all]: () => json(200, incidentPage([])) }));
    const user = userEvent.setup();
    await renderRoute("/");

    const nav = await screen.findByRole("navigation", { name: "Main" });
    await user.click(within(nav).getByRole("link", { name: "Incidents" }));

    expect(await screen.findByRole("heading", { name: "Incidents" })).toBeInTheDocument();
  });
});
