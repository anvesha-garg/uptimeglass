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
import { FALLBACK_POLL_MS, useLiveStatus } from "../realtime/live-context";

export const CHANNELS_KEY = ["alert-channels"] as const;

// While a Telegram channel waits for the bot to link it, and the live connection is
// down, look more often. (When live, the "channel.updated" event does this for us.)
const LINK_POLL_MS = 5_000;

export function useChannels() {
  const live = useLiveStatus() === "live";
  return useQuery({
    queryKey: CHANNELS_KEY,
    queryFn: listChannels,
    refetchInterval: (query) => {
      if (live) return false;
      const linking = query.state.data?.items.some(
        (c) => c.type === "telegram" && !c.is_verified,
      );
      return linking ? LINK_POLL_MS : FALLBACK_POLL_MS;
    },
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
    mutationFn: ({ id, code }: { id: string; code: string }) =>
      verifyChannel(id, code),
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
    mutationFn: (channelIds: string[]) =>
      setMonitorChannels(monitorId, channelIds),
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: ["monitor", monitorId, "alert-channels"],
      }),
  });
}
