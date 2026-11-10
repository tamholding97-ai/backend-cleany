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
  liveServices: 3,
  openCategories: 2,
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
  // ---------------------------------------------------------------- services & prices
  {
    method: "get",
    path: "/api/v1/services",
    tag: "Services & prices",
    access: "signedIn",
    summary: "The company's categories, each with its wallet and the catalogue's services, and the company's own service and price for each",
    description:
      "A category is `open` while its wallet holds money (Cleany's own company: always): only then do its services show in the app (`live`), and only then can they be changed. `service` is null for a catalogue service the company doesn't offer. `priceTypes`: the ways the service can be priced (the booking form estimates only `pricing: estimate` services, which can be hourly or fixed).",
    example: {
      company: { kind: "partner", materialsPerHour: 12 },
      categories: [
        {
          key: "residential_cleaning",
          family: "cleaning",
          nameEn: "Residential Cleaning",
          nameAr: "تنظيف المنازل",
          isActive: true,
          balance: 423,
          open: true,
          types: [
            {
              key: "res_regular",
              nameEn: "Regular home cleaning",
              pricing: "estimate",
              priceTypes: ["hourly", "fixed", "from", "quote"],
              minHours: 2,
              isActive: true,
              service: { id: "…", priceType: "hourly", price: 37, minHours: 2, isActive: true, reviewStatus: "approved", pendingChanges: null, reviewNote: null, live: true },
            },
          ],
        },
      ],
    },
  },
  {
    method: "post",
    path: "/api/v1/services",
    tag: "Services & prices",
    access: "signedIn",
    status: 201,
    summary: "Offer a catalogue service, at your price: it waits for Cleany's approval",
    body: { typeKey: "res_postfinish", priceType: "hourly", price: 58, minHours: 4, nameEn: "After-finishing cleaning", isActive: true },
    description: "Name and description default to the catalogue's. `price` (QAR, 1–100,000) for hourly, fixed and from; `minHours` (0.5–12) for hourly and fixed. Cleany's own company needs no approval.",
    example: { id: "…", typeKey: "res_postfinish", priceType: "hourly", price: 58, reviewStatus: "pending", live: false },
    errors: [
      ["SERVICE_TYPE_NOT_FOUND", "Not in the catalogue (or switched off)"],
      ["CATEGORY_NOT_YOURS", "The company doesn't work in its category"],
      ["CATEGORY_CLOSED", "The category's wallet is empty: move money to it first"],
      ["SERVICE_EXISTS", "The company already offers it"],
      ["PRICE_TYPE_NOT_AVAILABLE", "Hourly or fixed for a service priced by quotation"],
      ["PRICE_REQUIRED", "No price for hourly, fixed or from"],
      ["PRICE_RANGE", "Outside QAR 1–100,000, or more than 2 decimals"],
      ["MIN_HOURS_RANGE", "Outside 0.5–12, or not in quarter hours"],
    ],
  },
  {
    method: "patch",
    path: "/api/v1/services/{id}",
    tag: "Services & prices",
    access: "signedIn",
    summary: "Change a service: price and on/off go live at once; a new name or description waits for Cleany",
    body: { price: 38.5, isActive: true, nameEn: "Weekly home cleaning" },
    description:
      "On a live service the new name or description waits in `pendingChanges` while customers keep the current text (sending the current text again drops it). A service waiting or turned down changes as it is and is sent (again) to Cleany.",
    example: { id: "…", price: 38.5, nameEn: "Regular home cleaning", pendingChanges: { nameEn: "Weekly home cleaning" }, submittedAt: "…", live: true },
    errors: [
      ["SERVICE_NOT_FOUND", "Not one of the company's services"],
      ["CATEGORY_CLOSED", "The category's wallet is empty: a closed category is read-only"],
      ["PRICE_TYPE_NOT_AVAILABLE", "Hourly or fixed for a service priced by quotation"],
      ["PRICE_REQUIRED", "No price for hourly, fixed or from"],
      ["PRICE_RANGE", "Outside QAR 1–100,000"],
      ["MIN_HOURS_RANGE", "Outside 0.5–12"],
    ],
  },
  {
    method: "delete",
    path: "/api/v1/services/{id}",
    tag: "Services & prices",
    access: "signedIn",
    summary: "Stop offering a service (kept for past orders)",
    example: { id: "…" },
    errors: [
      ["SERVICE_NOT_FOUND", "Not one of the company's services"],
      ["CATEGORY_CLOSED", "The category's wallet is empty"],
    ],
  },
  {
    method: "put",
    path: "/api/v1/services/materials",
    tag: "Services & prices",
    access: "signedIn",
    summary: "The company's price for cleaning materials, per worker-hour (when it brings them)",
    body: { materialsPerHour: 12 },
    example: { materialsPerHour: 12 },
  },
  // ---------------------------------------------------------------- wallets
  {
    method: "get",
    path: "/api/v1/wallets",
    tag: "Wallets",
    access: "signedIn",
    summary: "The main wallet and one per category, with what each holds",
    description: "Money arrives in the main wallet; a category is open while its wallet holds money, and each order's fee comes from it. `needed: false` for Cleany's own company.",
    example: {
      needed: true,
      total: 814.42,
      main: { balance: 150 },
      categories: [{ key: "office_cleaning", nameEn: "Office Cleaning", nameAr: "تنظيف المكاتب", isActive: true, yours: true, balance: 0, open: false }],
      pendingDeposits: { count: 1, amount: 200 },
      canMove: true,
    },
  },
  {
    method: "post",
    path: "/api/v1/wallets/move",
    tag: "Wallets",
    access: "owner",
    summary: "Move money between the main wallet and a category (or between two categories)",
    body: { from: "main", to: "office_cleaning", amount: 25, note: "Opening office cleaning" },
    description: "Two rows in the ledger (out of one wallet, into the other) with the same move id. Only the money already in the wallet can move (bank transfers waiting for Cleany can't).",
    example: { move: { id: "…", amount: 25, from: "main", to: "office_cleaning", refs: ["TX-2026-00020", "TX-2026-00021"] }, wallets: "the same as GET /wallets" },
    errors: [
      ["NOT_ENOUGH_MONEY", "The wallet it comes from holds less"],
      ["CATEGORY_NOT_YOURS", "Money can only go to the company's own categories"],
      ["CATEGORY_NOT_FOUND", "No such category"],
      ["WALLET_NOT_NEEDED", "Cleany's own company has no wallets"],
    ],
  },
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
      "sections are built) their orders, team, services and prices, profile and wallets. Every answer uses the same envelope:",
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
