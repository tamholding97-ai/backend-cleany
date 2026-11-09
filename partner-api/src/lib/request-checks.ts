import type { NextRequest } from "next/server";
import { env } from "@/config/env";
import type { ClientInfo } from "./client-info";
import { db } from "./db";

// Checks every request goes through (middleware/route). The super admin's maintenance mode is for the
// customer app; companies keep working through it, so there's no maintenance check here.

/**
 * A request slower than SLOW_REQUEST_MS goes to Error logs (category slow_request). Never blocks or fails
 * the request.
 */
export function recordIfSlow(req: NextRequest, startedAt: number, status: number, companyUserId: string | null, client: ClientInfo | null) {
  const ms = Math.round(performance.now() - startedAt);
  const limit = env().SLOW_REQUEST_MS;
  if (!limit || ms < limit) return;
  void db
    .query(
      `INSERT INTO api_error_logs (source, category, severity, code, message, http_method, path, status_code, duration_ms, api_version,
                                   company_user_id, device_id, platform, app_version, locale)
       VALUES ('partner_api', 'slow_request', 'warning', 'SLOW_REQUEST', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        `Took ${ms} ms (limit ${limit} ms)`,
        req.method,
        req.nextUrl.pathname,
        status,
        ms,
        req.nextUrl.pathname.match(/^\/api\/(v\d+)\//)?.[1] ?? null,
        companyUserId,
        client?.deviceId ?? null,
        client?.platform ?? null,
        client?.appVersion ?? null,
        client?.locale ?? null,
      ],
    )
    .catch((error) => console.error("[slow] couldn't record:", (error as Error).message));
}
