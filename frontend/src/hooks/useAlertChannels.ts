import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createChannel,
  deleteChannel,
  getMonitorChannels,
  listChannels,
  sendCode,
  setMonitorChannels,
  testChannel,
  verifyChannel,
} from "../api/alertChannels";
import type { ChannelInput } from "../api/alertChannels";

export const CHANNELS_KEY = ["alert-channels"] as const;

// Phase 8 replaces polling with live WebSocket events.
const POLL_MS = 15_000;
// While a Telegram channel waits for the bot to link it, look more often.
const LINK_POLL_MS = 5_000;

export function useChannels() {
  return useQuery({
    queryKey: CHANNELS_KEY,
    queryFn: listChannels,
    refetchInterval: (query) =>
      query.state.data?.items.some((c) => c.type === "telegram" && !c.is_verified)
        ? LINK_POLL_MS
        : POLL_MS,
  });
}

export function useCreateChannel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ChannelInput) => createChannel(input),
    onSuccess: () => client.invalidateQueries({ queryKey: CHANNELS_KEY }),
  });
}

export function useDeleteChannel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteChannel(id),
    onSuccess: async () => {
      // Deleting a channel also removes it from every monitor that used it.
      await client.invalidateQueries({ queryKey: ["monitor"] });
      await client.invalidateQueries({ queryKey: CHANNELS_KEY });
    },
  });
}

export function useSendCode() {
  return useMutation({ mutationFn: (id: string) => sendCode(id) });
}

export function useVerifyChannel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, code }: { id: string; code: string }) => verifyChannel(id, code),
    onSuccess: () => client.invalidateQueries({ queryKey: CHANNELS_KEY }),
  });
}

export function useTestChannel() {
  return useMutation({ mutationFn: (id: string) => testChannel(id) });
}

export function useMonitorChannels(monitorId: string) {
  return useQuery({
    queryKey: ["monitor", monitorId, "alert-channels"],
    queryFn: () => getMonitorChannels(monitorId),
  });
}

export function useSetMonitorChannels(monitorId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (channelIds: string[]) => setMonitorChannels(monitorId, channelIds),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["monitor", monitorId, "alert-channels"] }),
  });
}
