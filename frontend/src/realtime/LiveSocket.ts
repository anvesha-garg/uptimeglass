import { backoffDelay } from "../lib/backoff";
import { parseServerMessage } from "./events";
import type { LiveEvent } from "./events";

export type LiveStatus = "connecting" | "live" | "offline";

/** The slice of the browser WebSocket we use, so tests can pass a fake. */
export interface SocketLike {
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

export interface LiveSocketOptions {
  url: string;
  /**
   * Gives the access token to use. `rejected` is the token the server just refused
   * (or null). If our in-memory token is a different one, use it; otherwise refresh.
   * Resolves to null when no token can be had.
   */
  getToken: (rejected: string | null) => Promise<string | null>;
  onStatus: (status: LiveStatus) => void;
  onEvent: (event: LiveEvent) => void;
  /** Called on every "ready". `reconnected` is false only for the very first one. */
  onReady: (reconnected: boolean) => void;
  createSocket?: (url: string) => SocketLike;
  random?: () => number;
  /** Drop the connection if nothing (not even a ping) arrives for this long. */
  watchdogMs?: number;
}

const CLOSE_BAD_TOKEN = 4401;
const DEFAULT_WATCHDOG_MS = 60_000; // the server pings every 25 s

/**
 * One live connection to the backend that heals itself.
 *
 * - Sends the access token as the first message (never in the URL, so it stays out of logs).
 * - Reconnects with exponential backoff and jitter.
 * - A 4401 close means "token expired": get a token and reconnect at once.
 * - A watchdog drops half-open connections that stopped delivering pings.
 * - Every callback from an old socket is ignored (a "generation" counter).
 */
export class LiveSocket {
  private readonly opts: LiveSocketOptions;
  private generation = 0;
  private socket: SocketLike | null = null;
  private status: LiveStatus | null = null;
  private attempts = 0; // failed tries in a row, drives the backoff
  private authFailures = 0; // 4401 closes in a row
  private rejectedToken: string | null = null;
  private readyCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(options: LiveSocketOptions) {
    this.opts = options;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.setStatus("connecting");
    window.addEventListener("online", this.onOnline);
    void this.connect();
  }

  stop(): void {
    this.running = false;
    this.generation += 1; // every pending callback is now stale
    window.removeEventListener("online", this.onOnline);
    this.clearTimers();
    this.detachSocket();
  }

  /** Try again now instead of waiting (used when the browser comes back online). */
  reconnectNow(): void {
    if (!this.running || this.status === "live") return;
    this.clearTimers();
    this.attempts = 0;
    this.generation += 1;
    this.detachSocket();
    void this.connect();
  }

  private onOnline = () => this.reconnectNow();

  private setStatus(status: LiveStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.opts.onStatus(status);
  }

  private async connect(): Promise<void> {
    const generation = ++this.generation;
    let token: string | null = null;
    try {
      token = await this.opts.getToken(this.rejectedToken);
    } catch {
      token = null;
    }
    if (generation !== this.generation) return;
    if (!token) {
      this.failAndRetry();
      return;
    }

    const create =
      this.opts.createSocket ??
      ((url: string) => new WebSocket(url) as unknown as SocketLike);
    let socket: SocketLike;
    try {
      socket = create(this.opts.url);
    } catch {
      this.failAndRetry();
      return;
    }
    this.socket = socket;
    this.armWatchdog(generation);

    socket.onopen = () => {
      if (generation !== this.generation) return;
      socket.send(JSON.stringify({ type: "auth", token }));
    };
    socket.onmessage = (event) => {
      if (generation !== this.generation) return;
      this.armWatchdog(generation);
      const message = parseServerMessage(event.data);
      if (!message || message.kind === "ping") return;
      if (message.kind === "ready") {
        this.attempts = 0;
        this.authFailures = 0;
        this.rejectedToken = null;
        const reconnected = this.readyCount > 0;
        this.readyCount += 1;
        this.setStatus("live");
        this.opts.onReady(reconnected);
        return;
      }
      this.opts.onEvent(message.event);
    };
    socket.onerror = () => {
      // A close event always follows an error, and it does the real work.
    };
    socket.onclose = (event) => {
      if (generation !== this.generation) return;
      this.clearTimers();
      this.socket = null;
      if (event.code === CLOSE_BAD_TOKEN) {
        this.authFailures += 1;
        this.rejectedToken = token;
        if (this.authFailures < 2) {
          void this.connect(); // expired token: swap it and go again, no visible blip
          return;
        }
      }
      this.failAndRetry();
    };
  }

  private failAndRetry(): void {
    if (!this.running) return;
    this.setStatus("offline");
    const delay = backoffDelay(this.attempts, this.opts.random);
    this.attempts += 1;
    const generation = this.generation;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (generation !== this.generation) return;
      void this.connect();
    }, delay);
  }

  private armWatchdog(generation: number): void {
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
    this.watchdogTimer = setTimeout(() => {
      if (generation !== this.generation) return;
      this.generation += 1;
      this.detachSocket();
      this.failAndRetry();
    }, this.opts.watchdogMs ?? DEFAULT_WATCHDOG_MS);
  }

  private clearTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
    this.retryTimer = null;
    this.watchdogTimer = null;
  }

  private detachSocket(): void {
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close();
    } catch {
      // already closed
    }
  }
}
