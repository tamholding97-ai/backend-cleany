// Fixed-window limiter kept in this process's memory.
// Fine for one instance; with several instances behind a load balancer move this to Redis (root README §14).
const windows = new Map<string, { count: number; resetAt: number }>();

export function hitRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = windows.get(key);
  if (!entry || entry.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    if (windows.size > 10_000) {
      for (const [k, v] of windows) if (v.resetAt <= now) windows.delete(k);
    }
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}

export function resetRateLimit(key: string) {
  windows.delete(key);
}
