// Google Maps on the server (25 November 2026): the driving time between two pins with today's traffic, from Google's
// Routes API (computeRoutes, DRIVE, TRAFFIC_AWARE), for the arrival times customers are given. GOOGLE_MAPS_API_KEY in the
// API's settings; without it, or when Google doesn't answer in time, the callers keep their own estimate (null here).
// Answers are kept a few minutes for the same trip (the pins to about 100 m), so a list or a driver's position every 10
// seconds doesn't ask Google each time.

import { setDefaultResultOrder } from "node:dns";

// The key is locked to the server's IP addresses in Google Cloud. The server has an IPv4 and an IPv6 address and Node
// tries IPv6 first, so Google saw whichever it used (28 November 2026: the IPv6 one was refused). IPv4 first keeps it
// on the one address Google is sure to know.
setDefaultResultOrder("ipv4first");

type Pin = { lat: number; lng: number };

const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
/** How long an answer is kept for the same trip */
const KEEP_MS = 5 * 60_000;
/** How long to wait for Google before using the estimate */
const WAIT_MS = 2_500;

const kept = new Map<string, { at: number; value: Promise<number | null> }>();

const key = () => process.env.GOOGLE_MAPS_API_KEY?.trim() || null;

/** Google Maps is set up for this API */
export const mapsOn = () => Boolean(key());

const round = (n: number) => n.toFixed(3);
const tripKey = (from: Pin, to: Pin) => `${round(from.lat)},${round(from.lng)}>${round(to.lat)},${round(to.lng)}`;

async function ask(from: Pin, to: Pin, apiKey: string): Promise<number | null> {
  try {
    const res = await fetch(ROUTES_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "routes.duration" },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
        destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_AWARE",
      }),
      signal: AbortSignal.timeout(WAIT_MS),
    });
    if (!res.ok) {
      console.error(`[maps] Routes API answered ${res.status}`);
      return null;
    }
    const json = (await res.json()) as { routes?: Array<{ duration?: string }> };
    const seconds = Number(String(json.routes?.[0]?.duration ?? "").replace(/s$/, ""));
    return Number.isFinite(seconds) && seconds >= 0 ? Math.max(1, Math.ceil(seconds / 60)) : null;
  } catch (error) {
    console.error("[maps] Routes API:", (error as Error).message);
    return null;
  }
}

/**
 * The minutes to drive from one pin to another now, with traffic (Google); null: maps not set up, or no answer in time
 * (the caller keeps its estimate). The same trip within a few minutes answers from what was kept.
 */
export function driveMinutes(from: Pin, to: Pin): Promise<number | null> {
  const apiKey = key();
  if (!apiKey) return Promise.resolve(null);
  const k = tripKey(from, to);
  const now = Date.now();
  const hit = kept.get(k);
  if (hit && now - hit.at < KEEP_MS) return hit.value;
  const value = ask(from, to, apiKey);
  kept.set(k, { at: now, value });
  // A failed answer isn't kept: the next one asks again
  value.then((v) => {
    if (v === null && kept.get(k)?.value === value) kept.delete(k);
  });
  if (kept.size > 5_000) for (const [x, e] of kept) if (now - e.at >= KEEP_MS) kept.delete(x);
  return value;
}

/**
 * A moving driver's minutes to the address: Google at most every 2 minutes per order; in between, Google's last answer
 * scaled by how much closer the driver is now (null: no answer from Google yet, the caller estimates)
 */
const lastByOrder = new Map<string, { at: number; km: number; minutes: number }>();
export async function driverMinutes(orderId: string, from: Pin, to: Pin, km: number): Promise<number | null> {
  if (!mapsOn()) return null;
  const now = Date.now();
  const last = lastByOrder.get(orderId);
  if (last && now - last.at < 2 * 60_000) {
    if (last.km <= 0) return last.minutes;
    return Math.max(1, Math.round(last.minutes * Math.min(1.5, km / last.km)));
  }
  const minutes = await ask(from, to, key()!);
  if (minutes === null) return null;
  lastByOrder.set(orderId, { at: now, km, minutes });
  if (lastByOrder.size > 2_000) for (const [x, e] of lastByOrder) if (now - e.at > 30 * 60_000) lastByOrder.delete(x);
  return minutes;
}
