import { createContext, useContext } from "react";

import type { LiveStatus } from "./LiveSocket";

/** "offline" is the default, so anything rendered without the provider keeps polling. */
export const LiveStatusContext = createContext<LiveStatus>("offline");

export function useLiveStatus(): LiveStatus {
  return useContext(LiveStatusContext);
}

export const FALLBACK_POLL_MS = 15_000;

/**
 * The `refetchInterval` for a query: off while the live connection works (events do
 * the refreshing), and a slow poll otherwise so the page never goes stale.
 */
export function usePollInterval(ms: number = FALLBACK_POLL_MS): number | false {
  return useLiveStatus() === "live" ? false : ms;
}
