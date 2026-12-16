export const BACKOFF_BASE_MS = 1_000;
export const BACKOFF_CAP_MS = 30_000;

/**
 * How long to wait before reconnect attempt number `attempt` (0 for the first retry).
 *
 * The wait doubles each time (1 s, 2 s, 4 s ... up to 30 s). "Equal jitter" then keeps
 * half of it and randomizes the other half, so many browsers that lost the server at
 * the same moment do not all come back at the same moment.
 */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const safe = Math.max(0, Math.floor(attempt));
  const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.min(safe, 30));
  return Math.round(ceiling / 2 + (ceiling / 2) * random());
}
