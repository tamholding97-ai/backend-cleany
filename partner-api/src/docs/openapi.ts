// OpenAPI 3 description of the Companies API, served at /api/openapi.json and shown by Swagger UI at
// /api/docs. Built from the ROUTES table below: one line per endpoint. Add a line with every new route.

import { APP_NAME } from "@/config/brand";

type Method = "get" | "post" | "put" | "patch" | "delete";
/** Who may call it: "public" (no token), "signedIn" (any login of the company), "owner" (the owner only) */
type Access = "public" | "signedIn" | "owner";
interface RouteDoc {
  method: Method;
  path: string;
  tag: string;
  summary: string;
  access: Access;
  description?: string;
  query?: string[];
  body?: object;
  example?: unknown;
  status?: 200 | 201;
  errors?: [string, string][];
}

const TOKENS_EXAMPLE = {
  accessToken: "eyJhbGciOiJIUzI1NiJ9…",
  expiresIn: 900,
  refreshToken: "c2Vzc2lvbi10b2tlbi…",
  refreshExpiresAt: "2026-12-09T12:00:00.000Z",
  account: "the same as GET /me",
};

const ME_EXAMPLE = {
  user: { id: "…", email: "ops@sidra.qa", name: "Hamad Al Kuwari", phone: "+97455120001", role: "owner", lang: "en" },
  company: {
    id: "…",
    kind: "partner",
    ref: "CP-2026-0001",
    nameEn: "Sidra Cleaning Services",
    nameAr: "سدرة لخدمات التنظيف",
    partnerStatus: "active",
    accountStatus: "active",
    commissionPct: 15,
    settlementDays: 14,
    profileStatus: "published",
    balance: 814.42,
  },
  checklist: { applied: true, documents: true, agreement: true, funded: true, activated: true, suspended: false, declined: false, ready: false, balance: 814.42, activationAmount: 500, needed: 0 },
  visible: true,
  unreadNotices: 2,
  pendingDeposits: 1,
};

const ROUTES: RouteDoc[] = [
  // ---------------------------------------------------------------- sign-up
  {
    method: "post",
    path: "/api/v1/auth/register",
    tag: "Sign-up",
    access: "public",
    summary: "Start a company account: email, password and language",
    body: { email: "hello@company.qa", password: "shine2026", lang: "en" },
    description:
      "Emails a 6-digit code (15 minutes, 5 tries, 3 codes a day) and answers a `signup` handle the client keeps in memory: only it can finish this sign-up. The answer is the same whether or not the email already has a login (its owner gets an email instead). Password: 8–200 characters with a letter and a number. In development without a mail server the answer also has `devCode`.",
    example: { verify: true, email: "hello@company.qa", signup: "…", expiresInMinutes: 15 },
    errors: [
      ["WEAK_PASSWORD", "The password is too short or has no letter or number"],
      ["TOO_MANY_ATTEMPTS", "3 codes today for this email, or too many sign-ups from this address"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/auth/verify",
    tag: "Sign-up",
    access: "public",
    status: 201,
    summary: "Finish the sign-up with the code: the login is made and signed in",
    body: { email: "hello@company.qa", code: "123456", signup: "…" },
    description:
      "Makes the company (a draft until its application) and its owner login, or joins the company that applied on the website with this email (`linkedToApplication: true`). Answers the tokens and the account.",
    example: { ...TOKENS_EXAMPLE, linkedToApplication: false },
    errors: [
      ["BAD_CODE", "Wrong code, or the handle doesn't match"],
      ["CODE_EXPIRED", "More than 15 minutes: resend"],
      ["TOO_MANY_ATTEMPTS", "5 wrong codes: start again or resend"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/auth/resend",
    tag: "Sign-up",
    access: "public",
    summary: "Send a new code for the same sign-up",
    body: { email: "hello@company.qa", signup: "…" },
    description: "Without the matching handle it does nothing (and answers the same).",
    example: { ok: true },
    errors: [["TOO_MANY_ATTEMPTS", "3 codes today"]],
  },
  // ---------------------------------------------------------------- sign-in
  {
    method: "post",
    path: "/api/v1/auth/login",
    tag: "Sign-in",
    access: "public",
    summary: "Sign in",
    body: { email: "ops@sidra.qa", password: "cleany123" },
    description:
      "Answers the tokens and the account. Signed up but never entered the code: the right password answers `success: true`, `code: EMAIL_UNVERIFIED` and a new `signup` handle (a new code is emailed): show the code screen. Send `X-Platform` and `X-Device-Id` from the Team app (its sign-ins show as the app's).",
    example: TOKENS_EXAMPLE,
    errors: [
      ["INVALID_CREDENTIALS", "Wrong email or password"],
      ["ACCOUNT_SUSPENDED", "The login is suspended"],
      ["TOO_MANY_ATTEMPTS", "8 wrong passwords: wait 15 minutes"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/auth/refresh",
    tag: "Sign-in",
    access: "public",
    summary: "A new access token for the refresh token (which is replaced)",
    body: { refreshToken: "…" },
    description: "Access tokens last 15 minutes, refresh tokens 30 days from the last use. Using an old refresh token again ends the whole sign-in (SESSION_ENDED).",
    example: { accessToken: "…", expiresIn: 900, refreshToken: "…", refreshExpiresAt: "…" },
    errors: [["SESSION_ENDED", "Signed out, expired or reused: sign in again (HTTP 401)"]],
  },
  {
    method: "post",
    path: "/api/v1/auth/logout",
    tag: "Sign-in",
    access: "signedIn",
    summary: "Sign out (this sign-in, or `everywhere`)",
    body: { everywhere: false },
    example: { ok: true },
  },
  {
    method: "post",
    path: "/api/v1/auth/forgot-password",
    tag: "Sign-in",
    access: "public",
    summary: "Email a link to choose a new password",
    body: { email: "ops@sidra.qa" },
    description: "Always `{ ok: true }`. The link (the dashboard's /company/reset-password?token=…) works for 3 days, once.",
    example: { ok: true },
    errors: [["TOO_MANY_ATTEMPTS", "3 links an hour"]],
  },
  {
    method: "post",
    path: "/api/v1/auth/reset-password",
    tag: "Sign-in",
    access: "public",
    summary: "Choose a new password from the emailed link, and sign in",
    body: { token: "…", password: "shine2026" },
    description: "Every other sign-in of the login ends. Answers the tokens and the account.",
    example: TOKENS_EXAMPLE,
    errors: [
      ["BAD_LINK", "Used, replaced or more than 3 days old"],
      ["WEAK_PASSWORD", "8–200 characters with a letter and a number"],
    ],
  },
  // ---------------------------------------------------------------- the account
  {
    method: "get",
    path: "/api/v1/me",
    tag: "Account",
    access: "signedIn",
    summary: "The login, its company, the activation checklist and whether customers can see it",
    description:
      "`checklist`: applied · documents (approved) · agreement (verified) · funded (the activation amount in the wallet) · activated (by Cleany); `ready` when only Cleany's Activate is left; `needed` is what's missing in the wallet. `visible`: published, active and a balance above zero.",
    example: ME_EXAMPLE,
  },
  {
    method: "patch",
    path: "/api/v1/me",
    tag: "Account",
    access: "signedIn",
    summary: "Change my name, mobile number or language",
    body: { name: "Hamad Al Kuwari", phone: "+974 5512 0001", lang: "ar" },
    example: ME_EXAMPLE,
  },
  {
    method: "post",
    path: "/api/v1/me/password",
    tag: "Account",
    access: "signedIn",
    summary: "Change my password (every other sign-in ends)",
    body: { currentPassword: "cleany123", newPassword: "shine2026" },
    example: { ok: true },
    errors: [
      ["WRONG_PASSWORD", "The current password isn't right"],
      ["WEAK_PASSWORD", "8–200 characters with a letter and a number"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/devices/register",
    tag: "Account",
    access: "signedIn",
    summary: "The Team app's install and push token (headers X-Device-Id and X-Platform)",
    body: { fcmToken: "fcm-token-from-firebase…" },
    example: { ok: true },
    errors: [["INVALID_DEVICE_HEADERS", "X-Device-Id or X-Platform missing"]],
  },
  // ---------------------------------------------------------------- notices
  {
    method: "get",
    path: "/api/v1/notices",
    tag: "Notices",
    access: "signedIn",
    summary: "The company's inbox, newest first",
    query: ["limit", "before"],
    example: { notices: [{ id: "…", kind: "transfer_received", title: "Transfer received for checking", body: "QAR 200.00 · FT-26-118233…", data: {}, read: false, createdAt: "…" }], unread: 1, more: false },
  },
  { method: "post", path: "/api/v1/notices/read-all", tag: "Notices", access: "signedIn", summary: "Mark every notice read", example: { unread: 0 } },
  // ---------------------------------------------------------------- health
  { method: "get", path: "/api/v1/health", tag: "Health", access: "public", summary: "Uptime check", example: { status: "ok", database: "ok", databaseMs: 2 } },
];

const ERROR = { $ref: "#/components/schemas/Error" };
const errorList = (list: [string, string][]) => list.map(([code, why]) => `- \`${code}\` — ${why}`).join("\n");
const ACCESS_TEXT: Record<Access, string> = {
  public: "No sign-in.",
  signedIn: "Any login of the company (owner or manager).",
  owner: "**The company's owner only** (a manager gets OWNER_ONLY).",
};

function operation(r: RouteDoc) {
  const usual: [string, string][] = [
    ["VALIDATION_ERROR", "A field is missing or invalid; `message` names it"],
    ...(r.access === "owner" ? ([["OWNER_ONLY", "Not the owner"]] as [string, string][]) : []),
    ...(r.errors ?? []),
  ];
  return {
    tags: [r.tag],
    summary: r.summary,
    description: [ACCESS_TEXT[r.access], r.description].filter(Boolean).join("\n\n"),
    ...(r.access === "public" ? {} : { security: [{ bearerAuth: [] }] }),
    parameters: [
      ...(r.query ?? []).map((name) => ({ name, in: "query", required: false, schema: { type: "string" } })),
      { $ref: "#/components/parameters/AcceptLanguage" },
    ],
    ...(r.body ? { requestBody: { required: true, content: { "application/json": { schema: { type: "object" }, example: r.body } } } } : {}),
    responses: {
      [r.status ?? 200]: {
        description: "OK",
        content: {
          "application/json": {
            schema: { type: "object", properties: { success: { type: "boolean", example: true }, data: {} } },
            ...(r.example ? { example: { success: true, data: r.example } } : {}),
          },
        },
      },
      400: { description: `Failed. Codes:\n\n${errorList(usual)}`, content: { "application/json": { schema: ERROR } } },
      ...(r.access === "public"
        ? {}
        : {
            401: {
              description: errorList([
                ["AUTH_REQUIRED", "No Bearer token"],
                ["TOKEN_EXPIRED", "Refresh it (POST /auth/refresh)"],
                ["TOKEN_INVALID", "Sign in again"],
                ["SESSION_ENDED", "Signed out: sign in again"],
                ["ACCOUNT_SUSPENDED", "The login is suspended"],
              ]),
              content: { "application/json": { schema: ERROR } },
            },
          }),
    },
  };
}

const paths: Record<string, Record<string, object>> = {};
for (const r of ROUTES) (paths[r.path] ??= {})[r.method] = operation(r);

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: `${APP_NAME.en} Companies API`,
    version: "1.0.0",
    description: [
      "The API of the dashboard's company pages (admin.cleany.qa/company) and the Team app: partner companies' logins, and (as the",
      "sections are built) their orders, team, services, profile and wallet. Every answer uses the same envelope:",
      "",
      '- Success: `{ "success": true, "data": … }` (HTTP 200, or 201 when something is made).',
      '- Error: `{ "success": false, "message": "…", "code": "ERROR_CODE" }`: HTTP 400 (GET: 200 with empty `data`), or',
      "  401 for sign-in problems. Branch on `code`; `message` is ready to show, in the `Accept-Language` language.",
      "",
      "**Signing in:** `POST /auth/login` → `accessToken` (15 minutes; send `Authorization: Bearer …`) and `refreshToken`",
      "(30 days from the last use; `POST /auth/refresh` replaces it). A company only ever reaches its own data.",
      "",
      "**The Team app** sends `X-Platform` (android / ios), `X-Device-Id` and `X-App-Version` with every request.",
    ].join("\n"),
  },
  servers: [{ url: "/", description: "This server" }],
  tags: [...new Set(ROUTES.map((r) => r.tag))].map((name) => ({ name })),
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "The `accessToken` from /auth/login, /auth/verify or /auth/refresh" },
    },
    parameters: {
      AcceptLanguage: { name: "Accept-Language", in: "header", required: false, schema: { type: "string", enum: ["en", "ar"], default: "en" } },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["success", "message", "code"],
        properties: { success: { type: "boolean", example: false }, message: { type: "string" }, code: { type: "string" } },
      },
    },
  },
  paths,
};
