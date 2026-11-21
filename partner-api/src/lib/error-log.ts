import type { NextRequest } from "next/server";
import { ZodError } from "zod";
import type { ClientInfo } from "./client-info";
import { db } from "./db";
import { AppError } from "./errors";

// Every error the Companies API returns is written to api_error_logs, with enough context (app
// version, device, company login, category, internal detail) to find the cause. Never passwords,
// tokens or request bodies.

export type ErrorCategory =
  | "validation"
  | "business"
  | "not_found"
  | "auth"
  | "rate_limit"
  | "outdated_app"
  | "database"
  | "external_service"
  | "code_bug"
  | "client_crash"
  | "client_error";

export interface ErrorInfo {
  code: string;
  /** 401 for token problems; 400 for everything else the client can act on; 500 for our faults */
  status: 400 | 401 | 500;
  category: ErrorCategory;
  severity: "info" | "warning" | "error" | "critical";
  /** English message from the code that threw (used when there's no translation) */
  fallbackMessage: string;
  detail?: string;
  stack?: string;
  /** For validation errors: the field, whether it was missing, its full path (materials[1].price) and the issue */
  validation?: { field?: string; missing?: boolean; path?: string; issue?: { code: string; type?: string; minimum?: number; maximum?: number; inclusive?: boolean } };
}

const VALIDATION_CODES = new Set(["VALIDATION_ERROR", "INVALID_REQUEST", "INVALID_EMAIL", "WEAK_PASSWORD", "INVALID_DEVICE_HEADERS"]);

function isDatabaseError(error: unknown): error is { code: string; message: string; constraint?: string; table?: string } {
  const e = error as { code?: unknown; severity?: unknown };
  return typeof e?.code === "string" && /^[0-9A-Z]{5}$/.test(e.code) && typeof e.severity === "string";
}

function isConnectionError(error: unknown) {
  const e = error as { code?: string; message?: string };
  return ["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET"].includes(e?.code ?? "") || /Connection terminated|timeout exceeded when trying to connect/i.test(e?.message ?? "");
}

/** Sorts an error into a code, HTTP status, category and severity. */
/** A zod limit as a number (0 included), or undefined */
function limit(v: unknown) {
  const n = typeof v === "bigint" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : undefined;
}

export function classifyError(error: unknown): ErrorInfo {
  if (error instanceof AppError) {
    const code = error.code;
    const base = { code, status: error.status, fallbackMessage: error.message } as const;
    if (error.status === 401) return { ...base, category: "auth", severity: "info" };
    if (code === "TOO_MANY_ATTEMPTS") return { ...base, category: "rate_limit", severity: "warning" };
    if (code === "APP_UPDATE_REQUIRED") return { ...base, category: "outdated_app", severity: "info" };
    if (code.endsWith("NOT_FOUND")) return { ...base, category: "not_found", severity: "info" };
    // A field the code refused itself ("start: a time"): named in `field` too (P58)
    const named = code === "VALIDATION_ERROR" ? /^([A-Za-z][\w.[\]]*):\s*(.+)$/.exec(error.message) : null;
    if (named) return { ...base, category: "validation", severity: "info", validation: { field: named[1].split(/[.[]/)[0], path: named[1] } };
    if (VALIDATION_CODES.has(code)) return { ...base, category: "validation", severity: "info" };
    return { ...base, category: "business", severity: "info" };
  }
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    return {
      code: "VALIDATION_ERROR",
      status: 400,
      category: "validation",
      severity: "info",
      fallbackMessage: `${issue?.path.join(".") || "input"}: ${issue?.message ?? "Invalid input"}`,
      validation: {
        field: issue?.path[0] !== undefined ? String(issue.path[0]) : undefined,
        missing: issue?.code === "invalid_type" && (issue as { received?: string }).received === "undefined",
        path: issue ? fieldPath(issue.path) : undefined,
        issue: issue
          ? {
              code: issue.code,
              type: (issue as { type?: string }).type,
              // A limit of 0 is kept (P30: "At least 0.", not "At least .")
              minimum: limit((issue as { minimum?: unknown }).minimum),
              maximum: limit((issue as { maximum?: unknown }).maximum),
              /** false: the limit itself isn't allowed (positive(): more than 0) */
              inclusive: (issue as { inclusive?: boolean }).inclusive,
            }
          : undefined,
      },
      detail: issue ? `${issue.code} at ${issue.path.join(".")}` : undefined,
    };
  }
  if (isConnectionError(error)) {
    const e = error as Error;
    return { code: "INTERNAL_SERVER_ERROR", status: 500, category: "database", severity: "critical", fallbackMessage: "Internal server error", detail: `database unreachable: ${e.message}`, stack: e.stack };
  }
  if (isDatabaseError(error)) {
    const e = error as { code: string; message: string; constraint?: string; table?: string; stack?: string };
    return {
      code: "INTERNAL_SERVER_ERROR",
      status: 500,
      category: "database",
      severity: "error",
      fallbackMessage: "Internal server error",
      detail: `postgres ${e.code}: ${e.message}${e.constraint ? ` (constraint ${e.constraint})` : ""}${e.table ? ` (table ${e.table})` : ""}`,
      stack: e.stack,
    };
  }
  const e = error as Error;
  return {
    code: "INTERNAL_SERVER_ERROR",
    status: 500,
    category: "code_bug",
    severity: "error",
    fallbackMessage: "Internal server error",
    detail: e?.message ?? String(error),
    stack: e?.stack,
  };
}

/** The query string without anything secret-looking. */
function safeQuery(req: NextRequest) {
  const params = new URLSearchParams(req.nextUrl.search);
  for (const key of [...params.keys()]) {
    if (/token|password|secret|code|key/i.test(key)) params.set(key, "[hidden]");
  }
  const s = params.toString();
  return s || null;
}

export interface LogEntry {
  source: "partner_api" | "team_app";
  category: ErrorCategory;
  severity: ErrorInfo["severity"];
  code: string;
  message?: string | null;
  detail?: string | null;
  stack?: string | null;
  req?: NextRequest;
  statusCode?: number | null;
  companyUserId?: string | null;
  client?: ClientInfo | null;
  ip?: string | null;
  context?: Record<string, unknown>;
}

/** Writes one row to api_error_logs. Never throws: a logging failure only goes to the console. */
export async function logError(entry: LogEntry) {
  const req = entry.req;
  try {
    await db.query(
      `INSERT INTO api_error_logs (source, category, severity, code, message, detail, stack, http_method, path, query, status_code,
                                   api_version, company_user_id, device_id, platform, app_version, os_version, device_model, locale, ip,
                                   user_agent, context)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)`,
      [
        entry.source,
        entry.category,
        entry.severity,
        entry.code.slice(0, 100),
        entry.message?.slice(0, 2000) ?? null,
        entry.detail?.slice(0, 4000) ?? null,
        entry.stack?.slice(0, 20000) ?? null,
        req?.method ?? null,
        req?.nextUrl.pathname ?? null,
        req ? safeQuery(req) : null,
        entry.statusCode ?? null,
        req?.nextUrl.pathname.match(/^\/api\/(v\d+)\//)?.[1] ?? null,
        entry.companyUserId ?? null,
        entry.client?.deviceId ?? null,
        entry.client?.platform ?? null,
        entry.client?.appVersion ?? null,
        null, // os_version: no longer collected
        null, // device_model: no longer collected
        entry.client?.locale ?? null,
        entry.ip ?? null,
        req?.headers.get("user-agent")?.slice(0, 500) ?? null,
        JSON.stringify(entry.context ?? {}),
      ],
    );
  } catch (error) {
    console.error("[partner-api] could not write api_error_logs:", (error as Error).message, "| original:", entry.code, entry.detail ?? "");
  }
}

/** A field's path as the app names it: materials[1].price */
export const fieldPath = (path: (string | number)[]) => path.map((p, i) => (typeof p === "number" ? `[${p}]` : i ? `.${p}` : p)).join("");
