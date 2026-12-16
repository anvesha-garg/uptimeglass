import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LiveSocket } from "../realtime/LiveSocket";
import type { LiveSocketOptions, LiveStatus, SocketLike } from "../realtime/LiveSocket";
import { FakeWebSocket } from "./fake-websocket";

const flush = () => vi.advanceTimersByTimeAsync(0);

function setup(overrides: Partial<LiveSocketOptions> = {}) {
  const statuses: LiveStatus[] = [];
  const events: unknown[] = [];
  const ready: boolean[] = [];
  const getToken = vi.fn(async (rejected: string | null) =>
    rejected ? "fresh" : ("tok" as string | null),
  );
  const socket = new LiveSocket({
    url: "ws://x/api/v1/ws",
    getToken,
    onStatus: (s) => statuses.push(s),
    onEvent: (e) => events.push(e),
    onReady: (r) => ready.push(r),
    createSocket: (url) => new FakeWebSocket(url) as unknown as SocketLike,
    random: () => 0, // backoff is exactly half the ceiling: 500, 1000, 2000 ...
    ...overrides,
  });
  return { socket, statuses, events, ready, getToken };
}

async function goLive() {
  await flush();
  FakeWebSocket.last.open();
  FakeWebSocket.last.receive({ type: "ready" });
}

describe("LiveSocket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.reset();
  });
  afterEach(() => vi.useRealTimers());

  it("sends the token as the first message, then goes live", async () => {
    const { socket, statuses, ready } = setup();
    socket.start();
    expect(statuses).toEqual(["connecting"]);
    await flush();
    const ws = FakeWebSocket.last;
    expect(ws.url).toBe("ws://x/api/v1/ws");
    ws.open();
    expect(JSON.parse(ws.sent[0] ?? "")).toEqual({ type: "auth", token: "tok" });
    ws.receive({ type: "ready" });
    expect(statuses).toEqual(["connecting", "live"]);
    expect(ready).toEqual([false]);
    socket.stop();
  });

  it("passes events on and ignores pings and junk", async () => {
    const { socket, events } = setup();
    socket.start();
    await goLive();
    FakeWebSocket.last.receive({ type: "ping" });
    FakeWebSocket.last.receive("garbage");
    FakeWebSocket.last.receive({ type: "check.recorded", data: { monitor_id: "m1" } });
    expect(events).toEqual([{ type: "check.recorded", data: { monitor_id: "m1" } }]);
    socket.stop();
  });

  it("reconnects with backoff after a drop and reports reconnected=true", async () => {
    const { socket, statuses, ready } = setup();
    socket.start();
    await goLive();
    FakeWebSocket.last.serverClose(1006);
    expect(statuses.at(-1)).toBe("offline");
    expect(FakeWebSocket.instances).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(499);
    expect(FakeWebSocket.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeWebSocket.instances).toHaveLength(2);

    FakeWebSocket.last.open();
    FakeWebSocket.last.receive({ type: "ready" });
    expect(statuses.at(-1)).toBe("live");
    expect(ready).toEqual([false, true]);
    socket.stop();
  });

  it("waits longer after each failed attempt, and resets after success", async () => {
    const { socket } = setup();
    socket.start();
    await flush();
    FakeWebSocket.last.serverClose(1006); // retry in 500
    await vi.advanceTimersByTimeAsync(500);
    FakeWebSocket.last.serverClose(1006); // retry in 1000
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeWebSocket.instances).toHaveLength(3);

    FakeWebSocket.last.open();
    FakeWebSocket.last.receive({ type: "ready" });
    FakeWebSocket.last.serverClose(1006); // back to 500
    await vi.advanceTimersByTimeAsync(500);
    expect(FakeWebSocket.instances).toHaveLength(4);
    socket.stop();
  });

  it("on 4401 asks for a new token and reconnects at once, without flicker", async () => {
    const { socket, statuses, getToken } = setup();
    socket.start();
    await goLive();
    FakeWebSocket.last.serverClose(4401);
    await flush();
    expect(getToken).toHaveBeenLastCalledWith("tok");
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(statuses).toEqual(["connecting", "live"]); // never went "offline"
    FakeWebSocket.last.open();
    expect(JSON.parse(FakeWebSocket.last.sent[0] ?? "")).toEqual({ type: "auth", token: "fresh" });
    socket.stop();
  });

  it("gives up fast reconnects if a fresh token is also rejected", async () => {
    const { socket, statuses } = setup();
    socket.start();
    await goLive();
    FakeWebSocket.last.serverClose(4401);
    await flush();
    FakeWebSocket.last.serverClose(4401);
    await flush();
    expect(statuses.at(-1)).toBe("offline");
    expect(FakeWebSocket.instances).toHaveLength(2); // waits for the backoff timer
    await vi.advanceTimersByTimeAsync(500);
    expect(FakeWebSocket.instances).toHaveLength(3);
    socket.stop();
  });

  it("goes offline and retries when no token can be had", async () => {
    const getToken = vi.fn().mockResolvedValueOnce(null).mockResolvedValue("tok");
    const { socket, statuses } = setup({ getToken });
    socket.start();
    await flush();
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(statuses.at(-1)).toBe("offline");
    await vi.advanceTimersByTimeAsync(500);
    expect(FakeWebSocket.instances).toHaveLength(1);
    socket.stop();
  });

  it("drops a silent connection after the watchdog time", async () => {
    const { socket, statuses } = setup({ watchdogMs: 60_000 });
    socket.start();
    await goLive();
    await vi.advanceTimersByTimeAsync(59_000);
    FakeWebSocket.last.receive({ type: "ping" }); // a ping resets the watchdog
    await vi.advanceTimersByTimeAsync(59_000);
    expect(statuses.at(-1)).toBe("live");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(statuses.at(-1)).toBe("offline");
    expect(FakeWebSocket.instances[0]?.closedByClient).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(FakeWebSocket.instances).toHaveLength(2);
    socket.stop();
  });

  it("reconnects at once when the browser comes back online", async () => {
    const { socket } = setup();
    socket.start();
    await goLive();
    FakeWebSocket.last.serverClose(1006);
    window.dispatchEvent(new Event("online"));
    await flush();
    expect(FakeWebSocket.instances).toHaveLength(2);
    socket.stop();
  });

  it("ignores everything after stop()", async () => {
    const { socket, statuses } = setup();
    socket.start();
    await goLive();
    const ws = FakeWebSocket.last;
    socket.stop();
    expect(ws.closedByClient).toBe(true);
    ws.serverClose(1006);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(statuses).toEqual(["connecting", "live"]);
  });
});
