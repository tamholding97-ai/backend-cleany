import type { NextRequest } from "next/server";
import type { Locale } from "@/config/constants";
import { env } from "@/config/env";
import type { ClientInfo } from "./client-info";
import { db, queryOne } from "./db";
import { AppError } from "./errors";

// Checks every request goes through (middleware/route): maintenance mode, and slow requests.

// ---------------------------------------------------------------- maintenance mode

interface Maintenance {
  enabled: boolean;
  message: Record<Locale, string | null>;
  until: Date | null;
}
let cache: { at: number; value: Maintenance } | null = null;
const CACHE_MS = 15_000;

/** The super admin's maintenance switch (Settings), read at most every 15 seconds. */
export async function maintenance(): Promise<Maintenance> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  let value: Maintenance = { enabled: false, message: { en: null, ar: null }, until: null };
  try {
    const row = await queryOne<{ maintenance_enabled: boolean; maintenance_message_en: string | null; maintenance_message_ar: string | null; maintenance_until: Date | null }>(
      `SELECT maintenance_enabled, maintenance_message_en, maintenance_message_ar, maintenance_until FROM settings WHERE id = 1`,
    );
    if (row) {
      // It ends by itself at maintenance_until, when one was set
      const on = row.maintenance_enabled && (!row.maintenance_until || row.maintenance_until > new Date());
      value = { enabled: on, message: { en: row.maintenance_message_en, ar: row.maintenance_message_ar }, until: row.maintenance_until };
    }
  } catch (error) {
    // The database unreachable: not in maintenance (the request fails on its own if it needs the database)
    console.error("[maintenance] couldn't read settings:", (error as Error).message);
    return value;
  }
  cache = { at: Date.now(), value };
  return value;
}

/** Throws MAINTENANCE (with the team's message in the app's language) while maintenance mode is on. */
export async function assertNotInMaintenance(locale: Locale) {
  const m = await maintenance();
  if (!m.enabled) return;
  const fallback = locale === "ar" ? "نقوم بأعمال صيانة. يرجى المحاولة بعد قليل." : "We're doing some maintenance. Please try again in a little while.";
  throw new AppError("MAINTENANCE", m.message[locale] || m.message.en || fallback);
}

// ---------------------------------------------------------------- slow requests

/**
 * A request slower than SLOW_REQUEST_MS goes to Error logs (category slow_request), so slowness shows
 * up before members complain. Never blocks or fails the request.
 */
export function recordIfSlow(req: NextRequest, startedAt: number, status: number, memberId: string | null, client: ClientInfo | null) {
  const ms = Math.round(performance.now() - startedAt);
  const limit = env().SLOW_REQUEST_MS;
  if (!limit || ms < limit) return;
  void db
    .query(
      `INSERT INTO api_error_logs (source, category, severity, code, message, http_method, path, status_code, duration_ms, api_version,
                                   member_id, device_id, platform, app_version, locale)
       VALUES ('mobile_api', 'slow_request', 'warning', 'SLOW_REQUEST', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        `Took ${ms} ms (limit ${limit} ms)`,
        req.method,
        req.nextUrl.pathname,
        status,
        ms,
        req.nextUrl.pathname.match(/^\/api\/(v\d+)\//)?.[1] ?? null,
        memberId,
        client?.deviceId ?? null,
        client?.platform ?? null,
        client?.appVersion ?? null,
        client?.locale ?? null,
      ],
    )
    .catch((error) => console.error("[slow] couldn't record:", (error as Error).message));
}
