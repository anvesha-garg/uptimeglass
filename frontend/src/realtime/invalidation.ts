import type { QueryClient, QueryKey } from "@tanstack/react-query";

import type { LiveEvent } from "./events";

export const DEBOUNCE_MS = 250;

/** Which cached queries an event makes stale. Prefix matching covers the sub-queries. */
export function keysForEvent(event: LiveEvent): QueryKey[] {
  switch (event.type) {
    case "check.recorded":
      return [["monitors"], ["monitor", event.data.monitor_id]];
    case "incident.opened":
    case "incident.resolved":
      return [["incidents"], ["monitors"], ["monitor", event.data.monitor_id]];
    case "channel.updated":
      return [["alert-channels"], ["monitor"]];
  }
}

/**
 * Collects the stale keys and refreshes them once after a short pause, so a burst of
 * events (many monitors checked in the same second) causes one refetch, not dozens.
 */
export function createInvalidator(client: QueryClient, delayMs: number = DEBOUNCE_MS) {
  const pending = new Map<string, QueryKey>();
  let everything = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function flush() {
    timer = null;
    if (everything) {
      everything = false;
      pending.clear();
      void client.invalidateQueries();
      return;
    }
    const keys = [...pending.values()];
    pending.clear();
    for (const queryKey of keys) void client.invalidateQueries({ queryKey });
  }

  function schedule() {
    if (timer === null) timer = setTimeout(flush, delayMs);
  }

  return {
    handle(event: LiveEvent) {
      for (const key of keysForEvent(event)) pending.set(JSON.stringify(key), key);
      schedule();
    },
    /** Used after a reconnect: events may have been missed, so refresh everything. */
    all() {
      everything = true;
      schedule();
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending.clear();
      everything = false;
    },
  };
}
