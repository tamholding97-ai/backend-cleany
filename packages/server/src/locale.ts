import type { NextRequest } from "next/server";

export type Locale = "en" | "ar";

/** Response language from `Accept-Language` (root README §10). Anything that isn't Arabic gets English. */
export function getLocale(req: NextRequest): Locale {
  const header = req.headers.get("accept-language") ?? "";
  return header.trim().toLowerCase().startsWith("ar") ? "ar" : "en";
}

/** Picks `<field>_<locale>` from a row, falling back to English. Clients never see the suffixed columns. */
export function localized(row: Record<string, unknown>, field: string, locale: Locale): string {
  return String(row[`${field}_${locale}`] ?? row[`${field}_en`] ?? "");
}

/** Caller's IP (behind a proxy / load balancer: the first X-Forwarded-For entry), for rate limits. */
export function clientIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}
