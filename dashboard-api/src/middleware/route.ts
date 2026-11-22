import type { NextRequest } from "next/server";
import { ZodError, type ZodType, type ZodTypeDef } from "zod";
import type { Locale } from "@/config/constants";
import { logApiError } from "@/lib/error-log";
import { AppError, Errors } from "@/lib/errors";
import { getLocale } from "@/lib/locale";
import { hitRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/response";
import { recordIfSlow } from "@/lib/slow";
import type { AuthUser } from "@/modules/auth/auth.types";
import { authenticate, requirePermission } from "./auth.middleware";
import { twoFactorRequired } from "@/modules/auth/two-factor";

// What an admin can still do while Settings require two-step verification and they haven't set it up
const SETUP_ALLOWED = /^\/api\/v1\/auth\/(me|2fa\/(setup|enable)|change-password)$/;

type Params = Record<string, string>;
type NextContext<P extends Params> = { params: Promise<P> };

export interface PublicContext<P extends Params = Params> {
  req: NextRequest;
  params: P;
  locale: Locale;
}

export interface Context<P extends Params = Params> extends PublicContext<P> {
  user: AuthUser;
}

/**
 * Turns anything thrown by a handler into the standard error envelope and logs it to
 * api_error_logs. Internals never reach the client.
 */
async function toErrorResponse(error: unknown, req: NextRequest, userId: string | null = null) {
  let code = "INTERNAL_SERVER_ERROR";
  let message = "Internal server error";
  let status: 400 | 401 | 500 = 500;
  let details: Record<string, unknown> | undefined;
  if (error instanceof AppError) {
    ({ code, message, status, details } = error);
  } else if (error instanceof ZodError) {
    const issue = error.issues[0];
    const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    [code, message, status] = ["VALIDATION_ERROR", `${where}${issue?.message ?? "Invalid input"}`, 400];
  } else {
    console.error(`[api] ${req.method} ${req.nextUrl.pathname}`, error);
  }
  await logApiError(error, req, status, message, userId);
  return fail(code, message, status, details);
}

/** A route that needs no sign-in (login, health). */
export function publicRoute<P extends Params = Params>(fn: (ctx: PublicContext<P>) => Promise<Response>) {
  return async (req: NextRequest, context: NextContext<P>) => {
    const started = performance.now();
    let res: Response;
    try {
      res = await fn({ req, params: (await context?.params) ?? ({} as P), locale: getLocale(req) });
    } catch (error) {
      res = await toErrorResponse(error, req);
    }
    recordIfSlow(req, started, res.status, null);
    return res;
  };
}

/**
 * A signed-in route. `permission` is checked before the handler runs;
 * handlers that need different permissions per field call requirePermission themselves.
 */
export function route<P extends Params = Params>(
  fn: (ctx: Context<P>) => Promise<Response>,
  { permission }: { permission?: string | string[] } = {},
) {
  return async (req: NextRequest, context: NextContext<P>) => {
    const started = performance.now();
    let userId: string | null = null;
    let res: Response;
    try {
      const user = await authenticate(req);
      userId = user.id;
      // 600 requests a minute per admin (the dashboard makes a few per screen)
      if (hitRateLimit(`admin:${user.id}`, 600, 60_000)) {
        throw new AppError("TOO_MANY_ATTEMPTS", "Too many requests. Please wait a moment.");
      }
      if (!user.two_factor_enabled && !SETUP_ALLOWED.test(req.nextUrl.pathname) && (await twoFactorRequired())) {
        throw new AppError("TWO_FACTOR_SETUP_REQUIRED", "Set up two-step verification to continue");
      }
      if (permission) requirePermission(user, permission);
      res = await fn({ req, params: (await context?.params) ?? ({} as P), locale: getLocale(req), user });
    } catch (error) {
      res = await toErrorResponse(error, req, userId);
    }
    recordIfSlow(req, started, res.status, userId);
    return res;
  };
}

type FieldCodes = Record<string, string>;

function parseWith<T>(schema: ZodType<T, ZodTypeDef, unknown>, input: unknown, fieldCodes?: FieldCodes): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  // Some fields have their own error code (e.g. email -> INVALID_EMAIL) so the client can point at the field
  const field = String(parsed.error.issues[0]?.path[0] ?? "");
  const code = fieldCodes?.[field];
  if (code) throw new AppError(code, parsed.error.issues[0].message);
  throw parsed.error;
}

/** Reads and validates a JSON body. Malformed JSON is INVALID_REQUEST; bad fields are VALIDATION_ERROR. */
export async function parseBody<T>(req: NextRequest, schema: ZodType<T, ZodTypeDef, unknown>, fieldCodes?: FieldCodes) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw Errors.invalidRequest("Request body must be valid JSON");
  }
  return parseWith(schema, body, fieldCodes);
}

/** Validates the query string (as a plain object of strings). */
export function parseQuery<T>(req: NextRequest, schema: ZodType<T, ZodTypeDef, unknown>) {
  return parseWith(schema, Object.fromEntries(req.nextUrl.searchParams));
}
