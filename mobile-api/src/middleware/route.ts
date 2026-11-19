import { NextResponse, type NextRequest } from "next/server";
import { type ZodType, type ZodTypeDef } from "zod";
import type { Locale } from "@/config/constants";
import { errorMessage } from "@/i18n/messages";
import { assertSupportedApp } from "@/lib/app-version";
import { readClientInfo, type ClientInfo } from "@/lib/client-info";
import { classifyError, logError } from "@/lib/error-log";
import { AppError, Errors } from "@/lib/errors";
import { clientIp, getLocale } from "@/lib/locale";
import { hitRateLimit } from "@/lib/rate-limit";
import { assertNotInMaintenance, recordIfSlow } from "@/lib/request-checks";
import { fail } from "@/lib/response";
import type { AuthMember } from "@/modules/auth/auth.types";
import { markActive } from "@/modules/auth/auth.repository";
import { touchDevice } from "@/modules/devices/devices.repository";
import { authenticate } from "./auth.middleware";

type Params = Record<string, string | string[]>;
type NextContext<P extends Params> = { params: Promise<P> };

export interface PublicContext<P extends Params = Params> {
  req: NextRequest;
  params: P;
  locale: Locale;
  ip: string;
  userAgent: string | null;
  /** X-App-Version / X-Platform / X-Device-Id, and the language from Accept-Language */
  client: ClientInfo;
}

export interface Context<P extends Params = Params> extends PublicContext<P> {
  member: AuthMember;
}

export interface RouteOptions {
  /** What `data` is on a GET that fails (the app gets 200 with this instead of an error status) */
  empty?: unknown;
  /** For the version check endpoint itself and app error reports */
  skipVersionCheck?: boolean;
  /** Works during maintenance mode (the version check, legal pages, error reports) */
  skipMaintenance?: boolean;
}

/**
 * Turns anything thrown into the response, in the member's language, and logs it:
 * - token problems: 401 (the app refreshes or signs in again);
 * - GET: 200 with `success: false`, empty `data`, `message` and `code`, so a screen never breaks;
 * - POST / PATCH / anything else: 400 with `message` and `code`.
 * Every error is written to api_error_logs; internal details never reach the app.
 */
async function toErrorResponse(error: unknown, req: NextRequest, ctx: PublicContext | null, memberId: string | null, options: RouteOptions) {
  const locale = ctx?.locale ?? getLocale(req);
  const info = classifyError(error);
  const message = errorMessage(info.code, locale, info.fallbackMessage, info.validation);
  const status = info.status === 401 ? 401 : req.method === "GET" ? 200 : 400;
  if (info.category === "code_bug" || info.category === "database") console.error(`[mobile-api] ${req.method} ${req.nextUrl.pathname}`, error);

  await logError({
    source: "mobile_api",
    category: info.category,
    severity: info.severity,
    code: info.code,
    message,
    detail: info.detail ?? (info.fallbackMessage !== message ? info.fallbackMessage : null),
    stack: info.stack,
    req,
    statusCode: status,
    memberId,
    client: ctx?.client ?? readClientInfo(req),
    ip: ctx?.ip ?? clientIp(req),
    context: info.validation?.field ? { field: info.validation.field } : undefined,
  });

  // APP_UPDATE_REQUIRED: `details` has the store link and the versions
  const details = error instanceof AppError && error.details ? { details: error.details } : {};
  if (status === 200) return NextResponse.json({ success: false, data: options.empty ?? null, message, code: info.code, ...details }, { status: 200 });
  if ("details" in details) return NextResponse.json({ success: false, message, code: info.code, ...details }, { status });
  return fail(info.code, message, status);
}

const baseContext = async <P extends Params>(req: NextRequest, context: NextContext<P>): Promise<PublicContext<P>> => ({
  req,
  params: (await context?.params) ?? ({} as P),
  locale: getLocale(req),
  ip: clientIp(req),
  userAgent: req.headers.get("user-agent"),
  client: readClientInfo(req),
});

/** A route that needs no sign-in (register, login, refresh…). */
export function publicRoute<P extends Params = Params>(fn: (ctx: PublicContext<P>) => Promise<Response>, options: RouteOptions = {}) {
  return async (req: NextRequest, context: NextContext<P>) => {
    const started = performance.now();
    let ctx: PublicContext<P> | null = null;
    let res: Response;
    try {
      ctx = await baseContext(req, context);
      if (!options.skipMaintenance) await assertNotInMaintenance(ctx.locale);
      if (!options.skipVersionCheck) await assertSupportedApp(ctx.client);
      res = await fn(ctx);
    } catch (error) {
      res = await toErrorResponse(error, req, ctx, null, options);
    }
    recordIfSlow(req, started, res.status, null, ctx?.client ?? null);
    return res;
  };
}

/** A route for a signed-in member (Authorization: Bearer <access token>). */
export function route<P extends Params = Params>(fn: (ctx: Context<P>) => Promise<Response>, options: RouteOptions = {}) {
  return async (req: NextRequest, context: NextContext<P>) => {
    const started = performance.now();
    let ctx: PublicContext<P> | null = null;
    let memberId: string | null = null;
    let res: Response;
    try {
      ctx = await baseContext(req, context);
      if (!options.skipMaintenance) await assertNotInMaintenance(ctx.locale);
      if (!options.skipVersionCheck) await assertSupportedApp(ctx.client);
      const member = await authenticate(req);
      memberId = member.id;
      // A runaway app loop or a stolen token can't hammer the API: 300 requests a minute per member
      if (hitRateLimit(`member:${member.id}`, 300, 60_000)) throw Errors.tooManyAttempts();
      const { deviceId, appVersion, locale } = ctx.client;
      await Promise.all([
        // "Last active" in the dashboard; never fails the request
        markActive(member.id).catch((error) => console.error("[mobile-api] markActive", error)),
        // Keep the device's last-seen time, app version and language current; never fails the request
        deviceId && touchDevice(member.id, { deviceId, appVersion, locale }).catch((error) => console.error("[mobile-api] touchDevice", error)),
      ]);
      res = await fn({ ...ctx, member });
    } catch (error) {
      res = await toErrorResponse(error, req, ctx, memberId, options);
    }
    recordIfSlow(req, started, res.status, memberId, ctx?.client ?? null);
    return res;
  };
}

type FieldCodes = Record<string, string>;

/**
 * Reads and validates a JSON body. Malformed JSON is INVALID_REQUEST; bad fields are
 * VALIDATION_ERROR, or the field's own code (e.g. password -> WEAK_PASSWORD) when it was given but
 * doesn't meet the rules.
 */
export async function parseBody<T>(req: NextRequest, schema: ZodType<T, ZodTypeDef, unknown>, fieldCodes?: FieldCodes) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw Errors.invalidRequest("Request body must be valid JSON");
  }
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const field = String(issue?.path[0] ?? "");
  const code = fieldCodes?.[field];
  if (code && issue.code !== "invalid_type") throw new AppError(code, issue.message);
  throw parsed.error;
}

/** Validates the query string (as a plain object of strings). */
export function parseQuery<T>(req: NextRequest, schema: ZodType<T, ZodTypeDef, unknown>) {
  const parsed = schema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (parsed.success) return parsed.data;
  throw parsed.error;
}
