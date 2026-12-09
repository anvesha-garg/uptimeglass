const DAY_MS = 86_400_000;

/** "99.5%", or an en dash when there is no data. */
export function formatPercent(value: number | null): string {
  return value === null ? "–" : `${value}%`;
}

export function formatMs(value: number | null): string {
  return value === null ? "–" : `${Math.round(value)} ms`;
}

/** Whole days from now until a date. Negative when the date has passed. */
export function daysUntil(iso: string, now: number = Date.now()): number {
  return Math.floor((new Date(iso).getTime() - now) / DAY_MS);
}

export function sslLabel(iso: string | null, now: number = Date.now()): string {
  if (!iso) return "No certificate info";
  const days = daysUntil(iso, now);
  if (days < 0) return `Certificate expired ${-days} d ago`;
  if (days === 0) return "Certificate expires today";
  return `Certificate expires in ${days} d`;
}

/** How long something lasted. An open incident (no end) is measured up to `now`. */
export function formatDuration(
  start: string,
  end: string | null,
  now: number = Date.now(),
): string {
  const endMs = end ? new Date(end).getTime() : now;
  const seconds = Math.max(0, Math.round((endMs - new Date(start).getTime()) / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours ? `${days} d ${restHours} h` : `${days} d`;
}
