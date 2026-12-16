import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { listIncidents } from "../api/incidents";
import type { IncidentFilters } from "../api/incidents";
import { usePollInterval } from "../realtime/live-context";

export function useIncidents(filters: IncidentFilters) {
  const refetchInterval = usePollInterval();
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
    refetchInterval,
    // While the next page or filter loads, keep showing the old rows instead of a flash.
    placeholderData: keepPreviousData,
  });
}
