import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AlertChannel } from "../api/alertChannels";
import { resetApiClientState } from "../api/client";
import { channelList, makeChannel } from "./alert-fixtures";
import { AUTH_ROUTES } from "./fixtures";
import { apiError, json, mockFetch, noContent } from "./mock-fetch";
import type { Handler } from "./mock-fetch";
import { renderRoute } from "./render-app";

const LIST = "GET /api/v1/alert-channels";
const CREATE = "POST /api/v1/alert-channels";

afterEach(() => {
  vi.unstubAllGlobals();
  resetApiClientState();
});

/** A signed-in visitor whose channel list is whatever `state.channels` holds right now. */
function setup(initial: AlertChannel[], extra: Record<string, Handler> = {}) {
  const state = { channels: initial };
  const fetchMock = mockFetch({
    ...AUTH_ROUTES,
    [LIST]: () => json(200, channelList(state.channels)),
    ...extra,
  });
  return { state, ...fetchMock };
}

describe("Alert channels page", () => {
  it("lists channels with their status written out", async () => {
    setup([
      makeChannel({ id: "a", type: "email", target: "a@example.com", is_verified: false }),
      makeChannel({ id: "b", type: "webhook", target: "https://example.com/hook" }),
      makeChannel({
        id: "c",
        type: "telegram",
        target: "Waiting for you to link the Telegram bot",
        is_verified: false,
        link_code: "abc123",
      }),
    ]);
    await renderRoute("/alerts");

    const list = await screen.findByRole("list", { name: "Alert channels" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText("Not verified")).toBeInTheDocument();
    expect(within(rows[0]).getByRole("button", { name: "Send code" })).toBeInTheDocument();
    expect(within(rows[1]).getByText("Verified")).toBeInTheDocument();
    expect(within(rows[1]).getByRole("button", { name: "Send test" })).toBeInTheDocument();
    expect(within(rows[2]).getByText("/start abc123")).toBeInTheDocument();
    expect(screen.getByText("3 of 10 channels")).toBeInTheDocument();
  });

  it("shows an empty state with a way to add the first channel", async () => {
    setup([]);
    await renderRoute("/alerts");

    expect(await screen.findByText("No alert channels yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add your first channel" })).toBeInTheDocument();
  });

  it("shows the server's message and a retry button when loading fails", async () => {
    let attempts = 0;
    mockFetch({
      ...AUTH_ROUTES,
      [LIST]: () => {
        attempts += 1;
        return attempts === 1
          ? apiError(500, "internal_error", "The channel list is unavailable.")
          : json(200, channelList([makeChannel({ target: "loaded@example.com" })]));
      },
    });
    const user = userEvent.setup();
    await renderRoute("/alerts");

    expect(await screen.findByRole("alert")).toHaveTextContent("The channel list is unavailable.");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("loaded@example.com")).toBeInTheDocument();
  });

  it("does not let you add an 11th channel", async () => {
    const ten = Array.from({ length: 10 }, (_, i) =>
      makeChannel({ id: `c${i}`, target: `p${i}@example.com` }),
    );
    setup(ten);
    await renderRoute("/alerts");

    await screen.findByText("10 of 10 channels");
    expect(screen.getByRole("button", { name: "Add channel" })).toBeDisabled();
  });

  it("creates a webhook and shows its secret once", async () => {
    const { state, calls } = setup([], {
      [CREATE]: () => {
        const created = makeChannel({
          id: "w1",
          type: "webhook",
          target: "https://example.com/hook",
        });
        state.channels = [created];
        return json(201, { ...created, secret: "the-one-time-secret" });
      },
    });
    const user = userEvent.setup();
    await renderRoute("/alerts");
    await screen.findByText("No alert channels yet");

    await user.click(screen.getByRole("button", { name: "Add channel" }));
    await user.selectOptions(screen.getByLabelText("Type"), "webhook");
    await user.type(screen.getByLabelText("Webhook URL"), "https://example.com/hook");
    await user.click(screen.getByRole("button", { name: "Create channel" }));

    expect(await screen.findByTestId("webhook-secret")).toHaveTextContent("the-one-time-secret");
    const post = calls.find((call) => call.key === CREATE);
    expect(post?.body).toEqual({ type: "webhook", url: "https://example.com/hook" });

    await user.click(screen.getByRole("button", { name: "I have saved it" }));
    expect(screen.queryByText("the-one-time-secret")).not.toBeInTheDocument();
    expect(await screen.findByText("Verified")).toBeInTheDocument();
  });

  it("checks the email address before sending anything", async () => {
    const { calls } = setup([]);
    const user = userEvent.setup();
    await renderRoute("/alerts");
    await screen.findByText("No alert channels yet");

    await user.click(screen.getByRole("button", { name: "Add channel" }));
    await user.type(screen.getByLabelText("Email address"), "not-an-email");
    await user.click(screen.getByRole("button", { name: "Create channel" }));

    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
    expect(calls.some((call) => call.key === CREATE)).toBe(false);
  });

  it("shows a refused webhook address next to the field", async () => {
    setup([], {
      [CREATE]: () => apiError(422, "invalid_url", "That address points to a private network."),
    });
    const user = userEvent.setup();
    await renderRoute("/alerts");
    await screen.findByText("No alert channels yet");

    await user.click(screen.getByRole("button", { name: "Add channel" }));
    await user.selectOptions(screen.getByLabelText("Type"), "webhook");
    await user.type(screen.getByLabelText("Webhook URL"), "http://127.0.0.1/hook");
    await user.click(screen.getByRole("button", { name: "Create channel" }));

    expect(await screen.findByText("That address points to a private network.")).toBeInTheDocument();
  });

  it("verifies an email with the code", async () => {
    const unverified = makeChannel({ id: "e1", is_verified: false });
    const { state, calls } = setup([unverified], {
      "POST /api/v1/alert-channels/e1/send-code": () => noContent(),
      "POST /api/v1/alert-channels/e1/verify": () => {
        state.channels = [{ ...unverified, is_verified: true }];
        return json(200, state.channels[0]);
      },
    });
    const user = userEvent.setup();
    await renderRoute("/alerts");

    await user.click(await screen.findByRole("button", { name: "Send code" }));
    const dialog = await screen.findByRole("dialog", { name: "Verify your email" });
    await user.type(within(dialog).getByLabelText("Verification code"), "123456");
    await user.click(within(dialog).getByRole("button", { name: "Verify" }));

    expect(await screen.findByText("Verified")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const verify = calls.find((call) => call.key.endsWith("/e1/verify"));
    expect(verify?.body).toEqual({ code: "123456" });
  });

  it("shows the server's message for a wrong code", async () => {
    setup([makeChannel({ id: "e1", is_verified: false })], {
      "POST /api/v1/alert-channels/e1/verify": () =>
        apiError(422, "invalid_code", "That code is not correct."),
    });
    const user = userEvent.setup();
    await renderRoute("/alerts");

    await user.click(await screen.findByRole("button", { name: "Enter code" }));
    const dialog = await screen.findByRole("dialog", { name: "Verify your email" });
    await user.type(within(dialog).getByLabelText("Verification code"), "000000");
    await user.click(within(dialog).getByRole("button", { name: "Verify" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("That code is not correct.");
  });

  it("sends a test message", async () => {
    const { calls } = setup([makeChannel({ id: "e1" })], {
      "POST /api/v1/alert-channels/e1/test": () => noContent(),
    });
    const user = userEvent.setup();
    await renderRoute("/alerts");

    await user.click(await screen.findByRole("button", { name: "Send test" }));

    expect(await screen.findByText("Test message sent.")).toBeInTheDocument();
    expect(calls.some((call) => call.key === "POST /api/v1/alert-channels/e1/test")).toBe(true);
  });

  it("deletes a channel after asking", async () => {
    const { state } = setup([makeChannel({ id: "e1" })], {
      "DELETE /api/v1/alert-channels/e1": () => {
        state.channels = [];
        return noContent();
      },
    });
    const user = userEvent.setup();
    await renderRoute("/alerts");

    await user.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete alert channel?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.getByText("No alert channels yet")).toBeInTheDocument());
  });

  it("is reachable from the sidebar", async () => {
    setup([]);
    const user = userEvent.setup();
    await renderRoute("/");

    const nav = await screen.findByRole("navigation", { name: "Main" });
    await user.click(within(nav).getByRole("link", { name: "Alerts" }));

    expect(await screen.findByRole("heading", { name: "Alert channels" })).toBeInTheDocument();
  });
});
