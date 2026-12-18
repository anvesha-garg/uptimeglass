import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiError } from "../api/client";
import {
  createStatusPage,
  deleteStatusPage,
  getPublicStatus,
  listStatusPages,
  updateStatusPage,
} from "../api/statusPages";
import type { StatusPageInput } from "../api/statusPages";

export const STATUS_PAGES_KEY = ["status-pages"] as const;

/** Visitors do not get live events (no login), so the public page refreshes by polling. */
export const PUBLIC_POLL_MS = 30_000;

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export function useStatusPages() {
  return useQuery({ queryKey: STATUS_PAGES_KEY, queryFn: listStatusPages });
}

/** Creates a page, or updates one when `editingId` is set. */
export function useSaveStatusPage(editingId: string | null) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: StatusPageInput) =>
      editingId ? updateStatusPage(editingId, input) : createStatusPage(input),
    onSuccess: () => client.invalidateQueries({ queryKey: STATUS_PAGES_KEY }),
  });
}

export function useDeleteStatusPage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteStatusPage(id),
    onSuccess: () => client.invalidateQueries({ queryKey: STATUS_PAGES_KEY }),
  });
}

export function usePublicStatus(slug: string) {
  return useQuery({
    queryKey: ["public-status", slug],
    queryFn: () => getPublicStatus(slug),
    // A missing page will not appear by asking again. Other errors keep polling, so the
    // page recovers by itself when the server comes back.
    refetchInterval: (query) =>
      isNotFound(query.state.error) ? false : PUBLIC_POLL_MS,
    retry: (count, error) => !isNotFound(error) && count < 1,
  });
}
