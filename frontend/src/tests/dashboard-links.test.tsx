import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetApiClientState } from "../api/client";
import { AUTH_ROUTES, makeMonitor, monitorPage } from "./fixtures";
import { json, mockFetch } from "./mock-fetch";
import { renderRoute } from "./render-app";

afterEach(() => {
  vi.unstubAllGlobals();
  resetApiClientState();
});

describe("Dashboard links", () => {
  it("links a monitor that needs attention to its page", async () => {
    mockFetch({
      ...AUTH_ROUTES,
      "GET /api/v1/monitors?limit=100": () =>
        json(200, monitorPage([makeMonitor({ id: "m9", name: "Broken", status: "DOWN" })])),
    });
    await renderRoute("/");

    expect(await screen.findByRole("link", { name: "Broken" })).toHaveAttribute(
      "href",
      "/monitors/m9",
    );
  });

  it("links the open incidents card to the filtered list", async () => {
    mockFetch({ ...AUTH_ROUTES });
    await renderRoute("/");

    expect(await screen.findByRole("link", { name: "View open incidents" })).toHaveAttribute(
      "href",
      "/incidents?status=open",
    );
  });
});
