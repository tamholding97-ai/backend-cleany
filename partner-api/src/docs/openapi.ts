// OpenAPI 3 description of the Companies API, served at /api/openapi.json and shown by Swagger UI at
// /api/docs. Built from the ROUTES table below: one line per endpoint. Add a line with every new route.

import { APP_NAME } from "@/config/brand";

type Method = "get" | "post" | "put" | "patch" | "delete";
/**
 * Who may call it: "public" (no token), "applicant" (the applicant token from POST /apply/verify: no login),
 * "signedIn" (any login of the company), "owner" (the owner only)
 */
type Access = "public" | "applicant" | "signedIn" | "owner";
interface RouteDoc {
  method: Method;
  path: string;
  tag: string;
  summary: string;
  access: Access;
  description?: string;
  query?: string[];
  body?: object;
  /** A multipart/form-data body: field -> what it is */
  multipart?: Record<string, string>;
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

const APPLICATION_EXAMPLE = {
  ref: "CP-2026-0006",
  status: "draft",
  statusAt: "…",
  stage: 0,
  info: null,
  editable: true,
  canSubmit: true,
  application: {
    legalName: "",
    nameEn: "",
    nameAr: "",
    crNumber: "",
    companyType: null,
    address: "",
    city: "",
    website: "",
    contactName: "",
    contactTitle: "",
    contactPhone: "",
    contactEmail: "hello@company.qa",
    contactQid: "",
    categories: [],
    servicesOther: "",
    areas: [],
    employees: null,
    hours: {},
    emergency: null,
  },
  documents: [{ id: "…", kind: "cr", name: "CR 2026.pdf", mimeType: "application/pdf", sizeBytes: 182044, createdAt: "…", removable: true }],
  gaps: ["legalName", "nameEn", "companyType"],
  request: null,
  declined: null,
  login: null,
};

const ROUTES: RouteDoc[] = [
  // ---------------------------------------------------------------- applying (no login)
  {
    method: "post",
    path: "/api/v1/apply/start",
    tag: "Apply",
    access: "public",
    summary: "Confirm the applicant's email: a 6-digit code is emailed",
    body: { email: "hello@company.qa", lang: "en" },
    description:
      "The website's partner page and the Team app: companies apply without a login, and get their owner's login when Cleany approves them. Answers a `handle` the client keeps in memory: only it can use the code (15 minutes, 5 tries, 5 codes a day). An email that already has a login that signs in gets an email saying so instead of a code (the answer is the same). In development without a mail server the answer also has `devCode`.",
    example: { verify: true, email: "hello@company.qa", handle: "…", expiresInMinutes: 15 },
    errors: [["TOO_MANY_ATTEMPTS", "5 codes today for this email, or too many from this address"]],
  },
  {
    method: "post",
    path: "/api/v1/apply/resend",
    tag: "Apply",
    access: "public",
    summary: "Send a new code for the same request",
    body: { email: "hello@company.qa", handle: "…" },
    description: "Without the matching handle it does nothing (and answers the same).",
    example: { ok: true },
    errors: [["TOO_MANY_ATTEMPTS", "5 codes today"]],
  },
  {
    method: "post",
    path: "/api/v1/apply/verify",
    tag: "Apply",
    access: "public",
    status: 201,
    summary: "The code: the applicant token, and this email's application (a new draft the first time)",
    body: { email: "hello@company.qa", code: "123456", handle: "…" },
    description:
      "The token (24 hours; then a new code) opens the application on the /apply endpoints: `Authorization: Bearer <token>`. The same email opens the same application from any device: to finish it, answer Cleany's questions, apply again after a decline, or ask again for the link to set the password once approved.",
    example: { token: "eyJhbGciOiJIUzI1NiJ9…", expiresIn: 86400, application: "the same as GET /apply/application" },
    errors: [
      ["BAD_CODE", "Wrong code, or the handle doesn't match"],
      ["CODE_EXPIRED", "More than 15 minutes: resend"],
      ["TOO_MANY_ATTEMPTS", "5 wrong codes: start again"],
      ["HAS_LOGIN", "This email has a login that signs in: sign in on the dashboard"],
    ],
  },
  {
    method: "get",
    path: "/api/v1/apply/options",
    tag: "Apply",
    access: "public",
    summary: "What the application form offers: the catalogue's categories and areas, the kit's lists, the documents and their limits",
    example: {
      categories: [{ key: "residential_cleaning", family: "cleaning", nameEn: "Residential Cleaning", nameAr: "تنظيف المنازل" }],
      areas: [{ key: "lusail", nameEn: "Lusail", nameAr: "لوسيل" }],
      companyTypes: [{ key: "wll", en: "W.L.L. (limited liability company)", ar: "ذ.م.م" }],
      cities: [{ key: "doha", en: "Doha", ar: "الدوحة" }],
      employees: [{ key: "11_50", en: "11–50", ar: "11–50" }],
      days: [{ key: "sat_thu", en: "Saturday to Thursday", ar: "من السبت إلى الخميس" }],
      emergency: [{ key: "24_7", en: "Yes, 24/7", ar: "نعم، على مدار الساعة" }],
      documents: [{ kind: "cr", required: false, multiple: false, en: "Commercial Registration certificate", ar: "شهادة السجل التجاري" }],
      upload: { maxMb: 10, maxFiles: 12, types: ["pdf", "jpg", "jpeg", "png", "webp"] },
      team: { email: "partners@cleany.qa", phone: "+974 3133 3973" },
    },
  },
  {
    method: "get",
    path: "/api/v1/apply/application",
    tag: "Apply",
    access: "applicant",
    summary: "The application: where it stands, its fields, documents and what's missing",
    description:
      "`status` is the partner kit's (draft → submitted → under_review / info_required → approved → … → active, or declined), `stage` its 1–10 step. `editable`: before sending it, when Cleany asks for information, or to apply again after a decline. `gaps`: what's missing before sending (required fields; `crNumber` and `contactQid` when given in the wrong form). The CR number, the QID and every document are optional. `request` is Cleany's message while `info_required`; `declined` the reason, when given. `login` once approved: `invited` (the emailed link sets the password: POST /apply/welcome sends it again) or `active` (sign in on the dashboard).",
    example: APPLICATION_EXAMPLE,
  },
  {
    method: "put",
    path: "/api/v1/apply/application",
    tag: "Apply",
    access: "applicant",
    summary: "Save the application as it is filled in (any of its fields; nothing is sent)",
    body: { legalName: "Rawda Technical Services W.L.L.", crNumber: "201987", contactQid: "28763400123", categories: ["ac_maintenance", "plumbing"], areas: ["al_waab"], hours: { days: "sat_thu", from: "07:00", to: "19:00" } },
    description: "The contact email is the email the applicant confirmed: it isn't changed here.",
    example: "the same as GET /apply/application",
    errors: [
      ["APPLICATION_LOCKED", "It is with Cleany's team"],
      ["CATEGORY_NOT_FOUND", "Not one of the catalogue's categories"],
      ["AREA_NOT_FOUND", "Not one of Cleany's areas"],
      ["CR_TAKEN", "Another company applied with this CR number"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/apply/documents",
    tag: "Apply",
    access: "applicant",
    status: 201,
    summary: "Add a document (CR certificate, company profile, licence, other; all optional): PDF, JPG, PNG or WebP, 10 MB, 12 at most",
    multipart: { kind: "cr · profile · license · other", file: "the document (its type is read from its content)" },
    description: "While the application can be changed. The CR certificate and the company profile are one each: a new one replaces the old. Documents are private: Cleany's team opens them.",
    example: { id: "…", kind: "cr", name: "CR 2026.pdf", mimeType: "application/pdf", sizeBytes: 182044, createdAt: "…", removable: true },
    errors: [
      ["APPLICATION_LOCKED", "It is with Cleany's team"],
      ["FILE_NOT_ALLOWED", "Not a PDF or a picture"],
      ["FILE_TOO_LARGE", "Over 10 MB"],
      ["TOO_MANY_FILES", "12 documents already"],
    ],
  },
  {
    method: "delete",
    path: "/api/v1/apply/documents/{id}",
    tag: "Apply",
    access: "applicant",
    summary: "Remove a document (while the application can be changed)",
    example: { id: "…" },
    errors: [
      ["APPLICATION_LOCKED", "It is with Cleany's team"],
      ["DOCUMENT_NOT_FOUND", "No such document"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/apply/submit",
    tag: "Apply",
    access: "applicant",
    summary: "Send the application to Cleany (or send it again after a decline)",
    body: { consent: true },
    example: "the same as GET /apply/application, status submitted",
    errors: [
      ["CONSENT_REQUIRED", "consent isn't true"],
      ["APPLICATION_INCOMPLETE", "Something's missing (see gaps)"],
      ["WRONG_STEP", "It was sent already"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/apply/reply",
    tag: "Apply",
    access: "applicant",
    summary: "Answer Cleany's request for information (with documents uploaded first)",
    body: { message: "Here is our municipality licence.", documentIds: ["…"] },
    example: "the same as GET /apply/application, status under_review",
    errors: [
      ["WRONG_STEP", "Cleany didn't ask for information"],
      ["APPLICATION_INCOMPLETE", "Something's missing (see gaps)"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/apply/welcome",
    tag: "Apply",
    access: "applicant",
    summary: "Approved: email the link to set the owner's password again (the earlier link stops)",
    description: "`sent: false, login: \"active\"` when the password is set already: sign in on the dashboard. 3 an hour. In development without a mail server the answer also has `devLink`.",
    example: { sent: true },
    errors: [
      ["WRONG_STEP", "Not approved"],
      ["TOO_MANY_ATTEMPTS", "3 in the last hour"],
    ],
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
      "Answers the tokens and the account. A company's logins come with Cleany's approval (there is no sign-up: companies apply on /apply) and stop when it is declined. Send `X-Platform` and `X-Device-Id` from the Team app (its sign-ins show as the app's).",
    example: TOKENS_EXAMPLE,
    errors: [
      ["INVALID_CREDENTIALS", "Wrong email or password"],
      ["NOT_APPROVED_YET", "The company's application isn't approved yet"],
      ["COMPANY_DECLINED", "The company was declined: it can apply again on the website"],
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
    path: "/api/v1/auth/confirm-email",
    tag: "Sign-in",
    access: "public",
    summary: "Confirm the company's new contact email, from the link Cleany's team had sent to it (the dashboard's /company/confirm-email?token=…)",
    body: { token: "…" },
    description: "The contact email changes, and so do the company's logins that had the old one (sign in with the new one). The old address is told. Answers `{ email, company, applying }`: `applying` when the company has no login yet (its application is on the website).",
    example: { email: "office@sidra.qa", company: "Sidra Cleaning", applying: false },
    errors: [
      ["BAD_LINK", "Used, replaced, cancelled or more than 3 days old"],
      ["EMAIL_IN_USE", "Another company took this email meanwhile"],
    ],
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
  // ---------------------------------------------------------------- the partner program: the application
  {
    method: "get",
    path: "/api/v1/application/options",
    tag: "Application",
    access: "signedIn",
    summary: "The same as GET /apply/options, for a signed-in company (the labels of what it applied with)",
    example: "the same as GET /apply/options",
  },
  {
    method: "get",
    path: "/api/v1/application",
    tag: "Application",
    access: "signedIn",
    summary: "The company's application as it was sent (read only: a company signs in once it's approved)",
    example: "the same as GET /apply/application, status approved or later",
  },
  {
    method: "get",
    path: "/api/v1/timeline",
    tag: "Application",
    access: "signedIn",
    summary: "The company's timeline: every step of its application, agreement, profile, account and transfers (newest first)",
    example: { events: [{ id: "…", kind: "info_requested", actor: { type: "admin", name: "Cleany" }, message: "Please add your licence.", data: {}, createdAt: "…" }] },
  },
  {
    method: "get",
    path: "/api/v1/files/{id}",
    tag: "Application",
    access: "signedIn",
    summary: "One of the company's private files: a document, its agreement's signature, a transfer slip (the file itself)",
    errors: [["FILE_NOT_FOUND", "No such file of this company"]],
  },
  // ---------------------------------------------------------------- the agreement
  {
    method: "get",
    path: "/api/v1/agreement",
    tag: "Agreement",
    access: "signedIn",
    summary: "The Cleany Partnership Agreement: its terms, the text in English and Arabic with the company's values, and its status",
    description: "`agreement` is null until Cleany sends it. `status`: sent (to sign) · signed (Cleany checks it) · corrections (sign again: see `corrections.note`) · verified (in force). Before signing, `details` hold the application's values to check.",
    example: {
      partnerStatus: "contract_sent",
      agreement: {
        id: "…",
        status: "sent",
        terms: { commissionPct: 15, settlementDays: 14, noticeDays: 30, termMonths: 12, startDate: "2026-11-17" },
        message: "Welcome to Cleany!",
        details: { signatoryName: "Sara Al Mannai", signatoryTitle: "Owner", legalName: "Marjan Cleaning Services W.L.L.", crNumber: "187654", address: "Old Airport Road, Doha", bankName: "", accountName: "", iban: "", swift: "" },
        document: { version: 1, title: { en: "Cleany Partnership Agreement", ar: "اتفاقية شراكة كليني" }, parties: { en: "This agreement is made on…", ar: "…" }, clauses: [{ h: { en: "Purpose", ar: "الغرض" }, p: { en: "…", ar: "…" } }] },
        canSign: true,
      },
      history: [],
    },
  },
  {
    method: "get",
    path: "/api/v1/agreement/pdf",
    tag: "Agreement",
    access: "signedIn",
    summary: "The signed agreement as a PDF (`?id=` for an earlier one): the text in English and Arabic, the details, the signature, the signing record, and Cleany's countersignature once verified",
    description: "A file (application/pdf). The same copy is emailed to the owners when the company signs and when Cleany verifies the agreement.",
    errors: [
      ["AGREEMENT_NOT_SIGNED", "Nothing signed yet"],
      ["PDF_UNAVAILABLE", "The server can't print PDFs right now"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/agreement/sign",
    tag: "Agreement",
    access: "signedIn",
    summary: "Sign the agreement online: the signatory, company and bank details, and the drawn signature",
    body: {
      signatoryName: "Sara Al Mannai",
      signatoryTitle: "Owner",
      legalName: "Marjan Cleaning Services W.L.L.",
      crNumber: "187654",
      address: "Old Airport Road, Building 4, Doha",
      bankName: "Qatar National Bank",
      accountName: "Marjan Cleaning Services W.L.L.",
      iban: "QA78 QNBA 0000 0000 0123 4567 8901 2",
      swift: "QNBAQAQA",
      signature: "data:image/png;base64,iVBORw0KGgo…",
      accept: true,
    },
    description: "What was signed is kept as it was, with a SHA-256 of the text, the details and the signature, who signed, when and from where. Cleany's team then verifies it or asks for corrections.",
    example: "the same as GET /agreement, status signed",
    errors: [
      ["IBAN_INVALID", "Not a Qatari IBAN (29 characters, QA…, a correct checksum)"],
      ["SWIFT_INVALID", "Not 8 or 11 letters and digits"],
      ["SIGNATURE_INVALID", "No signature drawn"],
      ["CONSENT_REQUIRED", "accept isn't true"],
      ["AGREEMENT_NOT_FOUND", "No agreement to sign"],
    ],
  },
  // ---------------------------------------------------------------- the profile
  {
    method: "get",
    path: "/api/v1/profile",
    tag: "Profile",
    access: "signedIn",
    summary: "The company's public profile, what waits for Cleany, and what's missing before it can be sent",
    description:
      "`status`: draft · in_review (sent, never published) · published · changes_in_review. Once published, changes wait in `pending` (fields, and new pictures) while customers see `live`. `gaps`: name, about, logo, categories, services, areas, hours, contact.",
    example: {
      status: "draft",
      editable: true,
      published: false,
      profile: { nameEn: "Marjan Cleaning Services", nameAr: "مرجان لخدمات التنظيف", taglineEn: "", taglineAr: "", aboutEn: "", aboutAr: "", color: null, areas: ["al_wakrah"], hours: { days: "sat_thu", from: "09:00", to: "18:00" }, emergency: "no", website: "" },
      live: null,
      pending: null,
      pictures: { logo: null, cover: null, logoPending: null, coverPending: null },
      contact: { name: "Sara Al Mannai", title: "Owner", phone: "+974 5512 0002", email: "hello@marjan.qa" },
      gaps: ["about", "logo", "services"],
      canSubmit: false,
    },
  },
  {
    method: "put",
    path: "/api/v1/profile",
    tag: "Profile",
    access: "signedIn",
    summary: "Change the profile (once the agreement is verified): a published one's changes wait for Cleany",
    body: { taglineEn: "Spotless homes", aboutEn: "…", aboutAr: "…", color: "#3E7C6B", areas: ["lusail"], hours: { days: "sat_thu", from: "08:00", to: "20:00" }, contactName: "Sara Al Mannai" },
    example: "the same as GET /profile",
    errors: [["PROFILE_NOT_YET", "Before the agreement is verified"]],
  },
  {
    method: "post",
    path: "/api/v1/profile/pictures/{purpose}",
    tag: "Profile",
    access: "signedIn",
    summary: "Upload the logo or the cover (purpose: logo · cover); on a published profile it waits for Cleany",
    multipart: { file: "JPG, PNG or WebP, up to 10 MB" },
    example: "the same as GET /profile",
    errors: [["FILE_NOT_IMAGE", "Not a picture"]],
  },
  {
    method: "delete",
    path: "/api/v1/profile/pictures/{purpose}",
    tag: "Profile",
    access: "signedIn",
    summary: "Drop a picture waiting for Cleany, or remove the picture",
    example: "the same as GET /profile",
    errors: [["LOGO_REQUIRED", "A published profile keeps its logo: replace it"]],
  },
  {
    method: "post",
    path: "/api/v1/profile/submit",
    tag: "Profile",
    access: "signedIn",
    summary: "Send the profile for review (a new one), or a published profile's changes",
    example: "the same as GET /profile",
    errors: [
      ["PROFILE_INCOMPLETE", "Something's missing (see gaps)"],
      ["NOTHING_TO_SEND", "A published profile with no changes"],
      ["ALREADY_SENT", "It is with Cleany's team"],
    ],
  },
  { method: "post", path: "/api/v1/profile/discard", tag: "Profile", access: "signedIn", summary: "Drop a published profile's waiting changes and pictures", example: "the same as GET /profile" },
  {
    method: "post",
    path: "/api/v1/services/{id}/photo",
    tag: "Services & prices",
    access: "signedIn",
    summary: "A service's photo: a partner's waits for Cleany (pendingPhoto), Cleany's own is live at once",
    multipart: { file: "JPG, PNG or WebP, up to 10 MB" },
    example: "the service, as in GET /services",
  },
  { method: "delete", path: "/api/v1/services/{id}/photo", tag: "Services & prices", access: "signedIn", summary: "Drop the photo waiting for Cleany, or remove the photo", example: "the service" },
  // ---------------------------------------------------------------- bank transfers
  {
    method: "get",
    path: "/api/v1/wallets/transfers",
    tag: "Wallets",
    access: "signedIn",
    summary: "Adding funds by bank transfer: Cleany's bank details, the limits, and the company's transfers",
    example: {
      settings: { activationAmount: 500, minDeposit: 100, maxDeposit: 100000, maxPending: 3, methods: ["bank_transfer"], bank: { bank: "…", name: "Cleany Facility Services W.L.L.", iban: "QA…", swift: "…" } },
      canSend: true,
      cantSend: null,
      pending: 1,
      transfers: [{ id: "…", ref: "TX-2026-00014", amount: 200, status: "pending", reference: "FT-26-118233", note: null, reason: null, createdAt: "…", decidedAt: null, slip: { id: "…", name: "slip.pdf" } }],
    },
  },
  {
    method: "post",
    path: "/api/v1/wallets/transfers",
    tag: "Wallets",
    access: "owner",
    status: 201,
    summary: "Send a bank transfer: it waits until Cleany confirms it against the bank account",
    multipart: { amount: "QAR, at least the smallest amount", reference: "the bank's reference (or the slip)", note: "optional", slip: "a photo or PDF of the transfer (or the reference)" },
    example: { transfer: { id: "…", ref: "TX-2026-00031", amount: 500, status: "pending" }, settings: "…", transfers: "…" },
    errors: [
      ["DEPOSITS_NOT_YET", "Before the application is approved"],
      ["BELOW_MINIMUM", "Less than the smallest amount"],
      ["REFERENCE_REQUIRED", "Neither the reference nor the slip"],
      ["TOO_MANY_PENDING", "Three transfers are waiting already"],
      ["COMPANY_SUSPENDED", "The company is suspended"],
    ],
  },
  // ---------------------------------------------------------------- colleagues
  {
    method: "get",
    path: "/api/v1/users",
    tag: "Users",
    access: "owner",
    summary: "The company's logins",
    example: { users: [{ id: "…", email: "desk@sidra.qa", name: "Reem Haddad", role: "manager", status: "active", lastActiveAt: "…", invitedBy: "Hamad Al Kuwari", you: false }] },
  },
  {
    method: "post",
    path: "/api/v1/users",
    tag: "Users",
    access: "owner",
    status: 201,
    summary: "Invite a colleague by email, as owner or manager (the link works 7 days, once)",
    body: { email: "desk@company.qa", name: "Reem Haddad", role: "manager" },
    example: { user: { id: "…", email: "desk@company.qa", status: "invited" } },
    errors: [["EMAIL_TAKEN", "This email already has a company login"]],
  },
  {
    method: "patch",
    path: "/api/v1/users/{id}",
    tag: "Users",
    access: "owner",
    summary: "Change a colleague's role, or suspend / reactivate them (suspending signs them out)",
    body: { role: "owner", status: "active" },
    example: { user: "…" },
    errors: [
      ["NOT_YOURSELF", "Your own login"],
      ["LAST_OWNER", "The company would have no active owner"],
    ],
  },
  { method: "delete", path: "/api/v1/users/{id}", tag: "Users", access: "owner", summary: "Remove a colleague's login (or withdraw an invitation)", example: { id: "…" }, errors: [["LAST_OWNER", "The company would have no active owner"]] },
  { method: "post", path: "/api/v1/users/{id}/resend", tag: "Users", access: "owner", summary: "Send the invitation again (the earlier link stops working)", example: { user: "…" }, errors: [["NOT_INVITED", "Already accepted"]] },
  {
    method: "get",
    path: "/api/v1/auth/invite",
    tag: "Users",
    access: "public",
    summary: "An invitation, or the owner's welcome after Cleany's approval, before it is accepted (?token=)",
    description: "`welcome: true`: the company's first login, made when Cleany approved it (no one invited it).",
    query: ["token"],
    example: { email: "desk@company.qa", name: "Reem Haddad", role: "manager", company: { ref: "CP-2026-0001", nameEn: "Sidra Cleaning Services", nameAr: "سدرة لخدمات التنظيف" }, invitedBy: "Hamad Al Kuwari", welcome: false },
    errors: [["BAD_LINK", "Used, replaced or out of date"]],
  },
  {
    method: "post",
    path: "/api/v1/auth/accept-invite",
    tag: "Users",
    access: "public",
    summary: "Accept an invitation (or the owner's welcome): the name and password, then signed in",
    body: { token: "…", name: "Reem Haddad", password: "desk2026x" },
    example: TOKENS_EXAMPLE,
    errors: [
      ["BAD_LINK", "Used, replaced or out of date"],
      ["WEAK_PASSWORD", "8–200 characters with a letter and a number"],
    ],
  },
  // ---------------------------------------------------------------- health
  { method: "get", path: "/api/v1/health", tag: "Health", access: "public", summary: "Uptime check", example: { status: "ok", database: "ok", databaseMs: 2 } },
];

const ERROR = { $ref: "#/components/schemas/Error" };
const errorList = (list: [string, string][]) => list.map(([code, why]) => `- \`${code}\` — ${why}`).join("\n");
const ACCESS_TEXT: Record<Access, string> = {
  public: "No sign-in.",
  applicant: "The applicant token (POST /apply/verify): `Authorization: Bearer …`. No login.",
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
    ...(r.multipart
      ? {
          requestBody: {
            required: true,
            content: {
              "multipart/form-data": {
                schema: {
                  type: "object",
                  properties: Object.fromEntries(
                    Object.entries(r.multipart).map(([k, why]) => [k, /file|slip/.test(k) ? { type: "string", format: "binary", description: why } : { type: "string", description: why }]),
                  ),
                },
              },
            },
          },
        }
      : {}),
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
      "The API of the dashboard's company pages (admin.cleany.qa/company), the website's partner page and the Team app: partner companies'",
      "applications to the partner program, their logins, the agreement signed online, the profile, services and prices, wallets and bank transfers, colleagues, and",
      "(as the sections are built) their orders and team. Every answer uses the same envelope:",
      "",
      '- Success: `{ "success": true, "data": … }` (HTTP 200, or 201 when something is made).',
      '- Error: `{ "success": false, "message": "…", "code": "ERROR_CODE" }`: HTTP 400 (GET: 200 with empty `data`), or',
      "  401 for sign-in problems. Branch on `code`; `message` is ready to show, in the `Accept-Language` language.",
      "",
      "**Applying:** companies apply without a login (the website's partner page, the Team app): `POST /apply/start` emails a code,",
      "`POST /apply/verify` answers the applicant token for the /apply endpoints. The company's first login comes with Cleany's approval",
      "(an emailed link to set the owner's password: `POST /auth/accept-invite`).",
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
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "The `accessToken` from /auth/login or /auth/refresh; on /apply, the applicant `token` from /apply/verify" },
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
