import type { NextRequest } from "next/server";
import { ZodError } from "zod";
import { db } from "./db";
import { AppError } from "./errors";

// Errors the Dashboard API returns go to api_error_logs (source "dashboard_api"), the same table
// the Mobile API writes to. Never passwords, tokens or request bodies.

type Category = "validation" | "business" | "not_found" | "auth" | "rate_limit" | "database" | "external_service" | "code_bug";

function classify(error: unknown): { code: string; category: Category; severity: "info" | "warning" | "error" | "critical"; detail?: string; stack?: string } {
  if (error instanceof AppError) {
    const code = error.code;
    if (error.status === 401 || ["PERMISSION_DENIED", "INVALID_CREDENTIALS", "ACCOUNT_SUSPENDED"].includes(code)) return { code, category: "auth", severity: "info" };
    if (code === "TOO_MANY_ATTEMPTS") return { code, category: "rate_limit", severity: "warning" };
    if (code.endsWith("NOT_FOUND")) return { code, category: "not_found", severity: "info" };
    if (/VALIDATION|INVALID|REQUIRED/.test(code)) return { code, category: "validation", severity: "info" };
    if (/EMAIL_NOT_CONFIGURED|EMAIL_SEND|FCM|PUSH/.test(code)) return { code, category: "external_service", severity: "warning" };
    return { code, category: "business", severity: "info" };
  }
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    return { code: "VALIDATION_ERROR", category: "validation", severity: "info", detail: issue ? `${issue.code} at ${issue.path.join(".")}` : undefined };
  }
  const e = error as { code?: unknown; severity?: unknown; message?: string; stack?: string; constraint?: string };
  if (["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET"].includes(String(e?.code))) {
    return { code: "INTERNAL_SERVER_ERROR", category: "database", severity: "critical", detail: `database unreachable: ${e.message}`, stack: e.stack };
  }
  if (typeof e?.code === "string" && /^[0-9A-Z]{5}$/.test(e.code) && typeof e.severity === "string") {
    const detail = `postgres ${e.code}: ${e.message}${e.constraint ? ` (constraint ${e.constraint})` : ""}`;
    return { code: "INTERNAL_SERVER_ERROR", category: "database", severity: "error", detail, stack: e.stack };
  }
  return { code: "INTERNAL_SERVER_ERROR", category: "code_bug", severity: "error", detail: e?.message ?? String(error), stack: e?.stack };
}

/** Writes one row to api_error_logs. Never throws. */
export async function logApiError(error: unknown, req: NextRequest, status: number, message: string, adminUserId: string | null) {
  const info = classify(error);
  const query = new URLSearchParams(req.nextUrl.search);
  for (const key of [...query.keys()]) if (/token|password|secret|code|key/i.test(key)) query.set(key, "[hidden]");
  try {
    await db.query(
      `INSERT INTO api_error_logs (source, category, severity, code, message, detail, stack, http_method, path, query, status_code,
                                   api_version, admin_user_id, locale, ip, user_agent)
       VALUES ('dashboard_api', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        info.category,
        info.severity,
        info.code.slice(0, 100),
        message.slice(0, 2000),
        info.detail?.slice(0, 4000) ?? null,
        info.stack?.slice(0, 20000) ?? null,
        req.method,
        req.nextUrl.pathname,
        query.toString() || null,
        status,
        req.nextUrl.pathname.match(/^\/api\/(v\d+)\//)?.[1] ?? null,
        adminUserId,
        req.headers.get("accept-language")?.slice(0, 2) ?? null,
        req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || null,
        req.headers.get("user-agent")?.slice(0, 500) ?? null,
      ],
    );
  } catch (logFailure) {
    console.error("[api] could not write api_error_logs:", (logFailure as Error).message, "| original:", info.code, info.detail ?? "");
  }
}
