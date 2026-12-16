import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { getAccessToken, refreshAccessToken } from "../api/client";
import { createInvalidator } from "./invalidation";
import { LiveStatusContext } from "./live-context";
import { LiveSocket } from "./LiveSocket";
import type { LiveStatus } from "./LiveSocket";

function liveUrl(): string {
  const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${window.location.host}/api/v1/ws`;
}

/**
 * Use the token we already hold. Only refresh when the server rejected it, because
 * every refresh rotates the cookie, and refreshing on every reconnect (or from several
 * tabs at once) could trip the reuse detection and log the user out.
 */
async function getToken(rejected: string | null): Promise<string | null> {
  const current = getAccessToken();
  if (current && current !== rejected) return current;
  try {
    return await refreshAccessToken();
  } catch {
    return null;
  }
}

/** Keeps one live connection open while signed in, and turns events into refetches. */
export function LiveUpdatesProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [status, setStatus] = useState<LiveStatus>("connecting");

  useEffect(() => {
    const invalidator = createInvalidator(client);
    const socket = new LiveSocket({
      url: liveUrl(),
      getToken,
      onStatus: setStatus,
      onEvent: invalidator.handle,
      // Delivery is at-most-once: after a reconnect we may have missed things.
      onReady: (reconnected) => {
        if (reconnected) invalidator.all();
      },
    });
    socket.start();
    return () => {
      socket.stop();
      invalidator.cancel();
    };
  }, [client]);

  return (
    <LiveStatusContext.Provider value={status}>
      {children}
    </LiveStatusContext.Provider>
  );
}
