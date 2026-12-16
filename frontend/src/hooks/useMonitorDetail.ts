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
import { usePollInterval } from "../realtime/live-context";

export function useMonitor(id: string) {
  const refetchInterval = usePollInterval();
  return useQuery({
    queryKey: ["monitor", id],
    queryFn: () => getMonitor(id),
    refetchInterval,
    // A missing monitor will not appear by asking again.
    retry: (count, error) =>
      !(error instanceof ApiError && error.status === 404) && count < 1,
  });
}

export function useSummary(id: string, window: TimeWindow) {
  const refetchInterval = usePollInterval();
  return useQuery({
    queryKey: ["monitor", id, "summary", window],
    queryFn: () => getSummary(id, window),
    refetchInterval,
  });
}

export function useTimeseries(id: string, window: TimeWindow, bucket: Bucket) {
  const refetchInterval = usePollInterval();
  return useQuery({
    queryKey: ["monitor", id, "timeseries", window, bucket],
    queryFn: () => getTimeseries(id, window, bucket),
    refetchInterval,
  });
}

export function useChecks(id: string) {
  const refetchInterval = usePollInterval();
  return useQuery({
    queryKey: ["monitor", id, "checks"],
    queryFn: () => listChecks(id),
    refetchInterval,
  });
}

export function useMonitorIncidents(id: string) {
  const refetchInterval = usePollInterval();
  return useQuery({
    queryKey: ["monitor", id, "incidents"],
    queryFn: () => listMonitorIncidents(id),
    refetchInterval,
  });
}
