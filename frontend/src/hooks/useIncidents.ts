import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { listIncidents } from "../api/incidents";
import type { IncidentFilters } from "../api/incidents";

// Phase 8 replaces polling with live WebSocket events.
const POLL_MS = 15_000;

export function useIncidents(filters: IncidentFilters) {
  return useQuery({
    queryKey: [
      "incidents",
      "list",
      filters.status,
      filters.monitorId,
      filters.limit,
      filters.offset,
    ],
    queryFn: () => listIncidents(filters),
    refetchInterval: POLL_MS,
    // While the next page or filter loads, keep showing the old rows instead of a flash.
    placeholderData: keepPreviousData,
  });
}
