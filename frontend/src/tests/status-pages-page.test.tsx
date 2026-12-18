import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetApiClientState } from "../api/client";
import type { Monitor } from "../api/monitors";
import type { StatusPage } from "../api/statusPages";
import { AUTH_ROUTES, makeMonitor, monitorPage } from "./fixtures";
import { apiError, json, mockFetch, noContent } from "./mock-fetch";
import type { Handler } from "./mock-fetch";
import { renderRoute } from "./render-app";
import { makePage, pageList } from "./status-fixtures";

const LIST = "GET /api/v1/status-pages";
const MONITORS = "GET /api/v1/monitors?limit=100";

afterEach(() => {
  vi.unstubAllGlobals();
  resetApiClientState();
});

const SITE_A = makeMonitor({ id: "m1", name: "Site A" });
const SITE_B = makeMonitor({ id: "m2", name: "Site B" });

function setup(
  initial: StatusPage[],
  extra: Record<string, Handler> = {},
  monitors: Monitor[] = [SITE_A, SITE_B],
) {
  const state = { pages: initial };
  const fetchMock = mockFetch({
    ...AUTH_ROUTES,
    [LIST]: () => json(200, pageList(state.pages)),
    [MONITORS]: () => json(200, monitorPage(monitors)),
    ...extra,
  });
  return { state, ...fetchMock };
}

describe("Status pages management", () => {
  it("lists pages with their state written out and a link", async () => {
    setup([
      makePage({
        id: "p1",
        slug: "acme",
        title: "Acme status",
        monitors: [{ monitor_id: "m1", monitor_name: "Site A", display_name: null, position: 0 }],
      }),
      makePage({ id: "p2", slug: "internal", title: "Internal", is_public: false }),
    ]);
    await renderRoute("/status-pages");

    const list = await screen.findByRole("list", { name: "Status pages" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Public")).toBeInTheDocument();
    expect(within(rows[0]).getByText("1 monitor")).toBeInTheDocument();
    expect(within(rows[0]).getByRole("link")).toHaveAttribute(
      "href",
      `${window.location.origin}/status/acme`,
    );
    expect(within(rows[0]).getByRole("button", { name: "Copy link" })).toBeInTheDocument();
    expect(within(rows[1]).getByText("Private")).toBeInTheDocument();
    expect(within(rows[1]).getByText(/Hidden from the public/)).toBeInTheDocument();
    expect(within(rows[1]).queryByRole("link")).not.toBeInTheDocument();
    expect(within(rows[1]).queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
    expect(screen.getByText("2 of 5 pages")).toBeInTheDocument();
  });

  it("shows an empty state with a way to create the first page", async () => {
    setup([]);
    await renderRoute("/status-pages");
    expect(await screen.findByText("No status pages yet")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Create your first page" }));
    expect(screen.getByRole("dialog", { name: "New status page" })).toBeInTheDocument();
  });

  it("disables the button at the limit of 5 pages", async () => {
    setup(Array.from({ length: 5 }, (_, i) => makePage({ id: `p${i}`, slug: `page-${i}` })));
    await renderRoute("/status-pages");
    await screen.findByRole("list", { name: "Status pages" });
    expect(screen.getByRole("button", { name: "New status page" })).toBeDisabled();
    expect(screen.getByText("5 of 5 pages")).toBeInTheDocument();
  });

  it("creates a page with chosen monitors and public names", async () => {
    const { state, calls } = setup([], {
      "POST /api/v1/status-pages": (request) => {
        const body = request.body as { slug: string; title: string };
        state.pages = [makePage({ id: "new", slug: body.slug, title: body.title })];
        return json(201, state.pages[0]);
      },
    });
    await renderRoute("/status-pages");
    await screen.findByText("No status pages yet");
    await userEvent.click(screen.getByRole("button", { name: "New status page" }));

    await userEvent.type(screen.getByLabelText("Address"), "my-company");
    await userEvent.type(screen.getByLabelText("Title"), "My Company");
    await userEvent.click(await screen.findByRole("button", { name: "Add Site B" }));
    await userEvent.click(screen.getByRole("button", { name: "Add Site A" }));
    await userEvent.type(screen.getByLabelText("Public name for Site A"), "Website");
    await userEvent.click(screen.getByRole("button", { name: "Create page" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const post = calls.find((c) => c.key === "POST /api/v1/status-pages");
    expect(post?.body).toEqual({
      slug: "my-company",
      title: "My Company",
      description: null,
      is_public: true,
      // The order the user picked: B first, then A. An empty public name is sent as null.
      monitors: [
        { monitor_id: "m2", display_name: null },
        { monitor_id: "m1", display_name: "Website" },
      ],
    });
    expect(await screen.findByText("My Company")).toBeInTheDocument();
    expect(screen.getByText("Status page created.")).toBeInTheDocument();
  });

  it("checks the address and title before sending anything", async () => {
    const { calls } = setup([]);
    await renderRoute("/status-pages");
    await screen.findByText("No status pages yet");
    await userEvent.click(screen.getByRole("button", { name: "New status page" }));

    await userEvent.type(screen.getByLabelText("Address"), "Bad Slug");
    await userEvent.click(screen.getByRole("button", { name: "Create page" }));
    expect(screen.getByText(/lowercase letters/)).toBeInTheDocument();
    expect(screen.getByText("Enter a title.")).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Address"));
    await userEvent.type(screen.getByLabelText("Address"), "admin");
    await userEvent.click(screen.getByRole("button", { name: "Create page" }));
    expect(screen.getByText(/reserved/)).toBeInTheDocument();
    expect(calls.some((c) => c.key === "POST /api/v1/status-pages")).toBe(false);
  });

  it("shows a taken address next to the field", async () => {
    setup([], {
      "POST /api/v1/status-pages": () =>
        apiError(409, "slug_taken", "That address is already in use. Please pick another."),
    });
    await renderRoute("/status-pages");
    await screen.findByText("No status pages yet");
    await userEvent.click(screen.getByRole("button", { name: "New status page" }));
    await userEvent.type(screen.getByLabelText("Address"), "taken-name");
    await userEvent.type(screen.getByLabelText("Title"), "T");
    await userEvent.click(screen.getByRole("button", { name: "Create page" }));
    expect(await screen.findByText(/already in use/)).toBeInTheDocument();
    expect(screen.getByLabelText("Address")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("dialog")).toBeInTheDocument(); // the form stays open
  });

  it("edits a page: reorder, remove, rename and make private", async () => {
    const page = makePage({
      description: "Old",
      monitors: [
        { monitor_id: "m1", monitor_name: "Site A", display_name: "Web", position: 0 },
        { monitor_id: "m2", monitor_name: "Site B", display_name: null, position: 1 },
      ],
    });
    const { calls } = setup([page], {
      "PATCH /api/v1/status-pages/p1": () => json(200, page),
    });
    await renderRoute("/status-pages");
    const row = (await screen.findByRole("list", { name: "Status pages" })).querySelector("li");
    await userEvent.click(within(row as HTMLElement).getByRole("button", { name: "Edit" }));

    const dialog = await screen.findByRole("dialog", { name: "Edit status page" });
    expect(within(dialog).getByLabelText("Address")).toHaveValue("acme");
    expect(within(dialog).getByLabelText("Public name for Site A")).toHaveValue("Web");

    await userEvent.click(within(dialog).getByRole("button", { name: "Move Site A down" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove Site B" }));
    // Site B is back in the "add" list, and Site A is now the only one.
    expect(within(dialog).getByRole("button", { name: "Add Site B" })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Add Site B" }));

    await userEvent.clear(within(dialog).getByLabelText("Title"));
    await userEvent.type(within(dialog).getByLabelText("Title"), "New title");
    await userEvent.clear(within(dialog).getByLabelText("Description (optional)"));
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /Public/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const patch = calls.find((c) => c.key === "PATCH /api/v1/status-pages/p1");
    expect(patch?.body).toEqual({
      slug: "acme",
      title: "New title",
      description: null,
      is_public: false,
      monitors: [
        { monitor_id: "m1", display_name: "Web" },
        { monitor_id: "m2", display_name: null },
      ],
    });
    expect(screen.getByText("Status page saved.")).toBeInTheDocument();
  });

  it("warns when the address of an existing page is changed", async () => {
    setup([makePage()]);
    await renderRoute("/status-pages");
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText(/breaks links/)).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText("Address"), "-new");
    expect(within(dialog).getByText(/breaks links/)).toBeInTheDocument();
  });

  it("explains when there are no monitors to add yet", async () => {
    setup([], {}, []);
    await renderRoute("/status-pages");
    await screen.findByText("No status pages yet");
    await userEvent.click(screen.getByRole("button", { name: "New status page" }));
    expect(await screen.findByText(/You have no monitors yet/)).toBeInTheDocument();
  });

  it("deletes a page after confirmation", async () => {
    const { state, calls } = setup([makePage()], {
      "DELETE /api/v1/status-pages/p1": () => {
        state.pages = [];
        return noContent();
      },
    });
    await renderRoute("/status-pages");
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete status page?" });
    expect(within(dialog).getByText(/Acme status/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("No status pages yet")).toBeInTheDocument();
    expect(calls.some((c) => c.key === "DELETE /api/v1/status-pages/p1")).toBe(true);
    expect(screen.getByText("Status page deleted.")).toBeInTheDocument();
  });

  it("can be cancelled without deleting", async () => {
    const { calls } = setup([makePage()]);
    await renderRoute("/status-pages");
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calls.some((c) => c.key.startsWith("DELETE"))).toBe(false);
  });

  it("offers a retry when the list fails to load", async () => {
    let fail = true;
    setup([makePage()], {
      [LIST]: () =>
        fail
          ? apiError(500, "internal_error", "Something broke.")
          : json(200, pageList([makePage()])),
    });
    await renderRoute("/status-pages");
    expect(await screen.findByRole("alert")).toHaveTextContent("Something broke.");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Acme status")).toBeInTheDocument();
  });

  it("has a link in the sidebar", async () => {
    setup([]);
    await renderRoute("/status-pages");
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Status pages" })).toHaveAttribute(
      "href",
      "/status-pages",
    );
  });
});
