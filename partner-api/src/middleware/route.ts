import { NextResponse, type NextRequest } from "next/server";
import { type ZodType, type ZodTypeDef } from "zod";
import type { Locale } from "@/config/constants";
import { errorMessage, validationReason } from "@/i18n/messages";
import { mayCall } from "@/middleware/areas";
import { assertSupportedApp } from "@/lib/app-version";
import { readClientInfo, type ClientInfo } from "@/lib/client-info";
import { db } from "@/lib/db";
import { classifyError, logError } from "@/lib/error-log";
import { AppError, Errors } from "@/lib/errors";
import { clientIp, getLocale } from "@/lib/locale";
import { hitRateLimit } from "@/lib/rate-limit";
import { recordIfSlow } from "@/lib/request-checks";
import { fail } from "@/lib/response";
import type { AuthUser } from "@/modules/auth/auth.types";
import { companyStores } from "@cleany/server/shop";
import { authenticate, authenticateApplicant, authenticateStaff, type Applicant, type StaffUser } from "./auth.middleware";

type Params = Record<string, string | string[]>;
type NextContext<P extends Params> = { params: Promise<P> };

export interface PublicContext<P extends Params = Params> {
  req: NextRequest;
  params: P;
  locale: Locale;
  ip: string;
  userAgent: string | null;
  /** X-App-Version / X-Platform / X-Device-Id (the Team app), and the language from Accept-Language */
  client: ClientInfo;
}

export interface Context<P extends Params = Params> extends PublicContext<P> {
  /** The signed-in login, with its company */
  user: AuthUser;
}

export interface ApplicantContext<P extends Params = Params> extends PublicContext<P> {
  /** The applicant: the company they apply for, with the email they confirmed */
  applicant: Applicant;
}

export interface RouteOptions {
  /** What `data` is on a GET that fails (200 with this instead of an error status) */
  empty?: unknown;
  /** Only the company's owner (OWNER_ONLY for a manager) */
  ownerOnly?: boolean;
  /** Only a company that runs a shop on Cleany (Cleany's own company, or a partner shop's: NO_SHOP for the others): the Shop's orders */
  shopOnly?: boolean;
  /** The version check itself (GET /app/version) */
  skipVersionCheck?: boolean;
}

/**
 * Turns anything thrown into the response, in the login's language, and logs it:
 * token problems 401 (the client refreshes or signs in again); GET 200 with `success: false` and empty
 * `data`; anything else 400. Every error goes to api_error_logs; internal details never reach the client.
 */
async function toErrorResponse(error: unknown, req: NextRequest, ctx: PublicContext | null, companyUserId: string | null, options: RouteOptions) {
  const locale = ctx?.locale ?? getLocale(req);
  const info = classifyError(error);
  const message = errorMessage(info.code, locale, info.fallbackMessage, info.validation);
  // An unknown address: 404 (any method)
  const status = info.status === 401 ? 401 : info.code === "ROUTE_NOT_FOUND" ? 404 : req.method === "GET" ? 200 : 400;
  if (info.category === "code_bug" || info.category === "database") console.error(`[partner-api] ${req.method} ${req.nextUrl.pathname}`, error);

  await logError({
    source: "partner_api",
    category: info.category,
    severity: info.severity,
    code: info.code,
    message,
    detail: info.detail ?? (info.fallbackMessage !== message ? info.fallbackMessage : null),
    stack: info.stack,
    req,
    statusCode: status,
    companyUserId,
    client: ctx?.client ?? readClientInfo(req),
    ip: ctx?.ip ?? clientIp(req),
    context: info.validation?.field ? { field: info.validation.field } : undefined,
  });

  const refused = info.code === "VALIDATION_ERROR" && info.validation?.path ? { field: info.validation.path, reason: validationReason(locale, info.fallbackMessage, info.validation) } : {};
  // APP_UPDATE_REQUIRED: `details` has the store link and the versions
  const details = error instanceof AppError && error.details ? { details: error.details } : {};
  if (status === 200) return NextResponse.json({ success: false, data: options.empty ?? null, message, code: info.code, ...refused, ...details }, { status: 200 });
  if ("details" in details) return NextResponse.json({ success: false, code: info.code, message, ...details }, { status });
  // A refused field: also its path (materials[1].price), for the app to point at it
  // `reason`: the same words without the field's name, to show under the field
  if ("field" in refused) return NextResponse.json({ success: false, code: info.code, message, ...refused }, { status });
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

/** A route that needs no sign-in (sign-up, sign-in, refresh…). */
export function publicRoute<P extends Params = Params>(fn: (ctx: PublicContext<P>) => Promise<Response>, options: RouteOptions = {}) {
  return async (req: NextRequest, context: NextContext<P>) => {
    const started = performance.now();
    let ctx: PublicContext<P> | null = null;
    let res: Response;
    try {
      ctx = await baseContext(req, context);
      if (!options.skipVersionCheck) await assertSupportedApp(ctx.client);
      res = await fn(ctx);
    } catch (error) {
      res = await toErrorResponse(error, req, ctx, null, options);
    }
    recordIfSlow(req, started, res.status, null, ctx?.client ?? null);
    return res;
  };
}

/** A route for a signed-in company login (Authorization: Bearer <access token>). */
export function route<P extends Params = Params>(fn: (ctx: Context<P>) => Promise<Response>, options: RouteOptions = {}) {
  return async (req: NextRequest, context: NextContext<P>) => {
    const started = performance.now();
    let ctx: PublicContext<P> | null = null;
    let companyUserId: string | null = null;
    let res: Response;
    try {
      ctx = await baseContext(req, context);
      if (!options.skipVersionCheck) await assertSupportedApp(ctx.client);
      const user = await authenticate(req);
      companyUserId = user.id;
      // A runaway loop or a stolen token can't hammer the API: 300 requests a minute per login
      if (hitRateLimit(`company-user:${user.id}`, 300, 60_000)) throw Errors.tooManyAttempts();
      if (options.ownerOnly && user.role !== "owner") throw Errors.ownerOnly();
      // Mart step 5: the login's role may make this call (middleware/areas.ts)
      if (!mayCall(user.role, req.method, new URL(req.url).pathname)) throw Errors.notAllowed();
      if (options.shopOnly && !(await companyStores(db, user.companyId)).length) throw Errors.noShop();
      // "Last active", for the company's Users page; never fails the request
      void db
        .query(`UPDATE company_users SET last_active_at = now() WHERE id = $1 AND (last_active_at IS NULL OR last_active_at < now() - interval '1 minute')`, [user.id])
        .catch((error) => console.error("[partner-api] last_active_at", error));
      res = await fn({ ...ctx, user });
    } catch (error) {
      res = await toErrorResponse(error, req, ctx, companyUserId, options);
    }
    recordIfSlow(req, started, res.status, companyUserId, ctx?.client ?? null);
    return res;
  };
}

/**
 * A route for an applicant without a login (the website's partner page, the Team app): Authorization: Bearer
 * <applicant token>, from POST /api/v1/apply/verify.
 */
export function applicantRoute<P extends Params = Params>(fn: (ctx: ApplicantContext<P>) => Promise<Response>, options: RouteOptions = {}) {
  return async (req: NextRequest, context: NextContext<P>) => {
    const started = performance.now();
    let ctx: PublicContext<P> | null = null;
    let res: Response;
    try {
      ctx = await baseContext(req, context);
      if (!options.skipVersionCheck) await assertSupportedApp(ctx.client);
      const applicant = await authenticateApplicant(req);
      if (hitRateLimit(`applicant:${applicant.companyId}`, 300, 60_000)) throw Errors.tooManyAttempts();
      res = await fn({ ...ctx, applicant });
    } catch (error) {
      res = await toErrorResponse(error, req, ctx, null, options);
    }
    recordIfSlow(req, started, res.status, null, ctx?.client ?? null);
    return res;
  };
}


export interface StaffContext<P extends Params = Params> extends PublicContext<P> {
  /** The signed-in team member (the Team app's employee sign-in) */
  staff: StaffUser;
}

/** A route for a signed-in team member (Authorization: Bearer <staff access token>): their own schedule and jobs */
export function staffRoute<P extends Params = Params>(fn: (ctx: StaffContext<P>) => Promise<Response>, options: RouteOptions = {}) {
  return async (req: NextRequest, context: NextContext<P>) => {
    const started = performance.now();
    let ctx: PublicContext<P> | null = null;
    let res: Response;
    try {
      ctx = await baseContext(req, context);
      if (!options.skipVersionCheck) await assertSupportedApp(ctx.client);
      const staff = await authenticateStaff(req);
      if (hitRateLimit(`staff:${staff.id}`, 300, 60_000)) throw Errors.tooManyAttempts();
      void db
        .query(`UPDATE company_staff SET last_active_at = now() WHERE id = $1 AND (last_active_at IS NULL OR last_active_at < now() - interval '1 minute')`, [staff.id])
        .catch((error) => console.error("[partner-api] staff last_active_at", error));
      res = await fn({ ...ctx, staff });
    } catch (error) {
      res = await toErrorResponse(error, req, ctx, null, options);
    }
    recordIfSlow(req, started, res.status, null, ctx?.client ?? null);
    return res;
  };
}
type FieldCodes = Record<string, string>;

/**
 * Reads and validates a JSON body. Malformed JSON is INVALID_REQUEST; bad fields are VALIDATION_ERROR, or
 * the field's own code (e.g. password -> WEAK_PASSWORD) when it was given but doesn't meet the rules.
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
