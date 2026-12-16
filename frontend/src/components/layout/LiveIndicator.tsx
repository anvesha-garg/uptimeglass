import { useLiveStatus } from "../../realtime/live-context";

const LABEL = {
  live: "Live",
  connecting: "Connecting…",
  offline: "Offline – retrying",
} as const;

/** A dot plus words (never colour alone) showing whether live updates are flowing. */
export function LiveIndicator() {
  const status = useLiveStatus();
  return (
    <span className={`live-indicator live-indicator--${status}`} role="status">
      <span className="live-indicator__dot" aria-hidden="true" />
      {LABEL[status]}
    </span>
  );
}
