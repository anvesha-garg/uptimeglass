import { useMutation, useQuery } from "@tanstack/react-query";

import { askMonitor, createDigest, explainAnomaly, getAiStatus } from "../api/ai";
import type { ExplainWindow } from "../api/ai";

/**
 * true only when the server says AI is configured. While loading, or if the check fails,
 * it is false, so the AI parts of a page never flash or show a broken button.
 */
export function useAiEnabled(): boolean {
  const status = useQuery({
    queryKey: ["ai", "status"],
    queryFn: getAiStatus,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return status.data?.enabled === true;
}

// These are mutations, not queries: each click is a deliberate (and rate-limited) request,
// so nothing is fetched in the background, on focus, or on a timer.
export function useExplainAnomaly(monitorId: string) {
  return useMutation({
    mutationFn: (window: ExplainWindow) => explainAnomaly(monitorId, window),
  });
}

export function useAskMonitor(monitorId: string) {
  return useMutation({ mutationFn: (question: string) => askMonitor(monitorId, question) });
}

export function useDigest() {
  return useMutation({ mutationFn: createDigest });
}
