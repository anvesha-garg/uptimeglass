import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseServerMessage } from "../realtime/events";
import { createInvalidator, keysForEvent } from "../realtime/invalidation";

describe("parseServerMessage", () => {
  it("reads ready and ping", () => {
    expect(parseServerMessage('{"type":"ready"}')).toEqual({ kind: "ready" });
    expect(parseServerMessage('{"type":"ping"}')).toEqual({ kind: "ping" });
  });

  it("reads each known event", () => {
    const check = parseServerMessage(
      JSON.stringify({ type: "check.recorded", data: { monitor_id: "m1" }, at: "x" }),
    );
    expect(check).toEqual({
      kind: "event",
      event: { type: "check.recorded", data: { monitor_id: "m1" } },
    });
    const opened = parseServerMessage(
      JSON.stringify({ type: "incident.opened", data: { monitor_id: "m1", incident_id: "i1" } }),
    );
    expect(opened).toMatchObject({ kind: "event", event: { type: "incident.opened" } });
    const channel = parseServerMessage(
      JSON.stringify({ type: "channel.updated", data: { channel_id: "c1" } }),
    );
    expect(channel).toMatchObject({ kind: "event", event: { type: "channel.updated" } });
  });

  it("ignores junk, unknown types and missing fields", () => {
    expect(parseServerMessage("not json")).toBeNull();
    expect(parseServerMessage("[]")).toBeNull();
    expect(parseServerMessage(42)).toBeNull();
    expect(parseServerMessage('{"type":"something.new","data":{}}')).toBeNull();
    expect(parseServerMessage('{"type":"check.recorded","data":{}}')).toBeNull();
    expect(parseServerMessage('{"type":"check.recorded"}')).toBeNull();
  });
});

describe("keysForEvent", () => {
  it("maps events to the queries they make stale", () => {
    expect(keysForEvent({ type: "check.recorded", data: { monitor_id: "m1" } })).toEqual([
      ["monitors"],
      ["monitor", "m1"],
    ]);
    expect(
      keysForEvent({ type: "incident.resolved", data: { monitor_id: "m1", incident_id: "i" } }),
    ).toEqual([["incidents"], ["monitors"], ["monitor", "m1"]]);
    expect(keysForEvent({ type: "channel.updated", data: { channel_id: "c" } })).toEqual([
      ["alert-channels"],
      ["monitor"],
    ]);
  });
});

describe("createInvalidator", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("merges a burst of events into one refresh per key", () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries").mockResolvedValue();
    const invalidator = createInvalidator(client, 250);

    invalidator.handle({ type: "check.recorded", data: { monitor_id: "m1" } });
    invalidator.handle({ type: "check.recorded", data: { monitor_id: "m1" } });
    invalidator.handle({ type: "check.recorded", data: { monitor_id: "m2" } });
    expect(spy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(250);
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toEqual([["monitors"], ["monitor", "m1"], ["monitor", "m2"]]);
  });

  it("refreshes everything after a reconnect", () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries").mockResolvedValue();
    const invalidator = createInvalidator(client, 250);
    invalidator.handle({ type: "check.recorded", data: { monitor_id: "m1" } });
    invalidator.all();
    vi.advanceTimersByTime(250);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith();
  });

  it("does nothing after cancel", () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries").mockResolvedValue();
    const invalidator = createInvalidator(client, 250);
    invalidator.handle({ type: "check.recorded", data: { monitor_id: "m1" } });
    invalidator.cancel();
    vi.advanceTimersByTime(1000);
    expect(spy).not.toHaveBeenCalled();
  });
});
