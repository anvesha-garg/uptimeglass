import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetApiClientState } from "../api/client";
import { channelList, makeChannel } from "./alert-fixtures";
import { detailRoutes, KEYS } from "./detail-fixtures";
import { json, mockFetch } from "./mock-fetch";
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

const PUT = "PUT /api/v1/monitors/m1/alert-channels";

const EMAIL = makeChannel({ id: "e1", type: "email", target: "person@example.com" });
const HOOK = makeChannel({ id: "w1", type: "webhook", target: "https://example.com/hook" });
const PENDING = makeChannel({
  id: "e2",
  type: "email",
  target: "later@example.com",
  is_verified: false,
});

describe("Alert channels on the monitor page", () => {
  it("points to the channels page when there are none", async () => {
    mockFetch(detailRoutes());
    await renderRoute("/monitors/m1");

    expect(await screen.findByText(/No alert channels yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a channel" })).toHaveAttribute("href", "/alerts");
  });

  it("shows which channels are chosen and blocks unverified ones", async () => {
    mockFetch(
      detailRoutes({
        [KEYS.channels]: () => json(200, channelList([EMAIL, HOOK, PENDING])),
        [KEYS.monitorChannels]: () => json(200, channelList([EMAIL])),
      }),
    );
    await renderRoute("/monitors/m1");

    expect(await screen.findByRole("checkbox", { name: /person@example\.com/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /example\.com\/hook/ })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /later@example\.com/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save alerts" })).toBeDisabled();
  });

  it("saves the new choice", async () => {
    const { calls } = mockFetch(
      detailRoutes({
        [KEYS.channels]: () => json(200, channelList([EMAIL, HOOK])),
        [KEYS.monitorChannels]: () => json(200, channelList([EMAIL])),
        [PUT]: () => json(200, channelList([EMAIL, HOOK])),
      }),
    );
    const user = userEvent.setup();
    await renderRoute("/monitors/m1");

    await user.click(await screen.findByRole("checkbox", { name: /example\.com\/hook/ }));
    await user.click(screen.getByRole("button", { name: "Save alerts" }));

    expect(await screen.findByText("Alerts updated.")).toBeInTheDocument();
    const put = calls.find((call) => call.key === PUT);
    expect(put?.body).toEqual({ channel_ids: ["e1", "w1"] });
  });
});
