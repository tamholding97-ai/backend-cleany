"use client";

import { APP_API_URL } from "@/lib/app-api";

// Where a visit came from, page views counted without cookies, and the TikTok Pixel (only after the visitor accepts
// cookies: see consent.js).
// - The campaign (?utm_source=…&utm_campaign=…) and the other site a visitor came from are kept for this visit only
//   (sessionStorage, gone when the tab closes), so a message or a profile download says which campaign brought it.
// - Each page view goes to the App API (POST /website/visits), which counts it without cookies or anything stored here.

const KEY = "cleany-visit";
const read = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
};

/** The visit's campaign and first referrer: noted from the first page with ?utm_… (or the first page at all) */
export function noteCampaign() {
  const qs = new URLSearchParams(location.search);
  const utm = { source: qs.get("utm_source") || "", medium: qs.get("utm_medium") || "", campaign: qs.get("utm_campaign") || "" };
  const saved = read();
  const fresh = utm.source || utm.campaign;
  if (saved && !fresh) return saved;
  const visit = { utm: fresh ? utm : (saved?.utm ?? utm), referrer: saved?.referrer ?? (document.referrer || ""), landing: saved?.landing ?? location.pathname };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(visit));
  } catch {}
  return visit;
}

/** What a lead form sends about where the visitor came from */
export function leadSource() {
  const v = read() ?? noteCampaign();
  return { utm: v.utm, referrer: v.referrer, page: location.pathname };
}

/** One page view (the referrer only on the visit's first page) */
export function countView(first) {
  if (process.env.NODE_ENV !== "production" && !process.env.NEXT_PUBLIC_COUNT_VISITS) return;
  const v = read() ?? noteCampaign();
  const lang = document.documentElement.lang === "ar" ? "ar" : "en";
  const body = JSON.stringify({ path: location.pathname, lang, referrer: first ? v.referrer : "", utm: first ? { source: v.utm.source, campaign: v.utm.campaign } : {} });
  const url = `${APP_API_URL}/api/v1/website/visits`;
  try {
    if (navigator.sendBeacon?.(url, new Blob([body], { type: "text/plain" }))) return;
  } catch {}
  fetch(url, { method: "POST", body, keepalive: true, headers: { "Content-Type": "text/plain" } }).catch(() => {});
}

/** A TikTok Pixel event (nothing unless the visitor accepted cookies and the pixel loaded) */
export function pixel(event, params) {
  try {
    window.ttq?.track(event, params);
  } catch {}
}
