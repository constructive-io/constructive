export interface DataTokenExpiryPolicy {
  now(): number;
  isExpired(expiresAt: number, now?: number): boolean;
}

export function createDataTokenExpiryPolicy({
  skewMs,
  now = () => Date.now(),
}: {
  skewMs: number;
  now?: () => number;
}): DataTokenExpiryPolicy {
  return {
    now,
    isExpired: (expiresAt, at = now()) => !(expiresAt > at + skewMs),
  };
}
