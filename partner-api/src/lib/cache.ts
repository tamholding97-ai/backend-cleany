import { env } from "@/config/env";

// A short-lived cache in this process's memory for answers that are the same for every member (lists
// that rarely change: help articles, app versions, a project's catalog…). With several instances each
// keeps its own copy. A change made in the dashboard shows in the app within the cache time
// (CACHE_SECONDS; 0 turns it off, e.g. for the end-to-end tests). The pending answer is kept, so
// requests arriving while it loads share one query. Usage: cached("help:en", ttl(), () => load()).

const entries = new Map<string, { value: Promise<unknown>; expiresAt: number }>();

/** The cache time in ms (CACHE_SECONDS) */
export const ttl = () => env().CACHE_SECONDS * 1000;

export function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  if (ttlMs <= 0) return load();
  const now = Date.now();
  const hit = entries.get(key);
  if (hit && hit.expiresAt > now) return hit.value as Promise<T>;
  const value = load();
  entries.set(key, { value, expiresAt: now + ttlMs });
  // A failed load isn't kept: the next request tries again
  value.catch(() => {
    if (entries.get(key)?.value === value) entries.delete(key);
  });
  return value;
}
