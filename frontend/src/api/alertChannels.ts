import { apiFetch } from "./client";

export type ChannelType = "email" | "webhook" | "telegram";

/** Matches ChannelOut in the backend. The stored config (and any secret) is never included. */
export interface AlertChannel {
  id: string;
  type: ChannelType;
  /** The email address, the webhook URL, or a sentence about the Telegram link. */
  target: string;
  is_verified: boolean;
  /** Telegram only, and only until the chat is linked. */
  link_code: string | null;
  created_at: string;
}

export interface ChannelList {
  items: AlertChannel[];
  total: number;
}

/** The create response. The webhook secret is in this response only, never again. */
export interface ChannelCreated extends AlertChannel {
  secret: string | null;
}

export interface ChannelInput {
  type: ChannelType;
  address?: string; // email
  url?: string; // webhook
}

export function listChannels(): Promise<ChannelList> {
  return apiFetch<ChannelList>("/api/v1/alert-channels");
}

export function createChannel(input: ChannelInput): Promise<ChannelCreated> {
  return apiFetch<ChannelCreated>("/api/v1/alert-channels", { method: "POST", body: input });
}

export function deleteChannel(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/alert-channels/${id}`, { method: "DELETE" });
}

export function sendCode(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/alert-channels/${id}/send-code`, { method: "POST" });
}

export function verifyChannel(id: string, code: string): Promise<AlertChannel> {
  return apiFetch<AlertChannel>(`/api/v1/alert-channels/${id}/verify`, {
    method: "POST",
    body: { code },
  });
}

export function testChannel(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/alert-channels/${id}/test`, { method: "POST" });
}

export function getMonitorChannels(monitorId: string): Promise<ChannelList> {
  return apiFetch<ChannelList>(`/api/v1/monitors/${monitorId}/alert-channels`);
}

/** Replaces the monitor's channels with exactly these ones. */
export function setMonitorChannels(monitorId: string, channelIds: string[]): Promise<ChannelList> {
  return apiFetch<ChannelList>(`/api/v1/monitors/${monitorId}/alert-channels`, {
    method: "PUT",
    body: { channel_ids: channelIds },
  });
}
