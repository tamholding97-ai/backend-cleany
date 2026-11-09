import type { NextRequest } from "next/server";
import { env } from "@/config/env";
import { db } from "./db";

/**
 * A request slower than SLOW_REQUEST_MS goes to Error logs (category slow_request), so slowness shows
 * up before anyone complains. Never blocks or fails the request.
 */
export function recordIfSlow(req: NextRequest, startedAt: number, status: number, adminUserId: string | null) {
  const ms = Math.round(performance.now() - startedAt);
  const limit = env().SLOW_REQUEST_MS;
  if (!limit || ms < limit) return;
  void db
    .query(
      `INSERT INTO api_error_logs (source, category, severity, code, message, http_method, path, status_code, duration_ms, api_version, admin_user_id)
       VALUES ('dashboard_api', 'slow_request', 'warning', 'SLOW_REQUEST', $1, $2, $3, $4, $5, $6, $7)`,
      [`Took ${ms} ms (limit ${limit} ms)`, req.method, req.nextUrl.pathname, status, ms, req.nextUrl.pathname.match(/^\/api\/(v\d+)\//)?.[1] ?? null, adminUserId],
    )
    .catch((error) => console.error("[slow] couldn't record:", (error as Error).message));
}
