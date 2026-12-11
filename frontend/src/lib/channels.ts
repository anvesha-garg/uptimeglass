import type { AlertChannel, ChannelType } from "../api/alertChannels";

export const TYPE_LABEL: Record<ChannelType, string> = {
  email: "Email",
  webhook: "Webhook",
  telegram: "Telegram",
};

/** One line that tells channels apart, for lists and checkboxes. */
export function channelSummary(channel: AlertChannel): string {
  if (channel.type === "telegram") return "Telegram";
  return `${TYPE_LABEL[channel.type]} · ${channel.target}`;
}
