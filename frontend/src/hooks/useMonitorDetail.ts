import { useQuery } from "@tanstack/react-query";

import { ApiError } from "../api/client";
import {
  getMonitor,
  getSummary,
  getTimeseries,
  listChecks,
  listMonitorIncidents,
} from "../api/monitorDetail";
import type { Bucket, TimeWindow } from "../api/monitorDetail";

// Phase 8 replaces polling with live WebSocket events.
const POLL_MS = 15_000;

export function useMonitor(id: string) {
  return useQuery({
    queryKey: ["monitor", id],
    queryFn: () => getMonitor(id),
    refetchInterval: POLL_MS,
    // A missing monitor will not appear by asking again.
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 1,
  });
}

export function useSummary(id: string, window: TimeWindow) {
  return useQuery({
    queryKey: ["monitor", id, "summary", window],
    queryFn: () => getSummary(id, window),
    refetchInterval: POLL_MS,
  });
}

export function useTimeseries(id: string, window: TimeWindow, bucket: Bucket) {
  return useQuery({
    queryKey: ["monitor", id, "timeseries", window, bucket],
    queryFn: () => getTimeseries(id, window, bucket),
    refetchInterval: POLL_MS,
  });
}

export function useChecks(id: string) {
  return useQuery({
    queryKey: ["monitor", id, "checks"],
    queryFn: () => listChecks(id),
    refetchInterval: POLL_MS,
  });
}

export function useMonitorIncidents(id: string) {
  return useQuery({
    queryKey: ["monitor", id, "incidents"],
    queryFn: () => listMonitorIncidents(id),
    refetchInterval: POLL_MS,
  });
}
