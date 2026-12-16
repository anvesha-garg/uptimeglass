import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetApiClientState } from "../api/client";
import { FakeWebSocket } from "./fake-websocket";
import { AUTH_ROUTES, makeMonitor, monitorPage } from "./fixtures";
import { json, mockFetch } from "./mock-fetch";
import { renderRoute } from "./render-app";

const tick = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

describe("live updates in the app", () => {
  beforeEach(() => {
    FakeWebSocket.reset();
    resetApiClientState();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows the connection state in the top bar", async () => {
    mockFetch({ ...AUTH_ROUTES });
    await renderRoute("/");
    await tick();
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent("Connecting…");

    await act(async () => {
      FakeWebSocket.last.open();
      FakeWebSocket.last.receive({ type: "ready" });
    });
    expect(screen.getByText("Live")).toBeInTheDocument();

    await act(async () => FakeWebSocket.last.serverClose(1006));
    expect(screen.getByText("Offline – retrying")).toBeInTheDocument();
  });

  it("authenticates with the in-memory token", async () => {
    mockFetch({ ...AUTH_ROUTES });
    await renderRoute("/");
    await tick();
    await act(async () => FakeWebSocket.last.open());
    expect(JSON.parse(FakeWebSocket.last.sent[0] ?? "")).toEqual({ type: "auth", token: "tok" });
    expect(FakeWebSocket.last.url).toMatch(/^ws:\/\/.+\/api\/v1\/ws$/);
  });

  it("refetches the monitor list when a check event arrives", async () => {
    let name = "Site A";
    const list = vi.fn(() => json(200, monitorPage([makeMonitor({ name })])));
    mockFetch({ ...AUTH_ROUTES, "GET /api/v1/monitors?limit=100": list });
    await renderRoute("/monitors");
    await tick();
    await act(async () => {
      FakeWebSocket.last.open();
      FakeWebSocket.last.receive({ type: "ready" });
    });
    expect(await screen.findByText("Site A")).toBeInTheDocument();
    const before = list.mock.calls.length;

    name = "Site B";
    await act(async () => {
      FakeWebSocket.last.receive({ type: "check.recorded", data: { monitor_id: "m1" } });
    });
    await tick(400); // the 250 ms debounce
    expect(list.mock.calls.length).toBeGreaterThan(before);
    expect(await screen.findByText("Site B")).toBeInTheDocument();
  });
});
