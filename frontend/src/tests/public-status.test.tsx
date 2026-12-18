import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppRouter } from "../AppRouter";
import { resetApiClientState } from "../api/client";
import { ToastProvider } from "../components/glass/ToastProvider";
import { makeDays, makePublicMonitor, makePublicStatus } from "./status-fixtures";
import { apiError, json, mockFetch } from "./mock-fetch";

const URL = "GET /api/v1/public/status/acme";

afterEach(() => {
  vi.unstubAllGlobals();
  resetApiClientState();
});

/** The whole router, at a path. Visitors are not signed in, so no auth route is mocked. */
async function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <AppRouter />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return result;
}

describe("Public status page", () => {
  it("shows the title, the headline, the services and the bars", async () => {
    const { calls } = mockFetch({ [URL]: () => json(200, makePublicStatus()) });
    await renderAt("/status/acme");

    expect(await screen.findByRole("heading", { name: "Acme status", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Live status of Acme services")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("All systems operational");

    const services = screen.getByRole("list", { name: "Services" });
    const row = within(services).getByRole("listitem");
    expect(within(row).getByText("Website")).toBeInTheDocument();
    expect(within(row).getByText("Up")).toBeInTheDocument();
    expect(within(row).getByText("99.95% uptime over the last 90 days")).toBeInTheDocument();
    const strip = within(row).getByRole("img", {
      name: "Website: 99.95% uptime over the last 90 days",
    });
    expect(strip.children).toHaveLength(90);

    // The visitor is not signed in: the page asks for itself, and nothing else.
    expect(calls.map((c) => c.key)).toEqual([URL]);
    expect(calls[0].headers.Authorization).toBeUndefined();
  });

  it("does not try to refresh a session for a visitor", async () => {
    // mockFetch fails the test on any request it does not know, so an /auth/refresh call
    // from the AuthProvider would make this test fail.
    const { calls } = mockFetch({ [URL]: () => json(200, makePublicStatus()) });
    await renderAt("/status/acme");
    await screen.findByText("Services");
    expect(calls.some((c) => c.key.includes("/auth/"))).toBe(false);
  });

  it("writes every state in words", async () => {
    mockFetch({
      [URL]: () =>
        json(
          200,
          makePublicStatus({
            overall_status: "partial_outage",
            monitors: [
              makePublicMonitor({ name: "API", status: "down", uptime_percent: 90 }),
              makePublicMonitor({ name: "Web", status: "degraded" }),
              makePublicMonitor({
                name: "Old",
                status: "paused",
                uptime_percent: null,
                days: makeDays(90, null),
              }),
            ],
          }),
        ),
    });
    await renderAt("/status/acme");
    expect(await screen.findByText("Partial outage")).toBeInTheDocument();
    expect(screen.getByText("Down")).toBeInTheDocument();
    expect(screen.getByText("Degraded")).toBeInTheDocument();
    expect(screen.getByText("Paused")).toBeInTheDocument();
    expect(screen.getByText("No uptime data yet")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Old: no uptime data yet" })).toBeInTheDocument();
  });

  it("shows a message when nothing is on the page yet", async () => {
    mockFetch({
      [URL]: () => json(200, makePublicStatus({ overall_status: "unknown", monitors: [] })),
    });
    await renderAt("/status/acme");
    expect(await screen.findByText("Status not available yet")).toBeInTheDocument();
    expect(screen.getByText("No services are shown on this page yet.")).toBeInTheDocument();
    expect(screen.getByText("No incidents in the last 14 days.")).toBeInTheDocument();
  });

  it("lists incidents, ongoing and resolved", async () => {
    mockFetch({
      [URL]: () =>
        json(
          200,
          makePublicStatus({
            overall_status: "major_outage",
            incidents: [
              {
                monitor_name: "Website",
                status: "open",
                started_at: "2026-01-02T10:00:00Z",
                resolved_at: null,
              },
              {
                monitor_name: "API",
                status: "resolved",
                started_at: "2026-01-01T10:00:00Z",
                resolved_at: "2026-01-01T10:12:00Z",
              },
            ],
          }),
        ),
    });
    await renderAt("/status/acme");
    const list = await screen.findByRole("list", { name: "Recent incidents" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("Ongoing")).toBeInTheDocument();
    expect(within(items[0]).getByText(/Down for/)).toBeInTheDocument();
    expect(within(items[1]).getByText("Resolved")).toBeInTheDocument();
    expect(within(items[1]).getByText(/Lasted 12 min/)).toBeInTheDocument();
  });

  it("shows a clear page for an unknown or private address", async () => {
    mockFetch({ [URL]: () => apiError(404, "not_found", "Status page not found.") });
    await renderAt("/status/acme");
    expect(await screen.findByRole("heading", { name: "Status page not found" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("offers a retry when the server fails", async () => {
    let fail = true;
    mockFetch({
      [URL]: () =>
        fail ? apiError(500, "internal_error", "Something broke.") : json(200, makePublicStatus()),
    });
    await renderAt("/status/acme");
    // The hook retries a failed request once (after about a second), so wait a little longer.
    expect(await screen.findByRole("alert", {}, { timeout: 4000 })).toHaveTextContent(
      "Something broke.",
    );
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("All systems operational")).toBeInTheDocument();
  });

  it("sets the browser tab title", async () => {
    mockFetch({ [URL]: () => json(200, makePublicStatus()) });
    await renderAt("/status/acme");
    await screen.findByText("Services");
    expect(document.title).toBe("Acme status – Status");
  });

  it("can switch theme without an account", async () => {
    localStorage.clear();
    mockFetch({ [URL]: () => json(200, makePublicStatus()) });
    await renderAt("/status/acme");
    await userEvent.click(await screen.findByRole("button", { name: "Switch to light theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
