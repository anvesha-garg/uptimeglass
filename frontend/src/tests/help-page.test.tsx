import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetApiClientState } from "../api/client";
import { SECTIONS } from "../lib/help";
import { AUTH_ROUTES, makeMonitor, monitorPage } from "./fixtures";
import { json, mockFetch } from "./mock-fetch";
import { renderRoute } from "./render-app";

afterEach(() => {
  vi.unstubAllGlobals();
  resetApiClientState();
});

describe("Help page", () => {
  it("shows every section with its title and a contents list", async () => {
    mockFetch({ ...AUTH_ROUTES });
    await renderRoute("/help");

    expect(await screen.findByRole("heading", { name: "Help", level: 1 })).toBeInTheDocument();
    const contents = screen.getByRole("region", { name: "Contents" });
    for (const section of SECTIONS) {
      expect(screen.getByRole("heading", { name: section.title, level: 2 })).toBeInTheDocument();
      expect(within(contents).getByRole("link", { name: section.title })).toHaveAttribute(
        "href",
        `#${section.id}`,
      );
    }
  });

  it("is reachable from the sidebar", async () => {
    mockFetch({ ...AUTH_ROUTES });
    await renderRoute("/");
    await userEvent.click(await screen.findByRole("link", { name: "Help" }));
    expect(await screen.findByRole("heading", { name: "Help", level: 1 })).toBeInTheDocument();
  });
});

describe("Info tips in the app", () => {
  it("explain the fields of the monitor form", async () => {
    mockFetch({ ...AUTH_ROUTES });
    await renderRoute("/monitors");
    await userEvent.click(await screen.findByRole("button", { name: "Add your first monitor" }));

    for (const name of ["Method", "Check every", "Timeout", "Expected status", "Keyword"]) {
      expect(screen.getByRole("button", { name: `What is ${name}?` })).toBeInTheDocument();
    }
  });

  it("explain the statuses on the dashboard", async () => {
    mockFetch({
      ...AUTH_ROUTES,
      "GET /api/v1/monitors?limit=100": () => json(200, monitorPage([makeMonitor({})])),
    });
    await renderRoute("/");

    await userEvent.click(await screen.findByRole("button", { name: "What is Degraded?" }));
    expect(screen.getByRole("note")).toHaveTextContent("slower than usual");
  });
});
