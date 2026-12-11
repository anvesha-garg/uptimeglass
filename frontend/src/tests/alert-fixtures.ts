import type { AlertChannel, ChannelList } from "../api/alertChannels";

export function makeChannel(overrides: Partial<AlertChannel> = {}): AlertChannel {
  return {
    id: "c1",
    type: "email",
    target: "person@example.com",
    is_verified: true,
    link_code: null,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

export function channelList(items: AlertChannel[]): ChannelList {
  return { items, total: items.length };
}
