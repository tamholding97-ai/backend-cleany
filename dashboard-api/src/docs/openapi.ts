// OpenAPI 3 description of the Dashboard API, served at /api/openapi.json and shown by Swagger UI at
// /api/docs. Built from the ROUTES table below: one line per endpoint. Add a line with every new route.

import { APP_NAME } from "@/config/brand";

type Method = "get" | "post" | "put" | "patch" | "delete";
/**
 * Who may call it: "public" (no token), "signedIn" (any admin), "superAdmin", or a permission key
 * (the super admin has every permission).
 */
type Access = "public" | "signedIn" | "superAdmin" | (string & {});
interface RouteDoc {
  method: Method;
  path: string;
  tag: string;
  summary: string;
  access: Access;
  description?: string;
  /** Query parameters (all optional strings unless the description says otherwise) */
  query?: string[];
  /** An example JSON body */
  body?: object;
  /** multipart/form-data fields instead of JSON */
  form?: string[];
  /** ?format=csv answers a CSV file instead of JSON */
  csv?: boolean;
  /** The answer is always a file of this type (or one of these), not JSON */
  download?: string | string[];
  /** An example of `data` in the answer */
  example?: unknown;
  /** Error codes beyond the usual ones */
  errors?: [string, string][];
}

const PAGE = ["page", "pageSize"];

const ROUTES: RouteDoc[] = [
  // ---------------------------------------------------------------- auth
  {
    method: "post",
    path: "/api/v1/auth/login",
    tag: "Auth",
    access: "public",
    summary: "Sign in",
    body: { email: "owner@example.com", password: "Secret123!" },
    description:
      "Answers `{ accessToken, expiresIn, user }`. With two-step verification on, it answers `{ twoFactorRequired: true, challengeToken }` instead: send the code to /auth/2fa/verify.",
    errors: [
      ["INVALID_CREDENTIALS", "Wrong email or password"],
      ["ACCOUNT_SUSPENDED", "The admin is suspended"],
      ["TOO_MANY_ATTEMPTS", "Wait a few minutes"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/auth/2fa/verify",
    tag: "Auth",
    access: "public",
    summary: "Sign in, step 2: the authenticator code (or a backup code)",
    body: { challengeToken: "eyJ…", code: "123456" },
    errors: [
      ["TWO_FACTOR_CODE_INVALID", "Wrong code"],
      ["TWO_FACTOR_CHALLENGE_EXPIRED", "More than 5 minutes: sign in again"],
      ["TWO_FACTOR_LOCKED", "5 wrong codes: wait 15 minutes"],
    ],
  },
  {
    method: "get",
    path: "/api/v1/auth/me",
    tag: "Auth",
    access: "signedIn",
    summary: "The signed-in admin, their role and permission keys",
    description:
      "`twoFactorSetupRequired: true` (everyone must use two-step verification and this admin hasn't set it up): only /auth/me, /auth/2fa/setup, /auth/2fa/enable and /auth/change-password answer until they do.",
  },
  {
    method: "post",
    path: "/api/v1/auth/change-password",
    tag: "Auth",
    access: "signedIn",
    summary: "Change my password",
    body: { currentPassword: "Old123!x", newPassword: "New456!y" },
  },
  {
    method: "post",
    path: "/api/v1/auth/forgot-password",
    tag: "Auth",
    access: "public",
    summary: "Email a reset link (always answers { sent: true })",
    body: { email: "owner@example.com" },
  },
  {
    method: "post",
    path: "/api/v1/auth/reset-password",
    tag: "Auth",
    access: "public",
    summary: "Set a new password with the link's token",
    body: { token: "…", newPassword: "New456!y" },
  },
  {
    method: "post",
    path: "/api/v1/auth/accept-invite",
    tag: "Auth",
    access: "public",
    summary: "An invited admin sets their password",
    body: { token: "…", newPassword: "New456!y" },
  },
  {
    method: "post",
    path: "/api/v1/auth/2fa/setup",
    tag: "Two-step verification",
    access: "signedIn",
    summary: "A new secret for the authenticator app (not on until /enable)",
    example: { secret: "JBSWY3DP…", otpauthUri: "otpauth://totp/…" },
  },
  {
    method: "post",
    path: "/api/v1/auth/2fa/enable",
    tag: "Two-step verification",
    access: "signedIn",
    summary:
      "Turn it on with the first code; answers 10 backup codes, shown once",
    body: { code: "123456" },
  },
  {
    method: "post",
    path: "/api/v1/auth/2fa/disable",
    tag: "Two-step verification",
    access: "signedIn",
    summary: "Turn it off (password)",
    body: { password: "Secret123!" },
  },
  {
    method: "post",
    path: "/api/v1/auth/2fa/backup-codes",
    tag: "Two-step verification",
    access: "signedIn",
    summary: "New backup codes (the old ones stop working)",
    body: { password: "Secret123!" },
  },

  // ---------------------------------------------------------------- overview
  {
    method: "get",
    path: "/api/v1/dashboard/overview",
    tag: "Overview",
    access: "signedIn",
    summary: "The Overview page: counts, sign-ups for 30 days, recent changes",
  },
  {
    method: "get",
    path: "/api/v1/health",
    tag: "Overview",
    access: "public",
    summary: "For uptime checks: the API and its database",
    example: { status: "ok", database: "ok" },
  },

  // ---------------------------------------------------------------- members
  {
    method: "get",
    path: "/api/v1/members",
    tag: "Members",
    access: "members.view",
    summary: "App users, filtered and sorted",
    csv: true,
    query: [
      ...PAGE,
      "search",
      "status",
      "source",
      "segment",
      "dateFrom",
      "dateTo",
      "sortBy",
      "sortDir",
    ],
  },
  {
    method: "get",
    path: "/api/v1/members/segments",
    tag: "Members",
    access: "members.view",
    summary: "How many members are in each group (inactive, new)",
  },
  {
    method: "get",
    path: "/api/v1/members/{id}",
    tag: "Members",
    access: "members.view",
    summary: "One member",
  },
  {
    method: "put",
    path: "/api/v1/members/{id}",
    tag: "Members",
    access: "members.manage",
    summary: "Edit a member's name, email and mobile number",
    body: {
      name: "Mona Saeed",
      email: "mona@example.com",
      phone: "+15551234567",
    },
  },
  {
    method: "patch",
    path: "/api/v1/members/{id}",
    tag: "Members",
    access: "members.manage",
    summary: "Change the status (suspend / deactivate signs them out)",
    body: { status: "suspended" },
  },
  {
    method: "get",
    path: "/api/v1/members/{id}/profile",
    tag: "Members",
    access: "members.view",
    summary: "The member page: details, terms accepted, counts",
  },
  {
    method: "get",
    path: "/api/v1/members/{id}/history/{section}",
    tag: "Members",
    access: "members.view",
    summary:
      "One history list: signIns, devices, sessions, notifications, feedback, activity, legal",
    query: PAGE,
  },
  {
    method: "post",
    path: "/api/v1/members/{id}/two-factor/disable",
    tag: "Members",
    access: "members.manage",
    summary: "Turn off a member's two-step verification (lost phone)",
  },

  // ---------------------------------------------------------------- feedback
  {
    method: "get",
    path: "/api/v1/feedback",
    tag: "Feedback",
    access: "feedback.manage",
    summary: "Feedback from the app",
    csv: true,
    query: [...PAGE, "view", "type", "platform", "search"],
  },
  {
    method: "patch",
    path: "/api/v1/feedback/{id}",
    tag: "Feedback",
    access: "feedback.manage",
    summary: "Mark one reviewed (or not)",
    body: { reviewed: true },
  },
  {
    method: "post",
    path: "/api/v1/feedback/review",
    tag: "Feedback",
    access: "feedback.manage",
    summary: "Mark several reviewed",
    body: { ids: ["…"], reviewed: true },
  },

  // ---------------------------------------------------------------- notifications
  {
    method: "get",
    path: "/api/v1/notifications",
    tag: "Notifications",
    access: "notifications.send",
    summary: "Messages sent from the dashboard, newest first",
    query: PAGE,
  },
  {
    method: "post",
    path: "/api/v1/notifications",
    tag: "Notifications",
    access: "notifications.send",
    summary: "Send a message (push, inbox and email copy)",
    body: {
      titleEn: "Hello",
      titleAr: "مرحبًا",
      bodyEn: "News…",
      bodyAr: "أخبار…",
      type: "announcements",
      audience: "all",
    },
    description:
      "`audience`: all | member (with `memberId`) | segment (with `segment`). Members who turned push off for the type get it in the bell only. The account's and Cleany's own types (bookings, shop, support) can't be sent as.",
    errors: [
      ["NOTIFICATION_TYPE_NOT_SENDABLE", "Account, bookings, shop and support aren't for messages"],
      ["NOTIFICATION_TYPE_INACTIVE", "The type is switched off"],
    ],
  },
  {
    method: "get",
    path: "/api/v1/notifications/{id}",
    tag: "Notifications",
    access: "notifications.send",
    summary: "One message with its delivery results",
  },
  {
    method: "get",
    path: "/api/v1/notifications/audience",
    tag: "Notifications",
    access: "notifications.send",
    summary: "How many members a message would reach",
    query: ["type", "audience", "memberId", "segment"],
  },
  {
    method: "post",
    path: "/api/v1/notifications/test",
    tag: "Notifications",
    access: "notifications.send",
    summary: "A test push to one member's phones",
    body: { memberId: "…" },
  },
  {
    method: "get",
    path: "/api/v1/notifications/types",
    tag: "Notifications",
    access: "notifications.settings",
    summary: "The notification types (switches in the app); `alwaysOn`: Cleany's own (bookings, shop orders, support), can't be switched off",
  },
  {
    method: "patch",
    path: "/api/v1/notifications/types/{key}",
    tag: "Notifications",
    access: "notifications.settings",
    summary: "Change a type",
    body: { isActive: true, defaultOn: true },
    errors: [
      ["NOTIFICATION_TYPE_NOT_FOUND", "No such type"],
      ["NOTIFICATION_TYPE_ALWAYS_ON", "Bookings, shop orders and support can't be switched off"],
    ],
  },

  // ---------------------------------------------------------------- content
  {
    method: "get",
    path: "/api/v1/support/articles",
    tag: "Help & Support",
    access: "support.manage",
    summary: "The Help & Support questions, in the app's order",
  },
  {
    method: "post",
    path: "/api/v1/support/articles",
    tag: "Help & Support",
    access: "support.manage",
    summary: "Add a question",
    body: {
      questionEn: "…",
      questionAr: "…",
      answerEn: "…",
      answerAr: "…",
      category: "bookings",
      isActive: true,
    },
    description: "`category`: the app's FAQ tab: bookings · payments · account · shop · partners · general (the default).",
  },
  {
    method: "patch",
    path: "/api/v1/support/articles/{id}",
    tag: "Help & Support",
    access: "support.manage",
    summary: "Edit a question",
    body: { isActive: false },
  },
  {
    method: "delete",
    path: "/api/v1/support/articles/{id}",
    tag: "Help & Support",
    access: "support.manage",
    summary: "Delete a question (kept in the database)",
  },
  {
    method: "put",
    path: "/api/v1/support/articles/order",
    tag: "Help & Support",
    access: "support.manage",
    summary: "Reorder the questions",
    body: { ids: ["…", "…"] },
  },
  {
    method: "get",
    path: "/api/v1/support/contact",
    tag: "Help & Support",
    access: "support.manage",
    summary: "The Contact Support screen",
  },
  {
    method: "put",
    path: "/api/v1/support/contact",
    tag: "Help & Support",
    access: "support.manage",
    summary: "Edit the Contact Support screen",
    body: {
      email: "support@cleany.qa",
      titleEn: "…",
      titleAr: "…",
      textEn: "…",
      textAr: "…",
      tipsEn: [],
      tipsAr: [],
      phone: "+974 4000 0000",
      whatsapp: "+974 5000 0000",
      addressEn: "…",
      addressAr: "…",
      hoursEn: "Saturday to Thursday, 8 am to 8 pm",
      hoursAr: "…",
    },
    description: "`phone`, `whatsapp`, `addressEn/Ar`, `hoursEn/Ar`: empty means the app doesn't show it.",
  },
  {
    method: "get",
    path: "/api/v1/legal",
    tag: "Legal pages",
    access: "support.manage",
    summary:
      "Terms of use, Privacy policy and Partner terms: the current version and every version",
    description: "`partner_terms`: what a company accepts before sending its application on the website (never shown in the app); its `accepted` counts the companies that sent their application with that version.",
  },
  {
    method: "post",
    path: "/api/v1/legal/{kind}",
    tag: "Legal pages",
    access: "support.manage",
    summary: "Publish a new version (terms | privacy | partner_terms)",
    body: {
      titleEn: "Terms of use",
      titleAr: "شروط الاستخدام",
      bodyEn: "…",
      bodyAr: "…",
      requiresAcceptance: true,
      changesEn: "We now explain how long we keep booking photos.",
      changesAr: "…",
    },
    description:
      "`requiresAcceptance`: members who accepted an older version are asked to accept this one in the app, with `changesEn/Ar` (what changed, up to 1000 characters).",
  },
  {
    method: "get",
    path: "/api/v1/legal/{kind}/{version}",
    tag: "Legal pages",
    access: "support.manage",
    summary: "One version, in full",
  },
  {
    method: "post",
    path: "/api/v1/attachments",
    tag: "Pictures",
    access: "signedIn",
    summary: "Upload a picture (WebP, three sizes)",
    form: ["file", "ownerType", "ownerId", "purpose"],
    description:
      "The owner types and their permissions are in modules/attachments/owners.ts: `member` (photo), `service_category` (photo, catalogue.manage), `company_service` (photo, catalogue.manage), `service_family` (photo, catalogue.manage: a service family's photo, C108).",
  },
  {
    method: "delete",
    path: "/api/v1/attachments/{id}",
    tag: "Pictures",
    access: "signedIn",
    summary: "Remove a picture (kept on the server)",
  },

  // ---------------------------------------------------------------- services & pricing
  {
    method: "get",
    path: "/api/v1/catalogue",
    tag: "Services & pricing",
    access: "catalogue.view",
    summary: "The catalogue: categories (photo, tint, on/off, order) and their services with how long each job takes",
    description:
      "No prices: each company sets its own (Cleany's in /cleany-services). The time model: worker-hours = base + per room + per bathroom, or size ÷ m² per worker-hour when larger; never less than the minimum hours. `providers`: Cleany's live services and the partner companies showing in the category.",
    example: {
      categories: [
        {
          key: "residential_cleaning",
          family: "cleaning",
          nameEn: "Residential Cleaning",
          icon: "home",
          tint: "#b38446",
          photo: { url: "…/large.webp", urls: { small: "…", medium: "…", large: "…" } },
          photoPosition: "50% 40%",
          pricing: "estimate",
          isActive: true,
          providers: { cleanyServices: 3, companies: 2 },
          types: [{ key: "res_regular", nameEn: "Regular home cleaning", pricing: "estimate", minHours: 2, baseHours: 1, roomHours: 0.75, bathHours: 0.5, sqmPerHour: 45, isActive: true, offeredBy: 3 }],
        },
      ],
      families: [{ id: "…", key: "cleaning", nameEn: "Cleaning", nameAr: "التنظيف", pricing: "estimate", subtitleEn: "Homes, offices and deep cleans", subtitleAr: "…", photo: null, updatedAt: "2026-11-26T09:00:00.000Z" }],
    },
  },
  {
    method: "patch",
    path: "/api/v1/catalogue/families/{key}",
    tag: "Services & pricing",
    access: "catalogue.manage",
    summary: "Change a service family's subtitle (English, Arabic; up to 120 characters each, empty: none) (C108)",
    body: { subtitleEn: "Homes, offices and deep cleans", subtitleAr: "المنازل والمكاتب والتنظيف العميق" },
    description: "The family's names and pricing come from the booking kit and don't change here. Its photo: POST /api/v1/attachments with ownerType service_family, ownerId the family's id, purpose photo. The app shows both in GET /catalog's `families`.",
    errors: [["FAMILY_NOT_FOUND", "No such service family"]],
  },
  {
    method: "patch",
    path: "/api/v1/catalogue/categories/{key}",
    tag: "Services & pricing",
    access: "catalogue.manage",
    summary: "Change a category: names, descriptions, icon, tint, photo position, on/off, \"Good to know\" tips and search words",
    body: { tint: "#b38446", photoPosition: "50% 40%", isActive: true, tipsEn: ["Clear the floors before the team arrives."], tipsAr: ["…"], keywordsEn: ["maid", "home"], keywordsAr: ["خادمة"] },
    description: "`tipsEn/Ar`: up to 8 lines of 200 characters (the booking form's \"Good to know\"); `keywordsEn/Ar`: up to 30 search words of 40 characters.",
    errors: [
      ["CATEGORY_NOT_FOUND", "No such category"],
      ["CATEGORY_LAST", "At least one category stays on"],
    ],
  },
  { method: "put", path: "/api/v1/catalogue/categories/order", tag: "Services & pricing", access: "catalogue.manage", summary: "Put the categories in a new order (the app's Home follows it)", body: { keys: ["residential_cleaning", "deep_cleaning", "…"] } },
  {
    method: "post",
    path: "/api/v1/catalogue/categories/{key}/types",
    tag: "Services & pricing",
    access: "catalogue.manage",
    summary: "Add a service to a category (on, last in its category)",
    body: { nameEn: "Balcony cleaning", nameAr: "تنظيف الشرفات", pricing: "estimate", minHours: 1, baseHours: 1, roomHours: 0, bathHours: 0, sqmPerHour: 0 },
    errors: [
      ["ESTIMATE_CLEANING_ONLY", "Only cleaning services can be estimated"],
      ["TIME_MODEL_REQUIRED", "An estimated service needs its minimum hours and some hours"],
    ],
  },
  { method: "put", path: "/api/v1/catalogue/categories/{key}/types/order", tag: "Services & pricing", access: "catalogue.manage", summary: "Put a category's services in a new order", body: { keys: ["res_regular", "res_move", "res_postfinish"] } },
  {
    method: "patch",
    path: "/api/v1/catalogue/types/{key}",
    tag: "Services & pricing",
    access: "catalogue.manage",
    summary: "Change a service: names, icon, estimate or quotation, the time model, on/off, and how the app shows it",
    body: { minHours: 2, baseHours: 1, roomHours: 0.75, bathHours: 0.5, sqmPerHour: 45, summaryEn: "Weekly or one-off", includedEn: ["Dusting", "Floors"], excludedEn: ["Inside the oven"], teamSize: null, audience: "home", defaultHours: 2, isFeatured: true },
    description:
      "The app's fields: `summaryEn/Ar` (200 characters), `includedEn/Ar` and `excludedEn/Ar` (up to 12 lines of 120), `teamSize` (1–5; null: from the hours), `audience` (home · business · both), `defaultHours` (1–8; null: the minimum), `isFeatured` (Home's featured list). Its photo: POST /api/v1/attachments with ownerType service_type, purpose photo.",
    errors: [
      ["SERVICE_TYPE_NOT_FOUND", "No such service"],
      ["ESTIMATE_CLEANING_ONLY", "Only cleaning services can be estimated"],
      ["TIME_MODEL_REQUIRED", "An estimated service needs its minimum hours and some hours"],
    ],
  },
  { method: "get", path: "/api/v1/catalogue/areas", tag: "Services & pricing", access: "catalogue.view", summary: "The areas customers book in, with the Qatar zones each covers and its map outline (GeoJSON, [longitude, latitude])", example: { areas: [{ id: "…", key: "al_sadd", nameEn: "Al Sadd", nameAr: "السد", isActive: true, sortOrder: 10, zones: [38, 39], boundary: null }] } },
  { method: "post", path: "/api/v1/catalogue/areas", tag: "Services & pricing", access: "catalogue.manage", summary: "Add an area (`zones` and `boundary` optional)", body: { nameEn: "Al Wakrah", nameAr: "الوكرة", zones: [90, 91] } },
  { method: "patch", path: "/api/v1/catalogue/areas/{key}", tag: "Services & pricing", access: "catalogue.manage", summary: "Rename an area, switch it off, or set its zones and map outline (`boundary`: a GeoJSON Polygon or MultiPolygon in Qatar, [longitude, latitude], or its text; a Feature or a one-feature collection works too; null removes it)", body: { zones: [38, 39], boundary: { type: "Polygon", coordinates: [[[51.48, 25.27], [51.51, 25.27], [51.51, 25.3], [51.48, 25.3], [51.48, 25.27]]] } }, errors: [["AREA_NOT_FOUND", "No such area"], ["AREA_LAST", "At least one area stays on"], ["VALIDATION_ERROR", "Not a Polygon or MultiPolygon in Qatar (`message` says why)"]] },
  { method: "put", path: "/api/v1/catalogue/areas/order", tag: "Services & pricing", access: "catalogue.manage", summary: "Put the areas in a new order", body: { keys: ["doha", "lusail", "…"] } },
  {
    method: "get",
    path: "/api/v1/catalogue/closed-days",
    tag: "Services & pricing",
    access: "catalogue.view",
    summary: "Days nobody can book (public holidays), from a month ago on",
    example: { closedDays: [{ id: "…", day: "2026-12-18", nameEn: "National Day", nameAr: "اليوم الوطني" }] },
  },
  {
    method: "post",
    path: "/api/v1/catalogue/closed-days",
    tag: "Services & pricing",
    access: "catalogue.manage",
    summary: "Close a day for every company",
    body: { day: "2026-12-18", nameEn: "National Day", nameAr: "اليوم الوطني" },
    example: { closedDay: { id: "…", day: "2026-12-18", nameEn: "National Day", nameAr: "اليوم الوطني" }, closedDays: ["…"] },
    errors: [
      ["DAY_PAST", "Today or a later day"],
      ["DAY_TAKEN", "That day is already closed"],
    ],
  },
  { method: "put", path: "/api/v1/catalogue/closed-days/{id}", tag: "Services & pricing", access: "catalogue.manage", summary: "Change a closed day", body: { day: "2026-12-18", nameEn: "National Day", nameAr: "اليوم الوطني" }, errors: [["CLOSED_DAY_NOT_FOUND", "No such closed day"], ["DAY_PAST", "Today or a later day"], ["DAY_TAKEN", "That day is already closed"]] },
  { method: "delete", path: "/api/v1/catalogue/closed-days/{id}", tag: "Services & pricing", access: "catalogue.manage", summary: "Open a closed day again", errors: [["CLOSED_DAY_NOT_FOUND", "No such closed day"]] },
  {
    method: "get",
    path: "/api/v1/catalogue/hours",
    tag: "Services & pricing",
    access: "catalogue.view",
    summary: "Service hours per day, the times of day, how early and how far ahead customers can book",
    example: { hours: { sat: ["08:00", "20:00"], fri: ["13:00", "20:00"] }, windows: [{ k: "morning", from: "08:00", to: "12:00" }], leadMinutes: 120, daysAhead: 30 },
  },
  { method: "put", path: "/api/v1/catalogue/hours", tag: "Services & pricing", access: "catalogue.manage", summary: "Save the hours (a day as null is closed)", body: { hours: { sat: ["08:00", "20:00"], fri: null }, windows: [{ k: "morning", from: "08:00", to: "12:00" }], leadMinutes: 120, daysAhead: 30 }, errors: [["HOURS_ALL_CLOSED", "Open at least one day"]] },
  {
    method: "get",
    path: "/api/v1/catalogue/booking-rules",
    tag: "Services & pricing",
    access: "catalogue.view",
    summary: "The booking form's rules: services per visit, hours, rounding, VAT, team sizes, a new company's materials price",
    example: { maxTypes: 4, maxTypeHours: 8, maxVisitHours: 10, roundTo: 0.5, vatRate: 0, autoWorkers: [[4, 1], [10, 2], [18, 3], [28, 4], [9999, 5]], materialsPerHour: 10 },
  },
  { method: "put", path: "/api/v1/catalogue/booking-rules", tag: "Services & pricing", access: "catalogue.manage", summary: "Save the booking form's rules", body: { maxTypes: 4, maxTypeHours: 8, maxVisitHours: 10, roundTo: 0.5, vatRate: 0, autoWorkers: [[4, 1], [10, 2], [18, 3], [28, 4], [9999, 5]], materialsPerHour: 10, confirmationNoteEn: "The company confirms within 2 hours.", confirmationNoteAr: "…" }, description: "`confirmationNoteEn/Ar`: shown in the app after booking (up to 300 characters; empty: none)." },
  {
    method: "get",
    path: "/api/v1/catalogue/discounts",
    tag: "Services & pricing",
    access: "catalogue.view",
    summary: "The platform's discounts (one per visit, the largest; never on materials)",
    description: "offers.manage works too.",
    example: { firstBooking: { enabled: true, pct: 15 }, morning: { enabled: true, pct: 10, days: ["sun", "mon", "tue", "wed"], window: "morning" } },
  },
  { method: "put", path: "/api/v1/catalogue/discounts", tag: "Services & pricing", access: "offers.manage", summary: "Save the discounts", body: { firstBooking: { enabled: true, pct: 15 }, morning: { enabled: true, pct: 10, days: ["sun", "mon", "tue", "wed"], window: "morning" } }, errors: [["DISCOUNT_DAYS_REQUIRED", "The morning discount needs its days"]] },
  {
    method: "get",
    path: "/api/v1/catalogue/preview",
    tag: "Services & pricing",
    access: "catalogue.view",
    summary: "The companies with prices to preview (Cleany first), and the categories each offers services in",
    example: { companies: [{ id: "…", kind: "cleany", nameEn: "Cleany", nameAr: "كليني", categories: ["residential_cleaning", "…"] }] },
  },
  {
    method: "post",
    path: "/api/v1/catalogue/preview",
    tag: "Services & pricing",
    access: "catalogue.view",
    summary: "The price a customer would see, with a company's prices (Cleany when companyId is left out)",
    body: { companyId: "…", category: "residential_cleaning", types: ["res_regular"], rooms: 3, bathrooms: 2, size: 0, workers: "auto", materials: "company", date: "2026-11-15", window: "morning", firstBooking: false },
    description: "The same calculator as the app and the website (packages/rules/src/pricing.ts). `pricing: quote` with `quote` saying why: family (not cleaning), type (priced by quotation), mixed, big (longer than the longest visit).",
    example: { company: { id: "…", kind: "partner", nameEn: "Sidra Cleaning Services", materialsPerHour: 12 }, prices: { res_regular: { priceType: "hourly", price: 37, minHours: 2 } }, pricing: "estimate", quote: null, lines: [{ k: "res_regular", h: 2.5, n: 2, rate: 37, fixed: null, auto: true, min: 2, amount: 185 }], workers: 2, hours: 2.5, services: 185, materials: 60, discount: { kind: "morning", pct: 10, amount: 18.5 }, vat: 0, total: 226.5 },
    errors: [
      ["COMPANY_NOT_FOUND", "No such company"],
      ["SERVICE_TYPE_NOT_FOUND", "A service not in this category"],
    ],
  },
  {
    method: "get",
    path: "/api/v1/cleany-services",
    tag: "Services & pricing",
    access: "catalogue.view",
    summary: "Cleany's services: every catalogue service, with Cleany's price (null when Cleany doesn't offer it)",
    example: { company: { id: "…", nameEn: "Cleany", materialsPerHour: 10 }, categories: [{ key: "residential_cleaning", nameEn: "Residential Cleaning", isActive: true, types: [{ key: "res_regular", pricing: "estimate", minHours: 2, service: { id: "…", priceType: "hourly", price: 40, minHours: 2, isActive: true, photo: null } }] }] },
  },
  {
    method: "post",
    path: "/api/v1/cleany-services",
    tag: "Services & pricing",
    access: "catalogue.manage",
    summary: "Cleany offers a catalogue service, at its price (live at once)",
    body: { typeKey: "pl_leak", priceType: "from", price: 150 },
    errors: [
      ["SERVICE_TYPE_NOT_FOUND", "Not in the catalogue"],
      ["SERVICE_EXISTS", "Cleany already offers it"],
      ["PRICE_TYPE_NOT_AVAILABLE", "Hourly or fixed for a service priced by quotation"],
      ["PRICE_REQUIRED", "No price for hourly, fixed or from"],
      ["PRICE_RANGE", "Outside QAR 1–100,000"],
      ["MIN_HOURS_RANGE", "Outside 0.5–12"],
    ],
  },
  { method: "patch", path: "/api/v1/cleany-services/{id}", tag: "Services & pricing", access: "catalogue.manage", summary: "Change one of Cleany's services: price, minimum hours, names, on/off", body: { price: 42, isActive: true }, errors: [["SERVICE_NOT_FOUND", "Not one of Cleany's services"], ["PRICE_TYPE_NOT_AVAILABLE", "Hourly or fixed for a service priced by quotation"], ["PRICE_REQUIRED", "No price"]] },
  { method: "delete", path: "/api/v1/cleany-services/{id}", tag: "Services & pricing", access: "catalogue.manage", summary: "Cleany stops offering a service (kept for past orders)", errors: [["SERVICE_NOT_FOUND", "Not one of Cleany's services"]] },
  { method: "put", path: "/api/v1/cleany-services/materials", tag: "Services & pricing", access: "catalogue.manage", summary: "Cleany's price for cleaning materials, per worker-hour", body: { materialsPerHour: 10 } },
  {
    method: "get",
    path: "/api/v1/service-reviews",
    tag: "Services to review",
    access: "companies.view",
    summary: "Partners' new services, and new names or descriptions on live ones, oldest first",
    description: "Prices and switching a service on or off never wait. `categoryOpen`: whether the company's wallet for the category holds money (its services show only then).",
    example: { reviews: [{ id: "…", kind: "new", submittedAt: "…", company: { id: "…", ref: "CP-2026-0001", nameEn: "Sidra Cleaning Services" }, category: { key: "deep_cleaning", nameEn: "Deep Cleaning" }, type: { key: "deep_upholstery", nameEn: "Sofas, carpets and mattresses" }, service: { id: "…", nameEn: "Sofa and carpet cleaning", priceType: "from", price: 150, pendingChanges: null }, categoryOpen: true }], counts: { waiting: 2, new: 1, changes: 1 } },
  },
  {
    method: "post",
    path: "/api/v1/service-reviews/{id}/approve",
    tag: "Services to review",
    access: "companies.manage",
    summary: "Approve: a new service goes live (while its category's wallet holds money); new text replaces the live text",
    body: { submittedAt: "2026-11-10T08:00:00.000Z" },
    description: "`submittedAt`: the one the reviewer saw. The company is told (its inbox).",
    example: { service: { id: "…", reviewStatus: "approved" }, counts: { waiting: 1, new: 0, changes: 1 } },
    errors: [
      ["SERVICE_NOT_FOUND", "No such service"],
      ["NOTHING_TO_REVIEW", "Nothing waits on it (decided already)"],
      ["REVIEW_CHANGED", "The company changed it since: look again"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/service-reviews/{id}/reject",
    tag: "Services to review",
    access: "companies.manage",
    summary: "Turn down, saying why: a new service can be changed and sent again; new text is dropped and the live text stays",
    body: { note: "Say what the cleaning includes.", submittedAt: "2026-11-10T08:00:00.000Z" },
    example: { service: { id: "…", reviewStatus: "rejected", reviewNote: "Say what the cleaning includes." }, counts: { waiting: 1, new: 0, changes: 1 } },
    errors: [
      ["SERVICE_NOT_FOUND", "No such service"],
      ["NOTHING_TO_REVIEW", "Nothing waits on it (decided already)"],
      ["REVIEW_CHANGED", "The company changed it since: look again"],
    ],
  },

  // ---------------------------------------------------------------- partners: applications and companies
  {
    method: "get",
    path: "/api/v1/applications",
    tag: "Partners",
    access: "applications.view",
    summary: "Partner applications, until their agreement is verified",
    query: ["tab", "q", "category", "sort", "page", "pageSize"],
    description:
      "`tab`: waiting (Cleany's turn: to review, approve, send or verify the agreement; the default) · company (the company's turn: information, its signature, corrections) · declined · all. `q` searches the names, reference, CR number and contact. `category`: one it applied for. `sort`: waiting (the oldest step first; the default) · newest · oldest · name. `page`, `pageSize` (50, up to 100); `total` and `pages` count the filtered list, `counts` the tabs.",
    example: {
      applications: [
        { id: "…", ref: "CP-2026-0004", legalName: "Najma Home Services W.L.L.", nameEn: "Najma Home Services", partnerStatus: "submitted", partnerStatusAt: "…", submittedAt: "…", categories: ["residential_cleaning"], city: "doha", documents: 2, source: "dashboard", logo: null, waitingFor: "cleany" },
      ],
      counts: { waiting: 1, company: 1, declined: 0, all: 2 },
    },
  },
  {
    method: "get",
    path: "/api/v1/companies",
    tag: "Partners",
    access: "companies.view",
    summary: "Partner companies whose agreement is verified",
    query: ["tab", "q", "category", "area", "sort", "page", "pageSize"],
    description:
      "`category`, `area`: works in it. `sort`: name (the default) · newest · activated · balance (lowest first). `page`, `pageSize` (50, up to 100). `tab`: all (the default) · ready (documents, agreement and the activation amount in place, not activated yet) · profiles (a profile or its changes to publish) · active · waiting (for activation, not ready) · suspended. `needed`: what the company still has to add for activation; `visible`: customers find it in the app now.",
    example: {
      companies: [
        { id: "…", ref: "CP-2026-0001", nameEn: "Sidra Cleaning Services", logo: "https://…", partnerStatus: "active", accountStatus: "active", profileStatus: "published", categories: 3, commissionPct: 15, balance: 1250, liveServices: 6, pendingTransfers: 0, ready: false, needed: 0, visible: true, activatedAt: "…" },
      ],
      counts: { ready: 0, profiles: 1, active: 1, waiting: 1, suspended: 0, all: 3 },
    },
  },
  {
    method: "get",
    path: "/api/v1/companies/{id}",
    tag: "Partners",
    access: "applications.view or companies.view",
    summary: "A partner company's page: where it stands, its application and documents, agreement, profile, services, wallets, logins",
    description:
      "`stage`: the partner kit's 1–10 (0 declined) and `info` what the company reads about it. `checklist`: the activation steps. `application.gaps`: what is missing (field names, doc_cr). `agreement`: the one in progress, else the one in force (`document`: its text in both languages, as signed; `update`: an updated agreement for a company whose agreement is in force, Cleany Mart step 6). `profile.pending`: what waits on a published profile. `can`: the steps open now (the page also checks your permissions; `sendUpdate`: send an updated agreement). Cleany Mart step 6: `company.offersServices` (false: a company that only runs a shop, no services profile), `shops` (its shops on Cleany Mart, with Cleany's fee), `annex` (`inForce`: its verified agreement has the Cleany Mart annex; `needed`: it runs a shop and the annex isn't in force, so its shops can't be made active; `draft`: the annex's wording waits for Cleany's approval). Delivery 7: `expiring`: the CR certificate and the trade licence, each with the one in force (`expiresOn`, `expiry`: missing · expired · expiring · valid, `daysLeft`) and the renewal the company sent (`pending`: review it with POST /companies/{id}/documents/{docId}/review; `rejected` with its note); `application.documents` carry their dates too. Mart delivery 8, part 2: `wallets.cards`, the shop's card sales (null: none yet). Once a card order is delivered, its total goes into the main wallet (an `order_payment` row with `payableAt`: the company's payout days after delivery); a return refunded to the card comes back out (a `refund` of that row). `payableNow`: what Cleany can pay out now (the card money past its date, less returns and payouts, at most the main wallet's balance); `due`; `coming` (not payable yet) and `nextAt`; `paidOut`; `orders`.",
    example: {
      company: { id: "…", ref: "CP-2026-0002", nameEn: "Marjan Cleaning Services", partnerStatus: "contract_submitted", accountStatus: "pending", commissionPct: 15, profileStatus: "draft", offersServices: true },
      stage: 6,
      shops: [{ key: "marjan-mart", nameEn: "Marjan Mart", nameAr: "مرجان مارت", status: "setup", commissionPct: 12 }],
      annex: { inForce: false, needed: true, draft: true },
      checklist: { applied: true, documents: true, agreement: false, funded: false, activated: false, ready: false, needed: 500 },
      visible: false,
      expiring: [
        {
          kind: "cr",
          current: { id: "…", name: "CR.pdf", mimeType: "application/pdf", sizeBytes: 182345, createdAt: "…", expiresOn: "2026-12-15", expiry: "expiring", daysLeft: 22 },
          renewal: { id: "…", name: "CR 2027.pdf", mimeType: "application/pdf", sizeBytes: 190210, createdAt: "…", expiresOn: "2027-12-15", status: "pending", note: null, reviewedAt: null, open: true },
        },
        { kind: "trade", current: null, renewal: null },
      ],
      application: {
        fields: { legalName: "Marjan Cleaning Services W.L.L.", crNumber: "123456" },
        documents: [{ id: "…", kind: "cr", name: "CR.pdf", mimeType: "application/pdf", sizeBytes: 182345, expiresOn: "2026-12-15", expiry: "expiring", daysLeft: 22 }],
        gaps: [],
        request: null,
        reply: null,
        declined: null,
      },
      agreement: { id: "…", status: "signed", update: false, terms: { commissionPct: 15, settlementDays: 14, noticeDays: 30, termMonths: 12, startDate: "2026-11-17" }, details: { signatoryName: "Mariam Al-Kuwari", iban: "QA58 DOHB …" }, signedAt: "…", signature: { id: "…" } },
      can: { verify: true, corrections: true, decline: true, activate: false, sendUpdate: false },
    },
    errors: [["COMPANY_NOT_FOUND", "No such partner company"]],
  },
  {"method":"get","path":"/api/v1/companies/{id}/change-log","tag":"Partners","access":"companies.view","summary":"A company's change log (Mart delivery 7): who changed what, with before and after","description":"Every entry about the company, newest first: its own logins' and team members' changes on its shop side (products, prices, stock, categories, branches, the shop's profile and delivery settings, logins and roles, team members and drivers) and Cleany's team's changes to it (with the team member's name), each field before and after. The same items and filters as the Companies API's GET /change-log (the company reads Cleany's team's changes to its shops as \"Cleany\"; here `by.name` is the team member). `area`, `by` (a login's or team member's id, or `cleany`), `store`, `q`, `from`, `to`, `page`, `pageSize`.","query":["q","area","by","store","from","to","page","pageSize"],"example":{"items":[{"id":"1042","at":"2026-11-23T13:05:00.000Z","area":"products","action":"shop_product.update","actionText":{"en":"Changed a product","ar":"عدّل منتجًا"},"entity":{"type":"shop_product","id":"…","name":"Dishwashing Liquid, Lemon · 1.5 L"},"store":{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"},"by":{"type":"company_user","id":"…","name":"Hamad Al Kuwari","label":null},"changes":[{"field":"price","label":{"en":"Price","ar":"السعر"},"kind":"money","before":11,"after":9.5},{"field":"wasPrice","label":{"en":"Price before the offer","ar":"السعر قبل العرض"},"kind":"money","before":null,"after":11}]},{"id":"1041","at":"2026-11-23T12:40:00.000Z","area":"stock","action":"shop_product.stock","actionText":{"en":"Changed the stock","ar":"عدّل المخزون"},"entity":{"type":"shop_product","id":"…","name":"Floor Cleaner, Pine · 2 L"},"store":{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"},"by":{"type":"company_user","id":"…","name":"Hamad Al Kuwari","label":null},"changes":[{"field":"stock","label":{"en":"Stock","ar":"المخزون"},"kind":"number","before":24,"after":22},{"field":"reason","label":{"en":"Reason","ar":"السبب"},"kind":"reason","before":null,"after":"damaged"},{"field":"qty","label":{"en":"Quantity","ar":"الكمية"},"kind":"fact","before":null,"after":2}]},{"id":"1037","at":"2026-11-22T09:12:00.000Z","area":"shop","action":"shop_store.update","actionText":{"en":"Changed the shop","ar":"عدّل المتجر"},"entity":{"type":"shop_store","id":"sidra-mart","name":"Sidra Mart"},"store":{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"},"by":{"type":"cleany","id":"…","name":"Ayoub B.","label":null},"changes":[{"field":"commissionPct","label":{"en":"Cleany's fee","ar":"رسوم كليني"},"kind":"pct","before":12,"after":10}]}],"total":3,"page":1,"pageSize":30,"pages":1,"people":[{"type":"company_user","id":"…","name":"Hamad Al Kuwari"},{"type":"cleany","id":null,"name":null}]},"errors":[["COMPANY_NOT_FOUND","No such company"]]},
  { method: "get", path: "/api/v1/companies/{id}/timeline", tag: "Partners", access: "applications.view or companies.view", summary: "The company's timeline, newest first, the team's own notes included (`internal`)", example: { events: [{ id: "…", kind: "applied", actor: { type: "company_user", name: "Mariam Al-Kuwari" }, message: null, data: {}, internal: false, createdAt: "…" }] } },
  { method: "post", path: "/api/v1/companies/{id}/notes", tag: "Partners", access: "applications.manage or companies.manage", summary: "A note in the timeline for Cleany's team only", body: { text: "Called the owner: the CR renewal is on its way." }, example: { ok: true } },
  {
    method: "post",
    path: "/api/v1/companies/{id}/review",
    tag: "Partners",
    access: "applications.manage",
    summary: "Start the review (submitted → under review)",
    description: "Answers with the company page. Every step below writes the timeline; the ones that tell the company add a notice to its bell and email its owners in their language.",
    errors: [["WRONG_STEP", "Not open from where the company stands (someone may have taken it)"]],
  },
  { method: "post", path: "/api/v1/companies/{id}/request-info", tag: "Partners", access: "applications.manage", summary: "Ask for more information: the company replies (with documents) on the website's partner page, by email link", body: { message: "Please send the municipality licence." }, errors: [["WRONG_STEP", "Not open now"]] },
  {
    method: "post",
    path: "/api/v1/companies/{id}/approve",
    tag: "Partners",
    access: "applications.manage",
    summary: "Approve the application and its documents: its first login comes with it (bank transfers open; the agreement comes next)",
    description:
      "Before the approval a company has no login. Approving makes its owner's login from the contact person, and emails the welcome with a link to set the password (7 days; the website's partner page sends a new one). A company approved again that has logins gets the usual email. `message` is quoted in the email.",
    body: { message: "" },
    errors: [
      ["WRONG_STEP", "Not open now"],
      ["CONTACT_HAS_LOGIN", "The contact email has a login at another company"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/companies/{id}/decline",
    tag: "Partners",
    access: "applications.manage",
    summary: "Decline, with an optional message (its logins stop; it can change its application and apply again on the website)",
    body: { message: "We're not adding companies in your area yet." },
    errors: [["WRONG_STEP", "Not open now"]],
  },
  {
    method: "post",
    path: "/api/v1/companies/{id}/agreement",
    tag: "Partners",
    access: "applications.manage",
    summary: "Send the Cleany Partnership Agreement with this company's terms (an unsigned or corrected one is replaced)",
    description:
      "The company signs it online (Companies API POST /agreement/sign). A company that runs a shop gets the Cleany Mart annex with it (its shops and Cleany's fee on each); one that only runs a shop gets its shop's purpose instead of the services clauses (Cleany Mart step 6). To a company whose agreement is in force (`can.sendUpdate`): an updated agreement (the annex for a shop added later, new terms); its status stays, the one in force stays until you verify the new one, and the company reads agreement_update. The review, verify and corrections steps below work the same for it.",
    body: { commissionPct: 15, settlementDays: 14, noticeDays: 30, termMonths: 12, startDate: "2026-11-17", message: "" },
    errors: [["WRONG_STEP", "Not approved yet, or already signed (an updated one: signed and waiting for you)"]],
  },
  { method: "post", path: "/api/v1/companies/{id}/agreement/review", tag: "Partners", access: "applications.manage", summary: "Start checking the signed agreement", errors: [["AGREEMENT_NOT_FOUND", "No signed agreement"], ["WRONG_STEP", "Not open now"]] },
  {
    method: "post",
    path: "/api/v1/companies/{id}/agreement/verify",
    tag: "Partners",
    access: "applications.manage",
    summary: "Verify the signed agreement: its commission and payout days become the company's order fee and payouts",
    description:
      "Its services profile comes next (contract_verified). A company that only runs a shop (Cleany Mart step 6) is done with its onboarding (active; agreement_verified_shop): Cleany activates it once its wallet is funded, and its shop goes live once ready. An updated agreement replaces the one in force (the company's status stays; agreement_update_verified).",
    body: { checks: { details: true, bank: true, signature: true } },
    errors: [
      ["CHECKS_REQUIRED", "The three checks aren't all ticked"],
      ["AGREEMENT_NOT_FOUND", "No signed agreement"],
      ["WRONG_STEP", "Not open now"],
    ],
  },
  { method: "post", path: "/api/v1/companies/{id}/agreement/corrections", tag: "Partners", access: "applications.manage", summary: "Ask for corrections: the company corrects its details and signs again", body: { message: "The IBAN is in another company's name." }, errors: [["AGREEMENT_NOT_FOUND", "No signed agreement"], ["WRONG_STEP", "Not open now"]] },
  {
    method: "get",
    path: "/api/v1/companies/{id}/agreement/pdf",
    tag: "Partners",
    access: "applications.view or companies.view",
    summary: "The signed agreement as a PDF (`?agreementId=` for an earlier one): the text in English and Arabic, the details, the signature, the signing record, and Cleany's countersignature once verified",
    description: "A file (application/pdf), the same copy the company downloads and gets by email when it signs and when Cleany verifies. Printed by the server's Chromium (PDF_BROWSER).",
    errors: [
      ["AGREEMENT_NOT_SIGNED", "No signed agreement"],
      ["PDF_UNAVAILABLE", "The server can't print PDFs right now (no browser)"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/companies/{id}/documents",
    tag: "Partners",
    access: "applications.manage or shop.add",
    summary: "Add one of the company's documents (Cleany Mart step 6: for a company Cleany added itself, or ones sent another way)",
    description:
      "`kind`: cr · trade (the municipality's trade licence) · profile · license · other; `file`: a PDF, JPG, PNG or WebP up to 10 MB. One CR certificate, trade licence and company profile each (a new one replaces it); 12 at most. A private file: open it with GET /api/v1/files/{id}. The timeline gets document_added. Delivery 7: `expiresOn` (YYYY-MM-DD, from 2000), the last valid day, is needed for the CR certificate and the trade licence (the reminders and Partners -> Documents follow it).",
    form: ["kind", "file", "expiresOn", "number"],
    example: { id: "…", kind: "trade", name: "Trade-licence.pdf", mimeType: "application/pdf", sizeBytes: 182345, uploadedBy: "Cleany Admin", createdAt: "…", expiresOn: "2027-06-30", number: "TL-2025-48812" },
    errors: [
      ["EXPIRY_REQUIRED", "A CR certificate or trade licence without expiresOn"],
      ["NUMBER_INVALID", "number (after delivery 8, the trade licence's): up to 40 letters, digits, spaces and - / ."],
      ["NUMBER_NOT_TAKEN", "A number for another kind (the CR certificate's is the company's CR number)"],
      ["EXPIRY_INVALID", "expiresOn isn't a date (YYYY-MM-DD)"],
      ["EXPIRY_PAST", "Before 2000"],
      ["EXPIRY_TOO_FAR", "More than 10 years away"],
      ["FILE_REQUIRED", "No file"],
      ["FILE_TOO_LARGE", "Over 10 MB"],
      ["FILE_NOT_ALLOWED", "Not a PDF or a picture"],
      ["TOO_MANY_FILES", "12 documents already"],
      ["COMPANY_NOT_FOUND", "No such partner company"],
    ],
  },
  {
    method: "delete",
    path: "/api/v1/companies/{id}/documents/{docId}",
    tag: "Partners",
    access: "applications.manage or shop.add",
    summary: "Remove one of the company's documents (kept, marked removed; the timeline gets document_removed)",
    example: { id: "…", removed: true },
    errors: [["DOCUMENT_NOT_FOUND", "No such document"]],
  },
  // ---------------------------------------------------------------- documents that expire (delivery 7)
  {
    method: "get",
    path: "/api/v1/partners/documents",
    tag: "Partners",
    access: "companies.view",
    summary: "Partners -> Documents: the companies' CR certificates and trade licences by tab: renewals to review, expiring (within 30 days), expired, date missing",
    query: ["tab", "kind", "q", "page", "pageSize"],
    description:
      "`tab`: review (the renewals the companies sent, the oldest first; the default) · expiring (the last valid day within 30 days, today included; the soonest first) · expired (the day has passed) · missing (in force, no date yet). `kind`: cr · trade. `q`: the company's name, legal name, CR number or ref. The companies that can sign in (from the approval on). " +
      "Each item: the file (open it with GET /api/v1/files/{id}), `expiresOn`, `expiry` (missing · expired · expiring · valid), `daysLeft` (0: the last day), its company; a renewal's `current`: the one in force with its date. After delivery 8, `number`: the trade licence's number (null: not given; the CR certificate: always null), and `q` finds it too. Review a renewal with POST /companies/{id}/documents/{docId}/review; set a date with PUT /companies/{id}/documents/{docId}/expiry. An expired document changes nothing by itself: the team decides (suspend the company: POST /companies/{id}/suspend). `counts`: each tab's.",
    example: {
      items: [
        {
          id: "…",
          kind: "cr",
          label: { en: "CR certificate", ar: "شهادة السجل التجاري" },
          name: "CR 2027.pdf",
          mimeType: "application/pdf",
          sizeBytes: 190210,
          createdAt: "…",
          expiresOn: "2027-12-15",
          expiry: "valid",
          daysLeft: 387,
          number: null,
          company: { id: "…", ref: "CP-2026-0001", nameEn: "Sidra Cleaning", nameAr: "سدرة للتنظيف", partnerStatus: "active", accountStatus: "active" },
          current: { id: "…", expiresOn: "2026-12-15", expiry: "expiring", daysLeft: 22 },
        },
      ],
      counts: { review: 1, expiring: 3, expired: 0, missing: 5 },
      total: 1,
      page: 1,
      pageSize: 20,
      today: "2026-11-23",
    },
  },
  {
    method: "post",
    path: "/api/v1/companies/{id}/documents/{docId}/review",
    tag: "Partners",
    access: "applications.manage, companies.manage or shop.add",
    summary: "Approve or reject a renewal the company sent (its CR certificate or trade licence): approved, it becomes the one in force with its date",
    body: { decision: "approve", expiresOn: "2027-12-15", number: "TL-2025-48812" },
    description:
      "`decision`: approve · reject. `note`: why, for the company (needed to reject). `expiresOn` (approve): the date as the document shows it, when the company's was wrong. `number` (approve, a trade licence; after delivery 8): its number as the licence shows it, when the company's was wrong or missing (none: the one sent stays). The company is told (`document_renewed` / `document_rejected` with the note: its bell and an email); the timeline gets document_renewed / document_renewal_rejected. Rejected, the one in force stays and the company sends it again. Answers the company's `expiring` entries (as GET /companies/{id}).",
    example: {
      companyId: "…",
      expiring: [
        { kind: "cr", current: { id: "…", name: "CR 2027.pdf", mimeType: "application/pdf", sizeBytes: 190210, createdAt: "…", expiresOn: "2027-12-15", expiry: "valid", daysLeft: 387 }, renewal: null },
        { kind: "trade", current: null, renewal: null },
      ],
    },
    errors: [
      ["RENEWAL_NOT_FOUND", "No renewal waiting with this id (reviewed already, or sent again)"],
      ["VALIDATION_ERROR", "Rejected without a note"],
      ["EXPIRY_INVALID", "expiresOn isn't a date (YYYY-MM-DD)"],
      ["EXPIRY_PAST", "Before 2000"],
      ["EXPIRY_TOO_FAR", "More than 10 years away"],
      ["NUMBER_INVALID", "number: up to 40 letters, digits, spaces and - / ."],
      ["NUMBER_NOT_TAKEN", "A number for a CR certificate"],
    ],
  },
  {
    method: "put",
    path: "/api/v1/companies/{id}/documents/{docId}/expiry",
    tag: "Partners",
    access: "applications.manage, companies.manage or shop.add",
    summary: "Add or correct the last valid day of the company's CR certificate or trade licence in force (null: not known)",
    body: { expiresOn: "2027-03-31" },
    description: "The reminders follow the new date (each stage again). The timeline gets document_date_set.",
    example: { id: "…", kind: "cr", expiresOn: "2027-03-31", expiry: "valid", daysLeft: 128 },
    errors: [
      ["DOCUMENT_NOT_FOUND", "Not this company's CR certificate or trade licence in force"],
      ["EXPIRY_INVALID", "Not a date (YYYY-MM-DD)"],
      ["EXPIRY_PAST", "Before 2000"],
      ["EXPIRY_TOO_FAR", "More than 10 years away"],
    ],
  },
  {
    method: "put",
    path: "/api/v1/companies/{id}/documents/{docId}/number",
    tag: "Partners",
    access: "applications.manage, companies.manage or shop.add",
    summary: "Add or correct the number of the company's trade licence in force (after delivery 8; null: not known)",
    body: { number: "TL-2025-48812" },
    description: "As the licence shows it: up to 40 letters, digits, spaces and - / .; the company sees it with its documents. The timeline gets document_number_set, the audit log company.document_number.",
    example: { id: "…", kind: "trade", number: "TL-2025-48812" },
    errors: [
      ["DOCUMENT_NOT_FOUND", "Not this company's CR certificate or trade licence in force"],
      ["NUMBER_NOT_TAKEN", "The CR certificate: its number is the company's CR number"],
      ["NUMBER_REQUIRED", "An empty number (send null to remove it)"],
      ["NUMBER_INVALID", "Up to 40 letters, digits, spaces and - / ."],
    ],
  },
  {
    method: "post",
    path: "/api/v1/companies/{id}/contact-email",
    tag: "Partners",
    access: "applications.manage or companies.manage",
    summary: "Change the company's contact email: the new address gets a link to confirm it (3 days); only then does it change, with the owner's login email when it was the same",
    body: { email: "office@sidra.qa", reason: "The owner left the company." },
    example: { emailChange: { email: "office@sidra.qa", requestedAt: "…", expiresAt: "…", expired: false } },
    errors: [
      ["EMAIL_SAME", "It's already the contact email"],
      ["EMAIL_IN_USE", "Another company uses this email"],
    ],
  },
  { method: "delete", path: "/api/v1/companies/{id}/contact-email", tag: "Partners", access: "applications.manage or companies.manage", summary: "Cancel the change of email waiting: its link stops working", errors: [["NO_EMAIL_CHANGE", "No change waiting"]] },
  {
    method: "post",
    path: "/api/v1/companies",
    tag: "Partners",
    access: "companies.add (Super Admin and Admin)",
    summary: "Add a company: invite it to apply on the website (mode invite), or add it approved (mode direct: its owner gets the welcome email; the agreement comes next)",
    body: { mode: "invite", email: "info@najm.qa", legalName: "Najm Cleaning W.L.L.", contactName: "Khalid", lang: "en", message: "" },
    description: "Mode direct takes the application's fields (legalName, nameEn, companyType, address, city, contactName, contactPhone, contactEmail, categories, areas, employees, hours, emergency; the rest optional). Answers 201 with the company page.",
    errors: [
      ["EMAIL_IN_USE", "Another company uses this email"],
      ["CR_TAKEN", "A company with this CR number is already on Cleany"],
      ["APPLICATION_INCOMPLETE", "Mode direct: a required field is missing"],
      ["PERMISSION_DENIED", "Only Super Admin and Admin can add companies"],
    ],
  },
  { method: "post", path: "/api/v1/companies/{id}/invite", tag: "Partners", access: "companies.add", summary: "Email the invitation again (an invited company that hasn't applied yet)", body: { message: "" }, errors: [["WRONG_STEP", "Not an invitation waiting"]] },
  {
    method: "post",
    path: "/api/v1/companies/{id}/profile/publish",
    tag: "Partners",
    access: "companies.manage",
    summary: "Publish a new profile (the company becomes an active partner), or a published profile's changes and new pictures",
    body: { sentAt: "2026-11-10T08:00:00.000Z" },
    description: "`sentAt`: the one the reviewer saw.",
    errors: [
      ["NOTHING_TO_REVIEW", "Nothing waits (decided already)"],
      ["REVIEW_CHANGED", "The company changed its profile since: look again"],
      ["WRONG_STEP", "Not open now"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/companies/{id}/profile/return",
    tag: "Partners",
    access: "companies.manage",
    summary: "Send the profile (or its changes) back with a message; a published profile's changes are kept for the company to fix",
    body: { message: "Add an Arabic description.", sentAt: "2026-11-10T08:00:00.000Z" },
    errors: [
      ["NOTHING_TO_REVIEW", "Nothing waits (decided already)"],
      ["REVIEW_CHANGED", "The company changed its profile since: look again"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/companies/{id}/activate",
    tag: "Partners",
    access: "companies.manage",
    summary: "Activate the company account (documents approved, agreement verified, the activation amount in the wallet)",
    errors: [
      ["NOT_READY", "Something on the checklist is missing"],
      ["ALREADY_ACTIVE", "Active already"],
      ["COMPANY_SUSPENDED", "Suspended: reinstate it instead"],
    ],
  },
  { method: "post", path: "/api/v1/companies/{id}/suspend", tag: "Partners", access: "companies.manage", summary: "Suspend, with the reason the company reads (customers no longer see it; its logins still work)", body: { reason: "The trade licence has expired." }, errors: [["ALREADY_SUSPENDED", "Suspended already"]] },
  { method: "post", path: "/api/v1/companies/{id}/reinstate", tag: "Partners", access: "companies.manage", summary: "Reinstate: active again, or back to waiting for activation if it never was", errors: [["NOT_SUSPENDED", "Not suspended"]] },
  {
    method: "put",
    path: "/api/v1/companies/{id}/terms",
    tag: "Partners",
    access: "companies.manage",
    summary: "Change the order fee and payout days once the agreement is verified (the company reads the reason)",
    body: { commissionPct: 12.5, settlementDays: 7, reason: "Volume discount from December." },
    errors: [["TERMS_NOT_YET", "Before the agreement is verified: set them when sending it"]],
  },
  {
    method: "get",
    path: "/api/v1/companies/{id}/listing",
    tag: "Partners",
    access: "companies.view",
    summary: "How a company shows in the customer app (a partner's or Cleany's own): badges, languages, listing level, promotion line, cover position",
    example: { companyId: "…", kind: "partner", badges: ["verified"], languages: ["en", "ar"], listing: "featured", promoEn: "15% off deep cleaning", promoAr: "…", coverPosition: "50% 40%" },
  },
  {
    method: "put",
    path: "/api/v1/companies/{id}/listing",
    tag: "Partners",
    access: "companies.manage",
    summary: "Set how a company shows in the customer app",
    body: { badges: ["verified", "insured"], languages: ["en", "ar", "hi"], listing: "featured", promoEn: "15% off deep cleaning", promoAr: "…", coverPosition: "50% 40%" },
    description:
      "`badges`: verified · top_rated · insured · eco · fast_response · women_team. `languages`: en · ar · hi · ur · ml · tl · ne · bn · si · fr · sw · am. `listing`: standard · featured · premium (featured and premium show first). The app shows the higher of this and a paid promotion running (GET /companies/{id}/promotions). `promoEn/Ar`: up to 80 characters.",
    errors: [["COMPANY_NOT_FOUND", "No such company"]],
  },
  {
    method: "get",
    path: "/api/v1/promotions/prices",
    tag: "Promotions",
    access: "companies.view",
    summary: "Paid promotion (25 November 2026): what companies pay for Featured or Premium, a week (7 days) or a month (30 days), in QAR",
    example: { featured: { week: 150, month: 450 }, premium: { week: 300, month: 900 } },
  },
  {
    method: "put",
    path: "/api/v1/promotions/prices",
    tag: "Promotions",
    access: "companies.manage",
    summary: "Set the promotion prices (the next purchases pay them; the ones bought keep theirs)",
    body: { featured: { week: 150, month: 450 }, premium: { week: 300, month: 900 } },
    description: "Each price 0–100,000 QAR. 0 makes it free: the company gets it without paying. The audit log keeps each change.",
  },
  {
    method: "get",
    path: "/api/v1/promotions",
    tag: "Promotions",
    access: "companies.view",
    summary: "Every company's promotions: running now, to come, or past",
    query: ["status"],
    description: "`status`: running (default) · upcoming · past (ended or cancelled) · all; up to 300. `totals`: running, upcoming, and `paid30`, what companies paid in the last 30 days (QAR).",
    example: { items: [{ id: "…", ref: "PR-2026-0001", level: "featured", period: "week", days: 7, startsAt: "2026-11-25T10:00:00.000Z", endsAt: "2026-12-02T10:00:00.000Z", price: 150, source: "purchase", note: "", createdAt: "…", cancelledAt: null, cancelReason: null, status: "running", company: { id: "…", nameEn: "Sidra Cleaning Services", nameAr: "…" } }], totals: { running: 1, upcoming: 0, paid30: 150 } },
  },
  {
    method: "get",
    path: "/api/v1/companies/{id}/promotions",
    tag: "Promotions",
    access: "companies.view",
    summary: "A company's promotions: the listing the app shows now, the prices, its main wallet, the ones running or to come, and the last 50",
    description: "`listing`: what customers see now (the higher of `cleanyListing`, set by hand, and a promotion running). `status` of each: upcoming · running · ended · cancelled. `source`: purchase (its wallet paid) · cleany (given free).",
    example: { listing: "featured", cleanyListing: "standard", prices: { featured: { week: 150, month: 450 }, premium: { week: 300, month: 900 } }, periods: { week: 7, month: 30 }, wallet: 820, canBuy: true, current: [{ id: "…", ref: "PR-2026-0001", level: "featured", period: "week", days: 7, startsAt: "2026-11-25T10:00:00.000Z", endsAt: "2026-12-02T10:00:00.000Z", price: 150, source: "purchase", note: "", status: "running", createdAt: "…", cancelledAt: null, cancelReason: null }], past: [] },
    errors: [["COMPANY_NOT_FOUND", "No such company"]],
  },
  {
    method: "post",
    path: "/api/v1/companies/{id}/promotions",
    tag: "Promotions",
    access: "companies.manage",
    summary: "Give a company a promotion, free, for some days",
    body: { level: "premium", days: 14, note: "Launch offer" },
    description: "`days`: 1–366. It starts now, or when the company's last one of the same level ends. Nothing is taken from its wallet.",
    errors: [["CLEANY_LISTING", "Cleany's own company: set its listing instead"], ["COMPANY_NOT_FOUND", "No such company"]],
  },
  {
    method: "post",
    path: "/api/v1/companies/{id}/promotions/{promotionId}/cancel",
    tag: "Promotions",
    access: "companies.manage",
    summary: "Cancel a promotion running or to come: it stops at once",
    body: { reason: "Bought by mistake" },
    description: "A paid one that hasn't started yet goes back to the company's main wallet in full (`refunded`); once started, nothing is given back here (a wallet adjustment if Cleany decides).",
    example: { promotion: { id: "…", ref: "PR-2026-0001", level: "featured", period: "week", days: 7, startsAt: "2026-11-25T10:00:00.000Z", endsAt: "2026-12-02T10:00:00.000Z", price: 150, source: "purchase", note: "", createdAt: "…", cancelledAt: null, cancelReason: null, status: "cancelled" }, refunded: 0 },
    errors: [["PROMOTION_NOT_FOUND", "Not this company's"], ["PROMOTION_OVER", "Ended or cancelled already"]],
  },
  {
    method: "put",
    path: "/api/v1/companies/{id}/categories",
    tag: "Partners",
    access: "companies.manage",
    summary: "The categories the company works in; a category taken away gives its wallet's money back to the main wallet",
    body: { categories: ["residential_cleaning", "deep_cleaning"], message: "" },
    errors: [
      ["CATEGORY_NOT_FOUND", "Not in the catalogue"],
      ["NOTHING_TO_CHANGE", "These are its categories already"],
    ],
  },
  { method: "get", path: "/api/v1/partners/counts", tag: "Partners", access: "signedIn", summary: "The menu's badges: applications waiting for the team, companies to publish or activate, transfers to check, renewals to review (delivery 7)", example: { applications: 2, companies: 1, transfers: 1, documents: 1 } },
  { method: "get", path: "/api/v1/partners/settings", tag: "Partners", access: "applications.view", summary: "Who is emailed when a company applies, replies, signs or sends its profile, and the agreement's default terms", example: { notifyEmails: ["partners@cleany.qa"], defaultTerms: { commissionPct: 15, settlementDays: 14, noticeDays: 30, termMonths: 12 } } },
  { method: "put", path: "/api/v1/partners/settings", tag: "Partners", access: "applications.manage", summary: "Change the partner program's settings", body: { notifyEmails: ["partners@cleany.qa"], defaultTerms: { commissionPct: 15, settlementDays: 14, noticeDays: 30, termMonths: 12 } } },
  {
    method: "get",
    path: "/api/v1/files/{id}",
    tag: "Partners",
    access: "applications.view or companies.view",
    summary: "A company's private file: an application document, its agreement's signature, or a bank transfer's slip (wallets.view too)",
    description: "Answers the file itself (not JSON), with `Content-Disposition: inline`.",
    errors: [["FILE_NOT_FOUND", "No such file"]],
  },

  // ---------------------------------------------------------------- partners: wallets (bank transfers)
  {
    method: "get",
    path: "/api/v1/transfers",
    tag: "Wallets",
    access: "wallets.view",
    summary: "Bank transfers companies sent to add funds: the ones to check first",
    query: ["status", "companyId"],
    description: "`status`: pending (the default) · decided · all. `companyId`; `q`: the transfer's or company's reference, the company's name, the bank reference. `sort`: queue (waiting first, oldest first; the default) · newest · oldest · amount. `page`, `pageSize` (50, up to 100).",
    example: {
      transfers: [{ id: "…", ref: "TX-2026-00014", company: { id: "…", ref: "CP-2026-0002", nameEn: "Marjan Cleaning Services" }, amount: 500, status: "pending", reference: "FT2631400123", note: null, reason: null, createdAt: "…", sentBy: "Mariam Al-Kuwari", slip: { id: "…", name: "transfer.pdf", mimeType: "application/pdf" } }],
      counts: { pending: 1 },
    },
  },
  { method: "post", path: "/api/v1/transfers/{id}/confirm", tag: "Wallets", access: "wallets.manage", summary: "Confirm: the money reached Cleany's account and goes into the company's main wallet", errors: [["TRANSFER_NOT_FOUND", "No such transfer"], ["ALREADY_DECIDED", "Decided already"]] },
  { method: "post", path: "/api/v1/transfers/{id}/reject", tag: "Wallets", access: "wallets.manage", summary: "Reject, with the reason the company reads", body: { reason: "We can't find this transfer in our account." }, errors: [["TRANSFER_NOT_FOUND", "No such transfer"], ["ALREADY_DECIDED", "Decided already"]] },
  {
    method: "get",
    path: "/api/v1/payouts",
    tag: "Wallets",
    access: "wallets.view",
    summary: "Payouts (Mart delivery 8, part 2): what Cleany owes each shop's company for its card sales, and the payouts recorded",
    description:
      "Every company with a shop's card money, owed now first. `cards` as on its Wallet page: `payableNow` (the card money whose payout days since delivery have passed, less returns and the payouts so far, at most the main wallet's balance), `due`, `coming` and `nextAt`, `paidOut`, `orders`. " +
      "`bank`: the bank account in its agreement in force (null: none on file). `lastPayout`, and `recent`: the last 20 payouts. `totals`: `payableNow` and `coming` over every company, `owed` (companies owed now).",
    example: {
      totals: { payableNow: 92, coming: 46, owed: 1 },
      companies: [
        {
          company: { id: "…", ref: "CP-2026-0001", nameEn: "Sidra Cleaning Services", nameAr: "سدرة لخدمات التنظيف" },
          shops: [{ key: "sidra-mart", nameEn: "Sidra Mart", nameAr: "سدرة مارت" }],
          cards: { payableNow: 92, due: 92, coming: 46, nextAt: "2026-12-08T10:12:00.000Z", paidOut: 0, orders: 3 },
          bank: { bankName: "Qatar National Bank", accountName: "Sidra Cleaning Services W.L.L.", iban: "QA58 QNBA 0000 0000 0000 0012 3456 7", swift: "QNBAQAQA" },
          lastPayout: null,
        },
      ],
      recent: [],
    },
  },
  {
    method: "post",
    path: "/api/v1/payouts",
    tag: "Wallets",
    access: "wallets.manage",
    summary: "Record a payout: Cleany paid a company its card money by bank transfer (a payout row in its main wallet; the company is told by its bell and an email)",
    description: "`amount` up to the company's `payableNow`; `reference`: the bank's reference of the transfer; `paidOn` (YYYY-MM-DD, Qatar): the day it was made (today by default, never later); `note` optional. The company sees it in its wallet's history with a receipt; it goes in the audit log.",
    body: { companyId: "…", amount: 92, reference: "QNB-TRF-55120", paidOn: "2026-11-24", note: "November card sales" },
    example: {
      payout: { id: "…", ref: "TX-2026-00112", company: { id: "…", ref: "CP-2026-0001", nameEn: "Sidra Cleaning Services", nameAr: "سدرة لخدمات التنظيف" }, amount: 92, reference: "QNB-TRF-55120", paidOn: "2026-11-24", note: "November card sales", by: "Sara", at: "…" },
      cards: { payableNow: 0, due: 92, coming: 46, nextAt: "2026-12-08T10:12:00.000Z", paidOut: 92, orders: 3 },
    },
    errors: [["COMPANY_NOT_FOUND", "No such company"], ["NOTHING_TO_PAY", "Cleany owes it nothing now"], ["PAYOUT_TOO_MUCH", "More than it's owed now"], ["INVALID_DATE", "`paidOn` after today"]],
  },
  { method: "get", path: "/api/v1/wallets/settings", tag: "Wallets", access: "wallets.view", summary: "The activation amount, the smallest transfer, how many can wait at once, the low-balance alert and Cleany's bank details", example: { activationAmount: 500, minDeposit: 100, maxPendingTransfers: 3, lowBalance: 100, methods: ["bank_transfer"], bank: { bank: "Qatar National Bank", name: "Cleany Facility Services W.L.L.", iban: "QA…", swift: "QNBAQAQA" } } },
  {
    method: "put",
    path: "/api/v1/wallets/settings",
    tag: "Wallets",
    access: "wallets.manage",
    summary: "Change the wallet settings",
    body: { activationAmount: 500, minDeposit: 100, maxPendingTransfers: 3, lowBalance: 100, bank: { bank: "Qatar National Bank", name: "Cleany Facility Services W.L.L.", iban: "QA58DOHB00001234567890ABCDEFG", swift: "QNBAQAQA" } },
    errors: [
      ["IBAN_INVALID", "Not a Qatari IBAN"],
      ["SWIFT_INVALID", "Not a SWIFT code"],
    ],
  },

  // ---------------------------------------------------------------- operations
  {
    method: "get",
    path: "/api/v1/schedule",
    tag: "Operations",
    access: "schedule.view",
    summary: "The schedule of any company's team, to oversee it (Cleany's own by default): the company's hours each day, each member's shift and their jobs and site visits",
    description: "Query: `companyId` (Cleany's own company, or a partner with a verified agreement), `from`, `days` (up to 31). Each company changes its own team, hours and schedule in its company dashboard (the Companies API).",
    example: {
      companyId: "…",
      companies: [{ id: "…", cleany: true, nameEn: "Cleany", ref: "CLEANY" }],
      from: "2026-11-15",
      days: ["2026-11-15"],
      open: [{ day: "2026-11-15", hours: { from: "08:00", to: "20:00" }, holiday: false }],
      members: [{ id: "…", name: "Ana Reyes", days: [{ day: "2026-11-15", shift: { from: "08:00", to: "17:00", special: false }, items: [] }] }],
    },
    errors: [["COMPANY_NOT_FOUND", "No such company, or it has no team yet"]],
  },
  {"method":"get","path":"/api/v1/bookings","tag":"Operations","access":"bookings.view","summary":"Every company's bookings (Cleany's own included), to oversee them: tabs, filters, search, sort and pages, with each tab's count","description":"Query: `tab` (all · new: waiting for the company, a cancellation request included · upcoming · active: today or under way · past), `status`, `companyId`, `memberId` (one customer's), `category`, `from` / `to` (the visit's day), `q` (reference, customer name or phone), `sort` (newest · oldest · visit), `page`, `pageSize` (up to 100). The tabs are the companies' own Orders tabs.","example":{"items":[{"id":"…","ref":"CLN-40012","status":"confirmed","company":{"id":"…","cleany":false,"nameEn":"Sidra Cleaning"},"customer":{"name":"Aisha","phone":"+97455550101"},"startAt":"…","total":135.9,"paymentStatus":"due","cancelPending":false}],"total":9,"page":1,"pageSize":20,"counts":{"all":9,"new":2,"upcoming":2,"active":0,"past":5}}},
  {"method":"get","path":"/api/v1/bookings/filters","tag":"Operations","access":"bookings.view","summary":"The Bookings filters' choices: companies with bookings (Cleany first) and the service categories","example":{"companies":[{"id":"…","cleany":true,"nameEn":"Cleany","nameAr":"كليني"}],"categories":[{"key":"residential_cleaning","nameEn":"Residential cleaning"}]}},
  {"method":"get","path":"/api/v1/bookings/{id}","tag":"Operations","access":"bookings.view","summary":"One booking as the company sees it (its order fee included), with the company and the customer's cancellation request","example":{"order":{"ref":"CLN-40012","status":"confirmed"},"company":{"id":"…","cleany":false,"nameEn":"Sidra Cleaning"},"cancellation":{"id":"…","reason":"plans","fee":0,"status":"pending"},"lines":[],"team":[],"payments":[],"events":[]},"errors":[["BOOKING_NOT_FOUND","No such booking"]]},
  {"method":"get","path":"/api/v1/cancellations","tag":"Operations","access":"bookings.view","summary":"Customers' cancellation requests: waiting (the visit soonest first), accepted, declined, closed at the visit; with each one's count","description":"Query: `status` (pending · accepted · declined · lapsed · all), `q` (reference, customer name or phone), `page`, `pageSize`.","example":{"items":[{"id":"…","bookingId":"…","ref":"CLN-40037","company":{"nameEn":"Sidra Cleaning"},"reason":"plans","feePct":0,"fee":0,"status":"pending","visit":"…","decidedBy":null}],"total":1,"page":1,"pageSize":20,"counts":{"pending":1,"accepted":3,"declined":1,"lapsed":0,"all":5}}},
  {"method":"post","path":"/api/v1/cancellations/{id}/decision","tag":"Operations","access":"bookings.refund","summary":"Answer a cancellation request a company left waiting: accept (cancelled, the team freed, the order fee back to the company) or decline (the visit goes ahead)","description":"The customer is told, and the company gets a notice that Cleany's team answered. Recorded in the audit log.","body":{"decision":"accept","note":"Accepted on the company's behalf"},"errors":[["NO_CANCEL_REQUEST","Not waiting any more (answered, or closed at the visit)"]]},
  {"method":"get","path":"/api/v1/reviews","tag":"Customers","access":"reviews.manage","summary":"Customers' reviews of every company, waiting ones first: by status, company, rating, search; with each status' count","description":"Query: `status` (all · pending_moderation: a comment with a link · published · hidden), `companyId`, `rating`, `q` (booking reference, customer, comment), `page`, `pageSize`. `sort`: queue (waiting first, then newest; the default) · newest · oldest · highest · lowest.","example":{"items":[{"id":"…","booking":{"id":"…","ref":"CLN-40012"},"company":{"nameEn":"Sidra Cleaning"},"customer":"Aisha","rating":5,"tags":["On time"],"comment":"Great team","reply":null,"status":"published"}],"total":1,"page":1,"pageSize":20,"counts":{"all":1,"pending_moderation":0,"published":1,"hidden":0}}},
  {"method":"patch","path":"/api/v1/reviews/{id}","tag":"Customers","access":"reviews.manage","summary":"Publish a review (customers see it) or hide it (kept, unseen); recorded in the audit log","body":{"status":"hidden"},"errors":[["REVIEW_NOT_FOUND","No such review"]]},
  {"method":"get","path":"/api/v1/support-requests","tag":"Operations","access":"supportRequests.manage","summary":"Customers' support requests, latest activity first: by status (open by default) and type, with each status' count; `waiting` when the customer wrote last","description":"Query: `status` (open · in_review · resolved · all), `type` (booking · team · late · quality · damage · payment · shop_order · app · account · other), `q` (SR-1001, booking or shop order reference, customer name, phone or email), `page`, `pageSize`. `sort`: activity (latest activity first; the default) · newest · oldest. Cleany Mart, after delivery 8: `shopOrder` ({ id, ref, status, store { key, nameEn, nameAr } }; null: none): a complaint about a shop order, which the company that runs its shop reads on the order (never the internal notes).","example":{"items":[{"id":"…","ref":"SR-1001","type":"damage","status":"open","customer":{"name":"Aisha","callBack":"+97455550199"},"booking":null,"shopOrder":null,"photos":1,"waiting":true}],"total":1,"page":1,"pageSize":20,"counts":{"open":1,"in_review":0,"resolved":0,"all":1}}},
  {"method":"get","path":"/api/v1/support-requests/{id}","tag":"Operations","access":"supportRequests.manage","summary":"One request: the customer, the booking and company, the photos and the conversation with internal notes","errors":[["REQUEST_NOT_FOUND","No such request"]]},
  {"method":"post","path":"/api/v1/support-requests/{id}/messages","tag":"Operations","access":"supportRequests.manage","summary":"Reply (the customer is told in the app, by push and email), add an internal note (`internal: true`), change the status and/or set the resolution","description":"`resolution`: reclean · refund · partial_refund · credit · explained · no_action · other (null clears it; the customer sees it). A reply's photos from the customer are on its event (`events[].photos`).","body":{"body":"Sorry about that: we have asked the team.","internal":false,"status":"resolved","resolution":"reclean"},"errors":[["REQUEST_NOT_FOUND","No such request"],["VALIDATION_ERROR","Nothing to send"]]},
  {"method":"get","path":"/api/v1/support-requests/{id}/photos/{photoId}","tag":"Operations","access":"supportRequests.manage","summary":"A request's photo (WebP, private)","errors":[["FILE_NOT_FOUND","No such photo"]]},
  {"method":"get","path":"/api/v1/companies/{id}/wallet/history","tag":"Wallets","access":"wallets.view","summary":"A company's wallet history, month by month","description":"Query: `month` (YYYY-MM), `kind` (deposit · move · order_fee · order_payment · payout · refund · adjustment · promotion: a paid promotion, from the main wallet), `wallet` (main or a category's key), `status`, `page`, `pageSize`. `months`: each month's money in and out (successful rows; moves stay inside the wallets). `payableAt`: a shop's card sale, when Cleany can pay it out (Mart delivery 8; null for other rows); `paidOn`: a payout's day.","example":{"months":[{"month":"2026-11","in":500,"out":251.41,"count":17}],"items":[{"id":"…","ref":"TX-2026-00057","kind":"order_fee","method":"wallet","amount":-16.29,"status":"successful","wallet":{"key":"residential_cleaning","nameEn":"Residential Cleaning"},"booking":{"id":"…","ref":"CLN-40012","total":108.6,"pct":15},"receipt":true}],"total":30,"page":1,"pageSize":20,"pages":2},"errors":[["COMPANY_NOT_FOUND","No such company"]]},
  {"method":"get","path":"/api/v1/companies/{id}/wallet/history/{txId}/receipt","tag":"Wallets","access":"wallets.view","summary":"A successful row's printable receipt (HTML)","errors":[["TX_NOT_FOUND","Not this company's"],["NO_RECEIPT","Not a successful row"]]},
  {"method":"post","path":"/api/v1/companies/{id}/wallet/adjustments","tag":"Wallets","access":"wallets.manage","summary":"Credit (+) or debit (−) a company's main wallet or a category's, with the reason: in its history and bell, and the audit log","body":{"amount":-25,"category":"residential_cleaning","reason":"Order fee charged twice on CLN-40012"},"example":{"id":"…","ref":"TX-2026-00058"},"errors":[["NO_WALLET","Cleany's own company"],["CATEGORY_NOT_FOUND","No such category"],["COMPANY_NOT_FOUND","No such company"]]},
  {"method":"get","path":"/api/v1/app-home","tag":"Customer app","access":"appContent.manage","summary":"The app's Home: the categories in order (shown or hidden), the next free times pop-up's rules and the Shop switches; with the categories' names","example":{"home":{"categories":[{"key":"residential_cleaning","visible":true},{"key":"pest_control","visible":false}],"nextAvailable":{"enabled":true,"when":"open","who":"no_upcoming","everyDays":1,"aheadDays":3,"max":4},"shop":{"enabled":true,"homeBanner":true}},"categories":[{"key":"residential_cleaning","nameEn":"Residential Cleaning","nameAr":"تنظيف المنازل","active":true}],"updatedAt":null}},
  {"method":"put","path":"/api/v1/app-home","tag":"Customer app","access":"appContent.manage","summary":"Save the app's Home (the app reads it at GET /api/v1/app/config): `when` open · browse, `who` all · no_upcoming, `everyDays` 1 · 3 · 7, `aheadDays` 3 · 7 · 14, `max` (how many free times the pop-up shows) 2 · 3 · 4 · 6","body":{"categories":[{"key":"residential_cleaning","visible":true},{"key":"pest_control","visible":false}],"nextAvailable":{"enabled":true,"when":"open","who":"no_upcoming","everyDays":1,"aheadDays":3,"max":4},"shop":{"enabled":true,"homeBanner":true}},"errors":[["NO_CATEGORY","No category shown"]]},
  {"method":"get","path":"/api/v1/app-updates","tag":"Customer app","access":"appContent.manage","summary":"Offers, news and tips: by stage (draft · scheduled · live · ended · all) and kind, pinned first, with each stage's count","description":"Query: `stage`, `kind` (offer · news · tip), `q`, `page`, `pageSize`. The picture: POST /api/v1/attachments with ownerType app_update, purpose photo.","example":{"items":[{"id":"…","kind":"offer","titleEn":"10% off deep cleaning","titleAr":"خصم 10% على التنظيف العميق","bodyEn":"This week only.","bodyAr":"هذا الأسبوع فقط.","link":{"kind":"book","value":"residential_cleaning"},"buttonEn":"Book now","buttonAr":"احجز الآن","company":{"id":"…","nameEn":"Sparkle Co.","nameAr":"سباركل"},"startsAt":"2026-11-15T05:00:00.000Z","endsAt":"2026-11-22T05:00:00.000Z","status":"published","pinned":true,"stage":"live","photo":null}],"total":1,"page":1,"pageSize":20,"counts":{"all":1,"draft":0,"scheduled":0,"live":1,"ended":0}}},
  {"method":"post","path":"/api/v1/app-updates","tag":"Customer app","access":"appContent.manage","summary":"Add an offer, news item or tip (a draft unless `status: published`); the link: a category's page or Book now (`book`; both: its key), a company's id, or an https:// address","description":"`buttonEn` / `buttonAr` (up to 30 characters; empty: the app's own words). `companyId`: the company the offer is from, with a category or Book now link only.","body":{"kind":"offer","titleEn":"10% off deep cleaning","titleAr":"خصم 10% على التنظيف العميق","bodyEn":"This week only.","bodyAr":"هذا الأسبوع فقط.","link":{"kind":"book","value":"residential_cleaning"},"buttonEn":"Book now","buttonAr":"احجز الآن","companyId":null,"startsAt":"2026-11-15T05:00:00.000Z","endsAt":"2026-11-22T05:00:00.000Z","status":"published","pinned":true},"errors":[["LINK_NOT_FOUND","The link leads nowhere"],["BAD_DATES","Ends before it starts"]]},
  {"method":"get","path":"/api/v1/app-updates/{id}","tag":"Customer app","access":"appContent.manage","summary":"One item","errors":[["UPDATE_NOT_FOUND","No such item"]]},
  {"method":"patch","path":"/api/v1/app-updates/{id}","tag":"Customer app","access":"appContent.manage","summary":"Change an item (any of the fields; `status` publishes it or takes it back to a draft)","body":{"status":"draft"},"errors":[["UPDATE_NOT_FOUND","No such item"],["LINK_NOT_FOUND","The link leads nowhere"],["BAD_DATES","Ends before it starts"]]},
  {"method":"delete","path":"/api/v1/app-updates/{id}","tag":"Customer app","access":"appContent.manage","summary":"Delete an item (gone from the app at once)","errors":[["UPDATE_NOT_FOUND","No such item"]]},
  {"method":"get","path":"/api/v1/shop/stores","tag":"Cleany Shop","access":"shop.view","summary":"Shops (C170): Cleany's own and partner shops such as Lulu, in the app's order, each with the company that runs it, its fee, hours, minimum, counts, logo and cover","description":"Each partner shop is run by one partner company: its owners and managers accept its orders and deliver them with their own team in the Team app (Companies API /shop/orders), and Cleany's order fee (`commissionPct` of the products) comes from the company's main wallet when it accepts an order (given back if cancelled). `cleany`: Cleany's own shop (`settings` null: its delivery settings are GET /shop/settings without `store`). `openNow`: taking orders now (the Shop switch, the shop in the app, the hours). Cleany Mart: `status` setup · active · suspended · closed (Cleany sets it with PATCH; a new shop starts in setup); `live`: in the customer app now (active, and its company onboarded and active); `readiness`: what it needs before it can be made active (`checks`: company, branch, products (one on, in stock), logo, annex (Mart step 6: its company's agreement in force has the Cleany Mart annex); null: not needed, as for Cleany's own shop). Logo and cover: POST /api/v1/attachments with ownerType shop_store, the shop's `uuid`, purpose logo (square) or cover (3:1). `bigBrand` (Mart step 3): one of the big brands (the app's Mart page shows them in a row).","example":[{"uuid":"…","key":"lulu","cleany":false,"company":{"id":"…","nameEn":"Lulu Group","nameAr":"…","kind":"partner"},"nameEn":"Lulu Hypermarket","nameAr":"لولو هايبرماركت","taglineEn":"Household essentials at everyday prices","taglineAr":"…","promoEn":"Up to 25% off","promoAr":"…","tagsEn":["Cleaning","Tools"],"tagsAr":["تنظيف","أدوات"],"etaMin":35,"etaMax":50,"minOrder":40,"commissionPct":10,"opensAt":"07:00","closesAt":"23:00","sortOrder":10,"bigBrand":false,"status":"active","statusReason":null,"statusAt":"…","active":true,"live":true,"readiness":{"ready":true,"missing":[],"checks":{"company":true,"branch":true,"products":true,"logo":true,"annex":true}},"openNow":true,"logo":null,"cover":null,"products":42,"openOrders":3,"orders":120,"settings":{"fee":12,"freeOver":100,"freeAll":false,"standardDays":1,"maxPerProduct":10,"capacity":0,"closedDays":[]}}]},
  {"method": "post", "path": "/api/v1/shop/stores", "tag": "Cleany Shop", "access": "shop.manage (a new company: shop.add too)", "summary": "Add a partner shop, run by a partner company or (Cleany Mart step 6) a new company added with it; its first branch can come with it (it starts in setup: make it active once it's ready)", "description": "`key`: the id the app sees (lower-case letters, digits and dashes; can't change). `commissionPct`: Cleany's order fee (the company's commission by default). `opensAt` / `closesAt`: ordering hours each day, Qatar time (both null: all day; closing before opening runs past midnight). `etaMin` / `etaMax`: minutes (both, or neither). Its delivery settings: PUT /shop/settings?store=… `bigBrand` (Mart step 3): one of the big brands, in the app's \"Big brands near you\" row. Cleany Mart step 6: `company` instead of `companyId` (shop.add, the super admin by default) adds a new company that only runs this shop (no cleaning services): approved, its contact person its owner with the welcome email to set a password (`message` quoted in it); it then signs the agreement with the Cleany Mart annex and funds its wallet. Its documents: POST /companies/{id}/documents. `branch`: its first branch (POST /shop/branches' fields without `store`). The company is told in its bell (shop_added), and its timeline gets shop_added.", "body": {"key": "al-meera", "company": {"legalName": "Al Meera Consumer Goods Q.P.S.C.", "nameEn": "Al Meera", "nameAr": "الميرة", "crNumber": "12345", "city": "doha", "address": "Salwa Road", "contactName": "Ahmed Al-Sulaiti", "contactTitle": "Operations manager", "contactPhone": "+974 5555 1234", "contactEmail": "ahmed@almeera.qa", "lang": "en", "message": ""}, "branch": {"nameEn": "Salwa Road", "area": "al_aziziya", "address": "Salwa Road", "phone": "+974 4444 1234"}, "nameEn": "Al Meera", "nameAr": "الميرة", "commissionPct": 10, "sortOrder": 20}, "example": {"uuid": "…", "key": "lulu", "cleany": false, "company": {"id": "…", "nameEn": "Lulu Group", "nameAr": "…", "kind": "partner"}, "nameEn": "Lulu Hypermarket", "nameAr": "لولو هايبرماركت", "taglineEn": "Household essentials at everyday prices", "taglineAr": "…", "promoEn": "Up to 25% off", "promoAr": "…", "tagsEn": ["Cleaning", "Tools"], "tagsAr": ["تنظيف", "أدوات"], "etaMin": 35, "etaMax": 50, "minOrder": 40, "commissionPct": 10, "opensAt": "07:00", "closesAt": "23:00", "sortOrder": 10, "bigBrand": true, "status": "active", "statusReason": null, "statusAt": "…", "active": true, "live": true, "readiness": {"ready": true, "missing": [], "checks": {"company": true, "branch": true, "products": true, "logo": true, "annex": true}}, "openNow": true, "logo": null, "cover": null, "products": 42, "openOrders": 3, "orders": 120, "settings": {"fee": 12, "freeOver": 100, "freeAll": false, "standardDays": 1, "maxPerProduct": 10, "capacity": 0, "closedDays": []}}, "errors": [["STORE_KEY_TAKEN", "Another shop has this id"], ["COMPANY_NOT_FOUND", "Not a partner company"], ["PERMISSION_DENIED", "A new company needs shop.add"], ["EMAIL_IN_USE", "The contact email is another company's"], ["CR_TAKEN", "A company with this CR number is on Cleany"], ["AREA_NOT_FOUND", "The branch's area isn't one Cleany serves"]]},
  {"method":"get","path":"/api/v1/shop/store-companies","tag":"Cleany Shop","access":"shop.manage","summary":"The partner companies a shop can be run by (for the shop's form), with how many shops each runs","example":[{"id":"…","nameEn":"Sidra Cleaning Services","nameAr":"سدرة","partnerStatus":"active","accountStatus":"active","stores":1}]},
  {"method":"get","path":"/api/v1/shop/stores/{key}","tag":"Cleany Shop","access":"shop.view","summary":"One shop","example":{"uuid":"…","key":"lulu","cleany":false,"company":{"id":"…","nameEn":"Lulu Group","nameAr":"…","kind":"partner"},"nameEn":"Lulu Hypermarket","nameAr":"لولو هايبرماركت","taglineEn":"Household essentials at everyday prices","taglineAr":"…","promoEn":"Up to 25% off","promoAr":"…","tagsEn":["Cleaning","Tools"],"tagsAr":["تنظيف","أدوات"],"etaMin":35,"etaMax":50,"minOrder":40,"commissionPct":10,"opensAt":"07:00","closesAt":"23:00","sortOrder":10,"bigBrand":false,"status":"active","statusReason":null,"statusAt":"…","active":true,"live":true,"readiness":{"ready":true,"missing":[],"checks":{"company":true,"branch":true,"products":true,"logo":true,"annex":true}},"openNow":true,"logo":null,"cover":null,"products":42,"openOrders":3,"orders":120,"settings":{"fee":12,"freeOver":100,"freeAll":false,"standardDays":1,"maxPerProduct":10,"capacity":0,"closedDays":[]}},"errors":[["STORE_NOT_FOUND","No such shop"]]},
  {"method":"patch","path":"/api/v1/shop/stores/{key}","tag":"Cleany Shop","access":"shop.manage","summary":"Change a shop (any field), or its status: setup · active · suspended · closed","description":"`companyId`: another partner company, only before the shop has orders. Cleany's shop keeps Cleany's company and no fee. `status` (Cleany Mart): active puts it in the app once it's ready (`readiness`); suspended or closed takes it out (no new orders, the open ones go on), with `statusReason` shown to its company; the company is told in its bell. `active: true / false` is kept for older callers (active / suspended). `reviewProducts` (Mart step 2): its new products wait for Cleany's review before they show (Products & stock -> review). `bigBrand` (Mart step 3): one of the big brands (the app's Mart page shows them in a row).","body":{"status":"suspended","statusReason":"Documents to renew","commissionPct":12,"reviewProducts":true,"bigBrand":true},"errors":[["STORE_NOT_FOUND","No such shop"],["STORE_NOT_READY","Not ready to be active: `details.missing` (company, branch, products, logo, annex)"],["STORE_HAS_ORDERS","It has orders: its company can't change"],["CLEANY_STORE","Cleany's shop stays Cleany's company's"],["COMPANY_NOT_FOUND","Not a partner company"]]},
  {"method":"delete","path":"/api/v1/shop/stores/{key}","tag":"Cleany Shop","access":"shop.manage","summary":"Remove a partner shop (gone from the app; its products off and out of baskets; its orders kept)","errors":[["STORE_NOT_FOUND","No such shop"],["STORE_BUSY","Orders still under way"],["CLEANY_STORE","Cleany's shop can't be removed (switch it off)"]]},
  {"method":"get","path":"/api/v1/shop/categories","tag":"Cleany Mart","access":"shop.view","summary":"A shop's own categories in its order, with their subcategories","description":"`store`: the shop (none: Cleany's). Each shop has its own categories (Cleany Mart): its company adds, names, orders, switches off and removes them in its company dashboard; Cleany's team keeps Cleany's own shop's and can change any shop's here. A product's `category` is one of its shop's, by its `key`. The app shows the categories that are on, not hidden by Cleany (`cleanyHidden`; why: `hiddenNote`) and have products in the app (Cleany's own shop: its empty ones too), with their subcategories that are on and have products; a category switched off or hidden takes its products out of the app. `products`: its products in the app (a product's sizes once); `allProducts`: every one.","query":["store"],"example":[{"id":"…","store":"sidra-mart","key":"cleaning_tools","nameEn":"Sponges & Tools","nameAr":"الإسفنج والأدوات","descEn":"Sponges, cloths and brushes.","descAr":"إسفنج ومناديل وفرش.","icon":"brush","tint":"#80612f","photo":null,"sortOrder":4,"active":true,"cleanyHidden":false,"hiddenNote":null,"products":3,"allProducts":3,"subcategories":[{"id":"…","category":"cleaning_tools","nameEn":"Mops","nameAr":"ممسحات","sortOrder":0,"active":true,"products":3}]}]},
  {"method":"post","path":"/api/v1/shop/categories","tag":"Cleany Mart","access":"shop.manage","summary":"Add a category to a shop","description":"`store`: the shop (none: Cleany's). At the end of the shop's order unless `sortOrder`; its `key` is made from the English name unless given (unique in the shop). Its photo: POST /api/v1/attachments with ownerType shop_category, the category's `id`, purpose photo.","body":{"store":"sidra-mart","nameEn":"Floor Care","nameAr":"العناية بالأرضيات","icon":"brush","tint":"#80612f"},"example":{"id":"…","store":"sidra-mart","key":"floor_care","nameEn":"Floor Care","nameAr":"العناية بالأرضيات","descEn":"","descAr":"","icon":"brush","tint":"#80612f","photo":null,"sortOrder":6,"active":true,"cleanyHidden":false,"hiddenNote":null,"products":0,"allProducts":0,"subcategories":[]},"errors":[["STORE_NOT_FOUND","No such shop"],["CATEGORY_KEY_TAKEN","The shop has a category with this key"]]},
  {"method":"patch","path":"/api/v1/shop/categories/{key}","tag":"Cleany Mart","access":"shop.manage","summary":"Change a category (names, descriptions, place, the app tile's icon and colour; `active: false` takes it and its products out of the app)","description":"`{key}`: the category's `id` (or, as before, the key of one of Cleany's own shop's). Its photo: POST /api/v1/attachments with ownerType shop_category, the category's `id`, purpose photo.","body":{"nameEn":"Cleaning Solutions","active":true,"icon":"spray","tint":"#3e7c6b"},"example":{"id":"…","store":"sidra-mart","key":"cleaning_tools","nameEn":"Sponges & Tools","nameAr":"الإسفنج والأدوات","descEn":"Sponges, cloths and brushes.","descAr":"إسفنج ومناديل وفرش.","icon":"brush","tint":"#80612f","photo":null,"sortOrder":4,"active":true,"cleanyHidden":false,"hiddenNote":null,"products":3,"allProducts":3,"subcategories":[{"id":"…","category":"cleaning_tools","nameEn":"Mops","nameAr":"ممسحات","sortOrder":0,"active":true,"products":3}]},"errors":[["SHOP_CATEGORY_NOT_FOUND","No such category"]]},
  {"method":"delete","path":"/api/v1/shop/categories/{key}","tag":"Cleany Mart","access":"shop.manage","summary":"Remove a category with no products in it (its subcategories go too)","description":"`{key}`: the category's `id` (or the key of one of Cleany's own shop's).","example":{"ok":true},"errors":[["CATEGORY_IN_USE","Products are in it (`details.products`): move them to another category first, or switch it off"],["SHOP_CATEGORY_NOT_FOUND","No such category"]]},
  {"method":"post","path":"/api/v1/shop/categories/{key}/moderate","tag":"Cleany Mart","access":"shop.manage","summary":"Cleany's review: hide a shop's category from the app (it and its products), or show it again; its company is told","description":"`note`: why (hide): its company sees it.","body":{"action":"hide","note":"Not a cleaning category"},"example":{"id":"…","store":"sidra-mart","key":"cleaning_tools","nameEn":"Sponges & Tools","nameAr":"الإسفنج والأدوات","descEn":"Sponges, cloths and brushes.","descAr":"إسفنج ومناديل وفرش.","icon":"brush","tint":"#80612f","photo":null,"sortOrder":4,"active":true,"cleanyHidden":true,"hiddenNote":"Not a cleaning category","products":3,"allProducts":3,"subcategories":[{"id":"…","category":"cleaning_tools","nameEn":"Mops","nameAr":"ممسحات","sortOrder":0,"active":true,"products":3}]},"errors":[["SHOP_CATEGORY_NOT_FOUND","No such category"]]},
  {"method":"put","path":"/api/v1/shop/categories/order","tag":"Cleany Mart","access":"shop.manage","summary":"Put a shop's categories in a new order (every one of them, by id)","body":{"store":"sidra-mart","ids":["…","…"]},"example":[{"id":"…","store":"sidra-mart","key":"cleaning_tools","nameEn":"Sponges & Tools","nameAr":"الإسفنج والأدوات","descEn":"Sponges, cloths and brushes.","descAr":"إسفنج ومناديل وفرش.","icon":"brush","tint":"#80612f","photo":null,"sortOrder":4,"active":true,"cleanyHidden":false,"hiddenNote":null,"products":3,"allProducts":3,"subcategories":[{"id":"…","category":"cleaning_tools","nameEn":"Mops","nameAr":"ممسحات","sortOrder":0,"active":true,"products":3}]}],"errors":[["VALIDATION_ERROR","Not each of the shop's categories once"],["STORE_NOT_FOUND","No such shop"]]},
  {"method":"get","path":"/api/v1/shop/areas","tag":"Cleany Mart","access":"shop.view","summary":"The areas Cleany serves (a branch's area and delivery zones)","example":[{"key":"al_wakrah","nameEn":"Al Wakra","nameAr":"الوكرة"}]},
  {"method":"get","path":"/api/v1/shop/branches","tag":"Cleany Mart","access":"shop.view","summary":"A shop's branches, the main one first","description":"`store`: the shop (none: Cleany's). A branch delivers to its `zones` (no zones: every area) and, with a `radiusKm` (Mart step 3), within so many km of its map pin. An order goes out from the branch that delivers to the address, is open, is nearest and has everything in stock (`prepMinutes` and the distance give the arrival time); a shop without branches delivers to every area. After delivery 8, `largeOrder`: `{ fromItems, extraMinutes }` (null: none): a basket of `fromItems` items or more takes `extraMinutes` more to get ready, added to a delivery now's arrival time (the customer is told why; delivery windows don't change).","query":["store"],"example":[{"id":"…","store":"sidra-mart","nameEn":"Al Wakra","nameAr":"الوكرة","area":{"key":"al_wakrah","nameEn":"Al Wakra","nameAr":"الوكرة"},"address":"Building 12, Street 340","location":{"lat":25.1659,"lng":51.5976},"phone":"+97444001234","zones":[{"key":"al_wakrah","nameEn":"Al Wakra","nameAr":"الوكرة"}],"radiusKm":15,"opensAt":"08:00","closesAt":"22:00","openNow":true,"prepMinutes":20,"largeOrder":{"fromItems":20,"extraMinutes":15},"main":true,"sortOrder":0,"active":true,"openOrders":0,"orders":0,"createdAt":"…","updatedAt":"…"}]},
  {"method":"post","path":"/api/v1/shop/branches","tag":"Cleany Mart","access":"shop.manage","summary":"Add a branch to a shop (its first one is its main one)","description":"`area`: the area it's in; `zones`: the areas it delivers to (service area keys; empty: every area); `location`: its map pin (in Qatar); `phone`: +974 and 8 digits; `opensAt` / `closesAt`: both or neither (all day). `radiusKm` (Mart step 3): it delivers within so many km of its pin (0.5–100; needs `location`; null: no limit, its zones decide). `largeOrder` (after delivery 8): `{ fromItems (2–1000), extraMinutes (5–240) }`, or null for none.","body":{"store":"sidra-mart","nameEn":"Al Wakra","nameAr":"الوكرة","area":"al_wakrah","address":"Building 12, Street 340","location":{"lat":25.1659,"lng":51.5976},"phone":"+974 4400 1234","zones":["al_wakrah"],"radiusKm":8,"opensAt":"08:00","closesAt":"22:00","prepMinutes":20,"largeOrder":{"fromItems":20,"extraMinutes":15}},"example":{"id":"…","store":"sidra-mart","nameEn":"Al Wakra","nameAr":"الوكرة","area":{"key":"al_wakrah","nameEn":"Al Wakra","nameAr":"الوكرة"},"address":"Building 12, Street 340","location":{"lat":25.1659,"lng":51.5976},"phone":"+97444001234","zones":[{"key":"al_wakrah","nameEn":"Al Wakra","nameAr":"الوكرة"}],"radiusKm":8,"opensAt":"08:00","closesAt":"22:00","openNow":true,"prepMinutes":20,"largeOrder":{"fromItems":20,"extraMinutes":15},"main":true,"sortOrder":0,"active":true,"openOrders":0,"orders":0,"createdAt":"…","updatedAt":"…"},"errors":[["STORE_NOT_FOUND","No such shop"],["AREA_NOT_FOUND","Not an area Cleany serves (`details.areas`)"],["VALIDATION_ERROR","A radius without the map pin (`location`)"]]},
  {"method":"patch","path":"/api/v1/shop/branches/{id}","tag":"Cleany Mart","access":"shop.manage","summary":"Change a branch (`main: true` makes it the main one)","body":{"zones":["al_wakrah","old_airport"],"active":true,"radiusKm":8},"example":{"id":"…","store":"sidra-mart","nameEn":"Al Wakra","nameAr":"الوكرة","area":{"key":"al_wakrah","nameEn":"Al Wakra","nameAr":"الوكرة"},"address":"Building 12, Street 340","location":{"lat":25.1659,"lng":51.5976},"phone":"+97444001234","zones":[{"key":"al_wakrah","nameEn":"Al Wakra","nameAr":"الوكرة"}],"radiusKm":8,"opensAt":"08:00","closesAt":"22:00","openNow":true,"prepMinutes":20,"largeOrder":{"fromItems":20,"extraMinutes":15},"main":true,"sortOrder":0,"active":true,"openOrders":0,"orders":0,"createdAt":"…","updatedAt":"…"},"errors":[["BRANCH_NOT_FOUND","No such branch"],["AREA_NOT_FOUND","Not an area Cleany serves"]]},
  {"method":"delete","path":"/api/v1/shop/branches/{id}","tag":"Cleany Mart","access":"shop.manage","summary":"Remove a branch (the next one becomes the main one)","errors":[["BRANCH_BUSY","Orders under way from it"],["BRANCH_NOT_FOUND","No such branch"]]},
  {"method":"post","path":"/api/v1/shop/subcategories","tag":"Cleany Mart","access":"shop.manage","summary":"Add a subcategory to one of a shop's categories","description":"`category`: one of the shop's categories, by its key.","body":{"store":"sidra-mart","category":"cleaning_tools","nameEn":"Mops","nameAr":"ممسحات"},"example":{"id":"…","category":"cleaning_tools","nameEn":"Mops","nameAr":"ممسحات","sortOrder":0,"active":true,"products":3},"errors":[["SHOP_CATEGORY_NOT_FOUND","Not one of the shop's categories"]]},
  {"method":"patch","path":"/api/v1/shop/subcategories/{id}","tag":"Cleany Mart","access":"shop.manage","summary":"Change a subcategory","body":{"nameEn":"Mops & buckets","sortOrder":1},"example":{"id":"…","category":"cleaning_tools","nameEn":"Mops","nameAr":"ممسحات","sortOrder":0,"active":true,"products":3},"errors":[["SUBCATEGORY_NOT_FOUND","No such subcategory"]]},
  {"method":"delete","path":"/api/v1/shop/subcategories/{id}","tag":"Cleany Mart","access":"shop.manage","summary":"Remove a subcategory (its products stay, in the category)","errors":[["SUBCATEGORY_NOT_FOUND","No such subcategory"]]},
  {"method":"get","path":"/api/v1/shop/products","tag":"Cleany Shop","access":"shop.view","summary":"Products & stock: all · low (at or under its low-stock line) · out · inactive · review (a shop's new products waiting for Cleany) · hidden (hidden from the app by Cleany), with each one's count, how many sold, the pictures","description":"Query: `store` (one shop's, e.g. lulu; none: every shop's), `stock`, `category`, `q` (the names, search words, SKU, barcode, brand), `page`, `pageSize`. Each product: its `store { key, nameEn, nameAr }` and `wasPrice` (the price before a discount, struck through in the app; null: not on offer). The picture: POST /api/v1/attachments with ownerType shop_product, purpose photo; up to 5 more: purpose gallery. `sort`: shelf (the app's order; the default) · name · price · price_desc · stock (lowest first) · sold (most first) · newest.\n\nCleany Mart: `group` (its sizes and packs share it), `sku` (one per shop), `barcode`, `brandEn` / `brandAr`, `unit` (piece · bottle · can · bag · box · carton · pack · set · roll · litre · kg · metre), `warningEn` / `warningAr`, `sdsUrl` (its safety data sheet), `maxPerOrder` (null: the shop's limit), `review` (pending · approved · rejected, with Cleany's note) and `cleanyHidden` (POST /shop/products/{id}/moderate).","query":["store","stock","category","q","sort","page","pageSize"],"example":{"items":[{"id":"…","store":{"key":"cleany","nameEn":"Cleany Shop","nameAr":"متجر كليني"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"All-Purpose Degreaser","nameAr":"مزيل الدهون","sizeEn":"750 ml","sizeAr":"750 مل","price":18,"wasPrice":null,"stock":50,"lowStock":5,"descEn":"For hobs, hoods and greasy pans.","descAr":"…","howEn":"Spray, leave 2 minutes, wipe off.","howAr":"…","searchWords":"grease دهون","bestSeller":true,"usedByTeam":true,"sortOrder":1,"active":true,"stockState":"in","sold":12,"photo":null,"gallery":[],"group":null,"sku":"CL-DEG-750","barcode":"","brandEn":"Cleany","brandAr":"كليني","unit":"bottle","warningEn":"Irritating to eyes. Wear gloves.","warningAr":"مهيج للعينين. استخدم القفازات.","sdsUrl":"https://cleany.qa/sds/degreaser.pdf","maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null}}],"total":1,"page":1,"pageSize":50,"counts":{"all":18,"low":1,"out":1,"inactive":0,"review":0,"hidden":0}}},
  {"method":"post","path":"/api/v1/shop/products","tag":"Cleany Shop","access":"shop.manage","summary":"Add a product to a shop (its opening stock written as received, in `branch` or the shop's main one)","body":{"store":"cleany","wasPrice":null,"category":"kitchen_care","nameEn":"All-Purpose Degreaser","nameAr":"مزيل الدهون","sizeEn":"750 ml","sizeAr":"750 مل","price":18,"stock":50,"lowStock":5,"descEn":"For hobs, hoods and greasy pans.","descAr":"…","howEn":"Spray, leave 2 minutes, wipe off.","howAr":"…","searchWords":"grease دهون","bestSeller":true,"usedByTeam":true,"sortOrder":1,"active":true,"sku":"CL-DEG-750","brandEn":"Cleany","unit":"bottle","warningEn":"Irritating to eyes. Wear gloves.","sdsUrl":"https://cleany.qa/sds/degreaser.pdf","maxPerOrder":null},"description":"`usedByTeam`: \"Used by our team\" in the app. `store`: its shop (none: Cleany's; it can't move later). `wasPrice`: higher than `price`, or null. `variantOf`: another product's id: this one is another size or pack of it (one product in the app with a choice of sizes, each its own price, SKU and stock). `branch`: where the opening stock is (a shop with branches). Added by Cleany's team, it's approved (in the app at once). `offer` (Mart delivery 7 part 5): Buy X, get Y free, `{ buy, get, from?, to? }` (1 to 10 each; `from`/`to` YYYY-MM-DD, Qatar days, both counted; none: from now, until it's taken off; `null` takes it off): every buy + get units in a basket, get are free. One offer at a time: it ends `wasPrice`, and a `wasPrice` ends it (both at once: VALIDATION_ERROR). Products show it as `offer { buy, get, from, to, on (today), text { en, ar } }`; the change log records it.","example":{"id":"…","store":{"key":"cleany","nameEn":"Cleany Shop","nameAr":"متجر كليني"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"All-Purpose Degreaser","nameAr":"مزيل الدهون","sizeEn":"750 ml","sizeAr":"750 مل","price":18,"wasPrice":null,"stock":50,"lowStock":5,"descEn":"For hobs, hoods and greasy pans.","descAr":"…","howEn":"Spray, leave 2 minutes, wipe off.","howAr":"…","searchWords":"grease دهون","bestSeller":true,"usedByTeam":true,"sortOrder":1,"active":true,"stockState":"in","sold":12,"photo":null,"gallery":[],"group":null,"sku":"CL-DEG-750","barcode":"","brandEn":"Cleany","brandAr":"كليني","unit":"bottle","warningEn":"Irritating to eyes. Wear gloves.","warningAr":"مهيج للعينين. استخدم القفازات.","sdsUrl":"https://cleany.qa/sds/degreaser.pdf","maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"moves":[{"id":"…","change":24,"stockAfter":50,"reason":"received","order":null,"note":"Delivery from the supplier","by":"Cleany Admin","branch":null,"at":"…"}],"variants":[{"id":"…","nameEn":"All-Purpose Degreaser","sizeEn":"5 L","sizeAr":"5 لتر","price":95,"stock":8,"active":true}],"branches":[]},"errors":[["SHOP_CATEGORY_NOT_FOUND","No such category"],["STORE_NOT_FOUND","No such shop"],["SKU_TAKEN","Another product of the shop has this SKU"],["VARIANT_NOT_FOUND","`variantOf` isn't one of the shop's products"],["BRANCH_NOT_FOUND","Not one of the shop's branches"]]},
  {"method":"get","path":"/api/v1/shop/products/{id}","tag":"Cleany Shop","access":"shop.view","summary":"One product with its last 30 stock changes (an order, a cancelled order, a count, a delivery, damage, an import, a transfer), its other sizes and packs (`variants`) and each branch's stock (`branches`)","example":{"id":"…","store":{"key":"cleany","nameEn":"Cleany Shop","nameAr":"متجر كليني"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"All-Purpose Degreaser","nameAr":"مزيل الدهون","sizeEn":"750 ml","sizeAr":"750 مل","price":18,"wasPrice":null,"stock":50,"lowStock":5,"descEn":"For hobs, hoods and greasy pans.","descAr":"…","howEn":"Spray, leave 2 minutes, wipe off.","howAr":"…","searchWords":"grease دهون","bestSeller":true,"usedByTeam":true,"sortOrder":1,"active":true,"stockState":"in","sold":12,"photo":null,"gallery":[],"group":null,"sku":"CL-DEG-750","barcode":"","brandEn":"Cleany","brandAr":"كليني","unit":"bottle","warningEn":"Irritating to eyes. Wear gloves.","warningAr":"مهيج للعينين. استخدم القفازات.","sdsUrl":"https://cleany.qa/sds/degreaser.pdf","maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"moves":[{"id":"…","change":24,"stockAfter":50,"reason":"received","order":null,"note":"Delivery from the supplier","by":"Cleany Admin","branch":null,"at":"…"}],"variants":[{"id":"…","nameEn":"All-Purpose Degreaser","sizeEn":"5 L","sizeAr":"5 لتر","price":95,"stock":8,"active":true}],"branches":[]},"errors":[["PRODUCT_NOT_FOUND","No such product"]]},
  {"method":"patch","path":"/api/v1/shop/products/{id}","tag":"Cleany Shop","access":"shop.manage","summary":"Change a product (any field but the stock); a new price counts for new orders only","description":"`leaveGroup: true`: it isn't a size of the others any more. `offer` (Mart delivery 7 part 5): Buy X, get Y free, `{ buy, get, from?, to? }` (1 to 10 each; `from`/`to` YYYY-MM-DD, Qatar days, both counted; none: from now, until it's taken off; `null` takes it off): every buy + get units in a basket, get are free. One offer at a time: it ends `wasPrice`, and a `wasPrice` ends it (both at once: VALIDATION_ERROR). Products show it as `offer { buy, get, from, to, on (today), text { en, ar } }`; the change log records it.","body":{"price":19,"active":true,"maxPerOrder":4},"example":{"id":"…","store":{"key":"cleany","nameEn":"Cleany Shop","nameAr":"متجر كليني"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"All-Purpose Degreaser","nameAr":"مزيل الدهون","sizeEn":"750 ml","sizeAr":"750 مل","price":18,"wasPrice":null,"stock":50,"lowStock":5,"descEn":"For hobs, hoods and greasy pans.","descAr":"…","howEn":"Spray, leave 2 minutes, wipe off.","howAr":"…","searchWords":"grease دهون","bestSeller":true,"usedByTeam":true,"sortOrder":1,"active":true,"stockState":"in","sold":12,"photo":null,"gallery":[],"group":null,"sku":"CL-DEG-750","barcode":"","brandEn":"Cleany","brandAr":"كليني","unit":"bottle","warningEn":"Irritating to eyes. Wear gloves.","warningAr":"مهيج للعينين. استخدم القفازات.","sdsUrl":"https://cleany.qa/sds/degreaser.pdf","maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"moves":[{"id":"…","change":24,"stockAfter":50,"reason":"received","order":null,"note":"Delivery from the supplier","by":"Cleany Admin","branch":null,"at":"…"}],"variants":[{"id":"…","nameEn":"All-Purpose Degreaser","sizeEn":"5 L","sizeAr":"5 لتر","price":95,"stock":8,"active":true}],"branches":[]},"errors":[["PRODUCT_NOT_FOUND","No such product"],["SKU_TAKEN","Another product of the shop has this SKU"]]},
  {"method":"delete","path":"/api/v1/shop/products/{id}","tag":"Cleany Shop","access":"shop.manage","summary":"Delete a product (gone from the app and the carts; kept on past orders)","errors":[["PRODUCT_NOT_FOUND","No such product"]]},
  {"method":"post","path":"/api/v1/shop/products/{id}/stock","tag":"Cleany Shop","access":"shop.manage","summary":"Change the stock: `count` (the number on the shelf now) · `received` (added) · `damaged` (taken out), with a note, in `branch` (a shop with branches; none: the main one)","description":"A shop with branches keeps each branch's stock (`branches`): the product's `stock` is their total, and an order goes out from a branch that has it all.","body":{"reason":"received","qty":24,"note":"Delivery from the supplier"},"example":{"id":"…","store":{"key":"cleany","nameEn":"Cleany Shop","nameAr":"متجر كليني"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"All-Purpose Degreaser","nameAr":"مزيل الدهون","sizeEn":"750 ml","sizeAr":"750 مل","price":18,"wasPrice":null,"stock":50,"lowStock":5,"descEn":"For hobs, hoods and greasy pans.","descAr":"…","howEn":"Spray, leave 2 minutes, wipe off.","howAr":"…","searchWords":"grease دهون","bestSeller":true,"usedByTeam":true,"sortOrder":1,"active":true,"stockState":"in","sold":12,"photo":null,"gallery":[],"group":null,"sku":"CL-DEG-750","barcode":"","brandEn":"Cleany","brandAr":"كليني","unit":"bottle","warningEn":"Irritating to eyes. Wear gloves.","warningAr":"مهيج للعينين. استخدم القفازات.","sdsUrl":"https://cleany.qa/sds/degreaser.pdf","maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"moves":[{"id":"…","change":24,"stockAfter":50,"reason":"received","order":null,"note":"Delivery from the supplier","by":"Cleany Admin","branch":null,"at":"…"}],"variants":[{"id":"…","nameEn":"All-Purpose Degreaser","sizeEn":"5 L","sizeAr":"5 لتر","price":95,"stock":8,"active":true}],"branches":[]},"errors":[["NO_CHANGE","Already that"],["OUT_OF_STOCK","Fewer in stock than taken out"],["BRANCH_NOT_FOUND","Not one of the shop's branches"]]},
  {"method":"post","path":"/api/v1/shop/products/{id}/moderate","tag":"Cleany Shop","access":"shop.manage","summary":"Cleany's review: approve or reject a shop's new product waiting for it, or hide any product from the app (and show it again), with a note its company sees","description":"`action`: approve · reject (a product with `review.status` pending; rejected: its company changes it and it comes back) · hide · show. `note`: why (reject, hide), shown to the shop's company with the product; the company is told in its bell. A shop waits for Cleany with its new products when its `reviewProducts` is on (PATCH /shop/stores/{key}).","body":{"action":"hide","note":"The photo shows another brand"},"example":{"id":"…","store":{"key":"cleany","nameEn":"Cleany Shop","nameAr":"متجر كليني"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"All-Purpose Degreaser","nameAr":"مزيل الدهون","sizeEn":"750 ml","sizeAr":"750 مل","price":18,"wasPrice":null,"stock":50,"lowStock":5,"descEn":"For hobs, hoods and greasy pans.","descAr":"…","howEn":"Spray, leave 2 minutes, wipe off.","howAr":"…","searchWords":"grease دهون","bestSeller":true,"usedByTeam":true,"sortOrder":1,"active":true,"stockState":"in","sold":12,"photo":null,"gallery":[],"group":null,"sku":"CL-DEG-750","barcode":"","brandEn":"Cleany","brandAr":"كليني","unit":"bottle","warningEn":"Irritating to eyes. Wear gloves.","warningAr":"مهيج للعينين. استخدم القفازات.","sdsUrl":"https://cleany.qa/sds/degreaser.pdf","maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":true,"note":"The photo shows another brand"},"moves":[{"id":"…","change":24,"stockAfter":50,"reason":"received","order":null,"note":"Delivery from the supplier","by":"Cleany Admin","branch":null,"at":"…"}],"variants":[{"id":"…","nameEn":"All-Purpose Degreaser","sizeEn":"5 L","sizeAr":"5 لتر","price":95,"stock":8,"active":true}],"branches":[]},"errors":[["PRODUCT_NOT_FOUND","No such product"],["NOT_PENDING","It isn't waiting for a review (approve, reject)"]]},
  {"method":"get","path":"/api/v1/shop/products/import-template","tag":"Cleany Shop","access":"shop.view","summary":"The import file's template: a CSV with every column and two example rows (a product in two sizes)","description":"Columns: sku, group (rows with the same group are sizes of one product), name_en, name_ar, category (a key, e.g. kitchen_care), subcategory (its name; a new one is added), size_en, size_ar, unit, brand_en, brand_ar, price, was_price, stock, branch (its English name; none: the main one), low_stock, max_per_order, barcode, description_en, description_ar, how_to_use_en, how_to_use_ar, warning_en, warning_ar, sds_url, search_words, active (yes/no). Only name_en, category and price are needed for a new product; an empty cell leaves a product's value as it is.","download":"text/csv"},
  {"method":"post","path":"/api/v1/shop/products/import","tag":"Cleany Shop","access":"shop.manage","summary":"Import many products into a shop from an Excel (.xlsx) or CSV file: `apply=false` checks it (the preview), `apply=true` saves the rows that are fine","description":"`store`: the shop (none: Cleany's). A row whose `sku` is one of the shop's products changes that product (its `stock`: the number on the shelf now, a count); the others are new (`stock`: the opening stock). `category`: one of the shop's categories, by its key or name (another name adds a new category); `subcategory`: by its name (another one is added). Each row answers `action` (create · update · error), its `errors` (the row is left out) and `notes`. Up to 1,000 rows and 5 MB.","query":["store","apply"],"form":["file"],"example":{"store":"cleany","applied":false,"summary":{"rows":2,"create":1,"update":1,"errors":0},"rows":[{"line":2,"sku":"FC-1L","nameEn":"Floor Cleaner, Pine","sizeEn":"1 L","action":"create","errors":[],"notes":[]},{"line":3,"sku":"CL-DEG-750","nameEn":"All-Purpose Degreaser","sizeEn":"750 ml","action":"update","errors":[],"notes":["Stock counted: 44"]}]},"errors":[["IMPORT_EMPTY","No rows under the column names"],["IMPORT_TOO_MANY","Over 1,000 rows"],["IMPORT_NO_HEADER","Its first row doesn't name the columns (no sku or name_en column)"],["IMPORT_FILE_INVALID","Not an .xlsx or .csv file"],["IMPORT_TOO_LARGE","Over 5 MB"],["STORE_NOT_FOUND","No such shop"]]},
  {"method":"get","path":"/api/v1/shop/settings","tag":"Cleany Shop","access":"shop.view","description":"Query: `store` (a partner shop's own settings; none: Cleany's shop).","summary":"A shop's delivery: the fee (by distance: `feeBaseKm`, `feePerKm`), delivering now (`deliverNow`), free from, free on every order, free in 2-3 days (`standardDays`), the most of one product, orders per window (0: no limit), the days without delivery, the days to ask for a return (`returnDays`, delivery 7); the next 7 days' windows with their orders","example":{"settings":{"fee":10,"feeBaseKm":3,"feePerKm":2,"deliverNow":true,"freeOver":150,"freeAll":false,"standardDays":2,"maxPerProduct":10,"capacity":0,"closedDays":["2026-12-18"],"returnDays":7},"slots":[{"id":"w10","from":"10:00","to":"14:00"}],"days":[{"day":"2026-11-13","slots":[{"id":"w10","open":false,"why":"friday","orders":0}]}]}},
  {"method":"put","path":"/api/v1/shop/settings","tag":"Cleany Shop","access":"shop.manage","summary":"Save a shop's delivery settings (`?store=`; none: Cleany's; past closed days drop off)","body":{"fee":10,"feeBaseKm":3,"feePerKm":2,"deliverNow":true,"freeOver":150,"freeAll":false,"standardDays":2,"maxPerProduct":10,"capacity":0,"closedDays":["2026-12-18"],"returnDays":7},"description":"Delivery 7: `returnDays`, days after delivery a customer can ask for a return (0 to 30; 0: none through the app; left out: kept as it is). Mart step 3: `feeBaseKm` and `feePerKm`: the fee covers so many km from the branch that delivers, each km more (or part of one) adds `feePerKm` (0: the same fee at any distance; both optional: 3 and 0); `deliverNow`: it delivers now too, \"arriving in 20–40 min\" (optional: false)."},
  {"method":"get","path":"/api/v1/shop/drivers","tag":"Cleany Shop","access":"shop.view","summary":"Cleany's drivers: its team members with Driver on, available ones first","description":"26 November 2026: `id` is the team member's (send an order out with it: POST /shop/orders/{id}/status { status: out_for_delivery, driverId }: the order is theirs in the Team app, picked up, with the usual notice). `active`: available now (their Team app switch too); `photo.url`: GET it signed in; `employeeId`: their Team app sign-in (null: none yet); `signIn`: on (they can sign in) · waiting (a link sent) · none.","example":[{"id":"…","name":"Rashid","nameAr":"راشد","phone":"+974 5550 1201","photo":{"url":"/api/v1/shop/drivers/…/photo?v=…","updatedAt":"…"},"vehicle":"van","plate":"123456","vanPlate":"123456","licenceNo":"","licenceExpiry":null,"active":true,"outNow":1,"delivered":12,"employeeId":"E1005","appLogin":true,"signIn":"on"}]},
  {"method":"post","path":"/api/v1/shop/drivers","tag":"Cleany Shop","access":"shop.manage","summary":"Add a driver with one form: one of Cleany's team members, with their photo, vehicle and Team app sign-in","form":["data","photo"],"description":"multipart/form-data: `data`, the driver as JSON { name, phone?, vehicle? (car · van · motorbike · bicycle; default van), plate?, licenceNo?, licenceExpiry? (YYYY-MM-DD), password? }, and `photo` (required: JPG, PNG or WebP up to 10 MB). Without `password`: `invite`, a link for them to choose their own password (with a message ready for WhatsApp); with it: `login` { employeeId }, they sign in with it now. Answers 201 { driver, invite, login }.","errors":[["MEMBER_PHOTO_REQUIRED","No photo"],["VALIDATION_ERROR","A field isn't right"],["FILE_TOO_LARGE","Over 10 MB"],["FILE_NOT_IMAGE","Not a picture"]]},
  {"method":"patch","path":"/api/v1/shop/drivers/{id}","tag":"Cleany Shop","access":"shop.manage","summary":"Change a driver: name, phone, vehicle, plate, licence, available (`active`)","body":{"plate":"112233","active":false},"errors":[["DRIVER_NOT_FOUND","Not one of Cleany's drivers"]]},
  {"method":"delete","path":"/api/v1/shop/drivers/{id}","tag":"Cleany Shop","access":"shop.manage","summary":"No longer a driver (they stay on Cleany's team; the orders they delivered keep their name)","errors":[["DRIVER_NOT_FOUND","Not one of Cleany's drivers"],["DRIVER_BUSY","Orders on their way with them"]]},
  {"method":"post","path":"/api/v1/shop/drivers/{id}/invite","tag":"Cleany Shop","access":"shop.manage","summary":"A new link for the driver to choose their Team app password (the last one ends)","example":{"employeeId":"E1008","code":"ABCD-EF23","expiresAt":"…","link":{"en":"https://admin.cleany.qa/en/company/join?code=ABCD-EF23","ar":"…"},"message":{"en":"Hello …","ar":"…"}},"errors":[["DRIVER_NOT_FOUND","Not one of Cleany's drivers"]]},
  {"method":"post","path":"/api/v1/shop/drivers/{id}/password","tag":"Cleany Shop","access":"shop.manage","summary":"Set the driver's Team app password now (their other sign-ins end)","body":{"password":"at least 8 characters"},"example":{"employeeId":"E1008"},"errors":[["DRIVER_NOT_FOUND","Not one of Cleany's drivers"],["VALIDATION_ERROR","Under 8 characters"]]},
  {"method":"get","path":"/api/v1/shop/drivers/{id}/photo","tag":"Cleany Shop","access":"shop.view","summary":"The driver's photo (WebP)","errors":[["FILE_NOT_FOUND","No photo"]]},
  {"method":"get","path":"/api/v1/shop/orders","tag":"Cleany Shop","access":"shopOrders.manage","summary":"Shop orders: to accept · to pack · to send · out · delivered · cancelled · all (the default: to accept), by delivery day and window (or `visit`), soonest first, with each tab's count","description":"Every shop's orders; `store` (e.g. lulu) filters them, and each has its `store { key, nameEn, nameAr, companyId }` and `orderFee` (Cleany's fee from a partner shop's wallet, once accepted). Query: `tab`, `store`, `day` (2026-11-21), `slot` (w10 · w14 · w18 · visit), `q` (the reference, the customer's name, phone or email), `memberId`, `page`, `pageSize`. `payMethod` (online · card_on_delivery · cash), `from` and `to` (placed, YYYY-MM-DD), `sort`: delivery (soonest; the default for waiting tabs) · newest (the default for done) · oldest · total. Delivery `type` (Mart step 3): now (as soon as possible, from the nearest open branch: `eta`, the arrival time it was given in minutes from when it was placed, and `distanceKm`) · window · standard · visit. Each order has `stage`, `stages`, `failed` and `proof` (Mart step 4: as on GET /shop/orders/{id}). After delivery 8, `noPhoto`: its driver's request to deliver it without the photo, this attempt's (pending · approved · refused · withdrawn; null: none). `late`: running late, 10 minutes past the latest time the customer was given (the end of a delivery now's `eta` range, or of its window) and not delivered or cancelled (never an order coming with a visit): `{ minutes, toldAt }` (`toldAt`: when the customer and the shop were told, once, by the job shop-late-orders; null: not yet); null: not late. Mart delivery 8: an order paid by card online shows once it's paid (`payment.status` paid); one waiting for its card payment, or cancelled before it was paid, is never listed or counted (its page: SHOP_ORDER_NOT_FOUND), as for the shop.","example":{"items":[{"id":"…","ref":"CS-2026-0141","status":"packed","delivery":{"type":"window","day":"2026-11-21","slot":"w14","label":{"en":"Sat 21 Nov, 2 PM–6 PM","ar":"…"},"eta":null,"distanceKm":4.1,"visit":null},"address":{"street":"Al Sadd St","area":{"key":"al_sadd","nameEn":"Al Sadd","nameAr":"السد"}},"itemCount":3,"subtotal":101,"fee":10,"total":111,"payment":{"method":"cash","status":"due"},"driver":null,"tracking":{"phase":"waiting","leaves":"2026-11-21T11:00:00.000Z"},"late":null,"noPhoto":null,"customer":{"id":"…","name":"Aisha","phone":"+974 5555 0101"}}],"total":1,"page":1,"pageSize":20,"counts":{"to_accept":1,"to_pack":2,"to_send":1,"out":0,"delivered":9,"cancelled":1,"all":14}}},
  {"method":"get","path":"/api/v1/shop/orders/{id}","tag":"Cleany Shop","access":"shopOrders.manage","summary":"One order: items (name and price at the time), the delivery (a visit's booking when it comes with one; `window`: its hours), payment, driver (`staff`: the team member Cleany's company gave it to in the Team app), the photos taken when it was delivered (`deliveryPhotos`), the timeline (`picked_up`: the Team app's driver), the next step (`confirmed`: accepting a new one) and whether it can be cancelled; after delivery 8, `photoException` (its driver's request to deliver it without the photo) and `canDecideNoPhoto` (POST …/no-photo)","example":{"id":"…","ref":"CS-2026-0141","status":"packed","delivery":{"type":"window","day":"2026-11-21","slot":"w14","label":{"en":"Sat 21 Nov, 2 PM–6 PM","ar":"…"},"eta":null,"distanceKm":4.1,"visit":null},"address":{"street":"Al Sadd St","area":{"key":"al_sadd","nameEn":"Al Sadd","nameAr":"السد"}},"itemCount":3,"subtotal":101,"fee":10,"total":111,"payment":{"method":"cash","status":"due"},"driver":null,"staff":{"id":"…","name":"Rashid","nameAr":"راشد","phone":"+974 5550 1201"},"tracking":{"phase":"waiting","leaves":"2026-11-21T11:00:00.000Z"},"customer":{"id":"…","name":"Aisha","phone":"+974 5555 0101"},"items":[{"productId":"…","nameEn":"All-Purpose Degreaser","price":18,"qty":2,"total":36}],"events":[{"kind":"status","status":"placed","by":{"type":"customer","name":null},"at":"…"},{"kind":"status","status":"confirmed","by":{"type":"company_user","name":"Sara"},"at":"…"}],"next":"out_for_delivery","canCancel":true,"stage":"on_the_way","stages":[{"key":"new","label":{"en":"Order placed","ar":"تم تقديم الطلب"},"at":"…","done":true,"current":false},{"key":"accepted","label":{"en":"Accepted","ar":"تم قبول الطلب"},"at":"…","done":true,"current":false},{"key":"ready","label":{"en":"Ready for pickup","ar":"جاهز للاستلام"},"at":"…","done":true,"current":false},{"key":"driver_assigned","label":{"en":"Driver assigned","ar":"تم تعيين السائق"},"at":"…","done":true,"current":false},{"key":"picked_up","label":{"en":"Picked up","ar":"استلمه السائق"},"at":"…","done":true,"current":false},{"key":"on_the_way","label":{"en":"On the way","ar":"في الطريق"},"at":"…","done":true,"current":true},{"key":"delivered","label":{"en":"Delivered","ar":"تم التوصيل"},"at":null,"done":false,"current":false}],"failed":null,"proof":null,"live":{"position":{"lat":25.29,"lng":51.513,"heading":90,"speedKmh":28,"at":"…"},"km":2.06,"etaMin":7,"eta":"…"}},"errors":[["SHOP_ORDER_NOT_FOUND","No such order"]],"description":"Delivery `type` (Mart step 3): now (as soon as possible, from the nearest open branch: `eta`, the arrival time it was given in minutes from when it was placed, and `distanceKm`) · window · standard · visit. Cleany Mart step 4: `stage` (new · accepted · ready · driver_assigned · picked_up · on_the_way · arrived · with_team · delivered · failed · rejected · cancelled) and `stages` (the timeline by who does each step, labels in both languages); `failed` (the last failed delivery: `{ at, reason, reasonText, note, count, byStaffId }`; back at the shop, ready, with no driver); `proof` (where the delivery photo was taken: `{ lat, lng, distanceM }` from the address's pin); `live` (where its driver is now while it's under way: `{ position, km, etaMin, eta }`; null otherwise). The shop's company runs these steps in its dashboard and the Team app; here the team can still move it on (`next`) or cancel it. Mart delivery 8: `card` (paid by card online; null: not by card): `{ provider, ref (the payment's reference), amount, paidAt, refunded (the order's money given back to the card so far), refunds: [{ id, amount, reason (cancelled · return · late_payment · duplicate), status (pending · done · failed: tried again every minute), ref, returnId, at }] }`."},
  {"method":"post","path":"/api/v1/shop/orders/{id}/status","tag":"Cleany Shop","access":"shopOrders.manage","summary":"The next step: confirmed (accepting a new order) → packed → out_for_delivery (with `driverId`: one of GET /shop/drivers, Cleany's team drivers, who gets it in the Team app; an order with a visit goes with the team, one with its team member (`staff`) with them) → delivered (paid on delivery: collected, unless `collected: false`); the customer is told when it's accepted, on its way and delivered (Mart step 4: not when it's packed)","body":{"status":"out_for_delivery","driverId":"…"},"errors":[["WRONG_STEP","Not the next step"],["DRIVER_REQUIRED","Choose the driver"],["DRIVER_NOT_FOUND","Not one of Cleany's drivers (an active team member with Driver on)"]]},
  {"method":"get","path":"/api/v1/shop/live","tag":"Cleany Shop","access":"shopOrders.manage","summary":"A ticket for the live service (Socket.IO, Cleany Mart step 4): hear every shop order change and where the drivers of the deliveries under way are","description":"Connect within 2 minutes (socket.io-client 4): `io(url, { path, auth: { ticket } })`; each reconnection needs a new ticket. Events: `order { id, ref, status, at }` (ask GET /shop/orders/{id} or the list again) and `position { staffId, lat, lng, heading, speedKmh, at, orders: [{ id, km, etaMin, eta }] }`. LIVE_OFF: the live service isn't set up (LIVE_SECRET).","example":{"url":"https://api.cleany.qa","path":"/socket.io","ticket":"eyJ…","expiresIn":120,"rooms":["cleany"],"events":["order","position"]},"errors":[["LIVE_OFF","The live service isn't set up here"]]},
  {"method":"get","path":"/api/v1/shop/returns","tag":"Cleany Shop","access":"shopOrders.manage","summary":"Every shop's returns (Cleany Mart delivery 7), by tab: escalated (the customer took the shop's rejection to Cleany: decide it) · open (with the shops) · done · all","description":"Query: `tab`, `store` (one shop's), `q` (RT-…, the order's CS-…, the customer's name, phone or email). Escalated and open: the oldest first; done and all: the latest. Each shop's company decides its returns (the Companies API); the customer asks within the shop's return days after delivery, for damaged, wrong, missing or expired items, with photos.","query":["tab","store","q","page","pageSize"],"example":{"items":[{"id":"…","ref":"RT-2026-0002","status":"escalated","statusText":{"en":"With Cleany","ar":"لدى كليني للمراجعة"},"order":{"id":"…","ref":"CS-2026-0146","total":50,"deliveredAt":"…"},"reason":"wrong_item","reasonText":{"en":"Wrong item","ar":"منتج غير المطلوب"},"note":"I ordered the pine one but got lavender","itemCount":1,"photoCount":1,"refund":{"items":16,"deliveryFee":0,"total":16,"method":"cash"},"shopDecision":{"accepted":false,"reason":"The label in the photo shows pine","at":"…","by":"Hamad Al Kuwari"},"cleany":{"escalatedAt":"…","note":"It smells of lavender and the colour is purple","decision":null,"decisionNote":null,"decidedAt":null,"by":null},"escalateUntil":null,"canEscalate":false,"driver":null,"failed":null,"refunded":null,"customer":{"id":"…","name":"Fatima Al Marri","phone":"+974 5571 3268"},"store":{"uuid":"…","key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت","companyId":"…"},"branch":{"id":"…","nameEn":"Al Sadd","nameAr":"السد"},"times":{"requested":"…","decided":"…","escalated":"…","cleanyDecided":null,"assigned":null,"failed":null,"refunded":null,"cancelled":null},"createdAt":"…","updatedAt":"…"}],"total":1,"page":1,"pageSize":20,"counts":{"escalated":1,"open":2,"done":5,"all":8}}},
  {"method":"get","path":"/api/v1/shop/returns/{id}","tag":"Cleany Shop","access":"shopOrders.manage","summary":"One return: its items, the customer's photos (`url`), the money back, the shop's decision, the customer's note to Cleany, the timeline (`history`) and `can.decide`","example":{"id":"…","ref":"RT-2026-0002","status":"escalated","statusText":{"en":"With Cleany","ar":"لدى كليني للمراجعة"},"order":{"id":"…","ref":"CS-2026-0146","total":50,"deliveredAt":"…"},"reason":"wrong_item","reasonText":{"en":"Wrong item","ar":"منتج غير المطلوب"},"note":"I ordered the pine one but got lavender","itemCount":1,"photoCount":1,"refund":{"items":16,"deliveryFee":0,"total":16,"method":"cash"},"shopDecision":{"accepted":false,"reason":"The label in the photo shows pine","at":"…","by":"Hamad Al Kuwari"},"cleany":{"escalatedAt":"…","note":"It smells of lavender and the colour is purple","decision":null,"decisionNote":null,"decidedAt":null,"by":null},"escalateUntil":null,"canEscalate":false,"driver":null,"failed":null,"refunded":null,"customer":{"id":"…","name":"Fatima Al Marri","phone":"+974 5571 3268"},"store":{"uuid":"…","key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت","companyId":"…"},"branch":{"id":"…","nameEn":"Al Sadd","nameAr":"السد"},"times":{"requested":"…","decided":"…","escalated":"…","cleanyDecided":null,"assigned":null,"failed":null,"refunded":null,"cancelled":null},"createdAt":"…","updatedAt":"…","items":[{"productId":"…","nameEn":"Floor Cleaner, Pine","nameAr":"منظف الأرضيات، صنوبر","sizeEn":"2 L","sizeAr":"2 لتر","price":16,"qty":1,"total":16,"restock":true}],"photos":[{"id":"…","kind":"image","name":"problem-1.webp","mimeType":"image/webp","url":"/api/v1/shop/returns/…/files/…"}],"history":[{"step":"requested","at":"…","label":{"en":"Return requested","ar":"طُلب الإرجاع"}},{"step":"rejected","at":"…","label":{"en":"Not accepted by the shop","ar":"لم يقبله المتجر"}},{"step":"escalated","at":"…","label":{"en":"Sent to Cleany to review","ar":"أُرسل إلى كليني للمراجعة"}}],"can":{"decide":true}},"errors":[["RETURN_NOT_FOUND","No such return"]]},
  {"method":"post","path":"/api/v1/shop/returns/{id}/decide","tag":"Cleany Shop","access":"shopOrders.manage","summary":"Cleany's decision on a return taken to it (final; the customer and the shop are told): accept (the shop collects the items and gives the money back) or reject (the shop's rejection stands)","body":{"decision":"accept","note":"The photo shows a purple liquid"},"description":"`note`: for the customer; needed to reject.","example":{"id":"…","ref":"RT-2026-0002","status":"accepted","statusText":{"en":"Return accepted","ar":"قُبل الإرجاع"},"order":{"id":"…","ref":"CS-2026-0146","total":50,"deliveredAt":"…"},"reason":"wrong_item","reasonText":{"en":"Wrong item","ar":"منتج غير المطلوب"},"note":"I ordered the pine one but got lavender","itemCount":1,"photoCount":1,"refund":{"items":16,"deliveryFee":0,"total":16,"method":"cash"},"shopDecision":{"accepted":false,"reason":"The label in the photo shows pine","at":"…","by":"Hamad Al Kuwari"},"cleany":{"escalatedAt":"…","note":"It smells of lavender and the colour is purple","decision":"accepted","decisionNote":"The photo shows a purple liquid","decidedAt":"…","by":"Ayoub B."},"escalateUntil":null,"canEscalate":false,"driver":null,"failed":null,"refunded":null,"customer":{"id":"…","name":"Fatima Al Marri","phone":"+974 5571 3268"},"store":{"uuid":"…","key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت","companyId":"…"},"branch":{"id":"…","nameEn":"Al Sadd","nameAr":"السد"},"times":{"requested":"…","decided":"…","escalated":"…","cleanyDecided":null,"assigned":null,"failed":null,"refunded":null,"cancelled":null},"createdAt":"…","updatedAt":"…","items":[{"productId":"…","nameEn":"Floor Cleaner, Pine","nameAr":"منظف الأرضيات، صنوبر","sizeEn":"2 L","sizeAr":"2 لتر","price":16,"qty":1,"total":16,"restock":true}],"photos":[{"id":"…","kind":"image","name":"problem-1.webp","mimeType":"image/webp","url":"/api/v1/shop/returns/…/files/…"}],"history":[{"step":"requested","at":"…","label":{"en":"Return requested","ar":"طُلب الإرجاع"}},{"step":"rejected","at":"…","label":{"en":"Not accepted by the shop","ar":"لم يقبله المتجر"}},{"step":"escalated","at":"…","label":{"en":"Sent to Cleany to review","ar":"أُرسل إلى كليني للمراجعة"}}],"can":{"decide":false}},"errors":[["RETURN_STEP","Not with Cleany (decided already, or cancelled by the customer)"],["RETURN_NOT_FOUND","No such return"]]},
  {"method":"get","path":"/api/v1/shop/returns/{id}/files/{fileId}","tag":"Cleany Shop","access":"shopOrders.manage","summary":"One of the customer's photos of the problem (image/webp)","errors":[["FILE_NOT_FOUND","Not this return's"]]},
  {"method":"get","path":"/api/v1/shop/orders/{id}/files/{fileId}","tag":"Cleany Shop","access":"shopOrders.manage","summary":"A photo taken when the order was delivered (image/webp; the Team app's driver or the visit's team)","errors":[["FILE_NOT_FOUND","Not this order's"]]},
  {"method":"post","path":"/api/v1/shop/orders/{id}/no-photo","tag":"Cleany Shop","access":"shopOrders.manage","summary":"Turned off (P61): deliver it without the photo? Answers PHOTO_ALWAYS_REQUIRED","description":"**Turned off (P61, 26 November 2026): a delivery always needs its photo. This answers PHOTO_ALWAYS_REQUIRED (400); `can.askNoPhoto` is always false and delivered always needs a photo from this attempt.** The rest describes the earlier flow, kept for reference. While `canDecideNoPhoto` (its driver can't take the delivery photo and asked: the Companies API's POST /staff/deliveries/{id}/no-photo; the shop's company is asked too). `decision`: approve (the driver may mark it delivered without the photo, for this attempt only) · refuse (`note` needed: the driver reads why). The driver is told; the timeline has each step (kind `no_photo`: asked · approved · refused · withdrawn); the audit log has `shop_order.no_photo_approve` / `_refuse`. The order's `photoException`: this attempt's request (null: none): `{ id, status, reason, reasonText, note, askedAt, driver, decidedAt, decidedBy { type: shop · cleany, name }, decisionNote }`. The same decision sent twice: 200, as it is.","body":{"decision":"approve","note":"Approved after a call with the customer"},"example":{"id":"…","ref":"CS-2026-0141","status":"out_for_delivery","stage":"on_the_way","noPhoto":"approved","photoException":{"id":"…","status":"approved","reason":"customer","reasonText":{"en":"The customer doesn't want a photo taken","ar":"لا يرغب العميل في التقاط صورة"},"note":null,"askedAt":"…","driver":{"id":"…","name":"Rashid","nameAr":"راشد"},"decidedAt":"…","decidedBy":{"type":"cleany","name":"Mona"},"decisionNote":"Approved after a call with the customer"},"canDecideNoPhoto":false},"errors":[["PHOTO_ALWAYS_REQUIRED","Turned off: a delivery always needs its photo (P61)"],["SHOP_ORDER_NOT_FOUND","No such order"]]},
  {"method":"post","path":"/api/v1/shop/orders/{id}/cancel","tag":"Cleany Shop","access":"shopOrders.manage","summary":"Cancel an order (until delivered): the stock back, an online payment refunded to the card (Mart delivery 8: at once; `card.refunds`), the customer told","body":{"reason":"Out of stock at the warehouse"},"errors":[["SHOP_ORDER_NOT_FOUND","No such order"],["TOO_LATE","Delivered already"],["ALREADY_CANCELLED","Cancelled already"]]},
  {"method":"get","path":"/api/v1/search-settings","tag":"Customer app","access":"appContent.manage","summary":"Search in the app: the popular searches it suggests, and what customers search (the most searched words and the ones that found nothing) over 7, 30 or 90 days","description":"Query: `days` (7 · 30 · 90; 30 by default).","example":{"popular":[{"en":"Deep cleaning","ar":"تنظيف عميق"}],"updatedAt":"…","days":30,"searches":412,"people":133,"top":[{"query":"deep cleaning","searches":40,"people":31,"results":12}],"noResults":[{"query":"car wash","searches":6,"people":5,"lastAt":"…"}]}},
  {"method":"put","path":"/api/v1/search-settings","tag":"Customer app","access":"appContent.manage","summary":"Save the popular searches (up to 12, in order; English required, Arabic optional)","body":{"popular":[{"en":"Deep cleaning","ar":"تنظيف عميق"},{"en":"Oud","ar":"عود"}]}},
  // ---------------------------------------------------------------- website
  {"method":"get","path":"/api/v1/website-content","tag":"Website","access":"website.manage","summary":"Website content: the design's texts (by section), the draft and what is live","description":"Only what differs from the approved design is kept. `unpublished`: the draft differs from what the website shows.","example":{"defaults":{"sections":["hero","about"],"texts":[{"key":"hero_l1","section":"hero","en":"…","ar":"…"}],"services":[{"k":"c1","group":"c","img":"c-home","en":{"title":"…","text":"…"},"ar":{"title":"…","text":"…"}}],"contact":{"phone":"+974 3133 3973","whatsapp":"97431333973","email":"info@cleany.qa"},"social":[],"partners":[]},"draft":{"texts":{"en":{"hero_l1":"Cleaner homes"},"ar":{}},"services":{},"contact":null,"social":null,"partners":null},"draftChanges":1,"draftSavedAt":"…","draftSavedBy":"Sara","published":{"id":3,"changes":{},"publishedAt":"…","publishedBy":"Sara","note":""},"unpublished":true}},
  {"method":"put","path":"/api/v1/website-content","tag":"Website","access":"website.manage","summary":"Save the draft (the website doesn't change until Publish)","description":"A text the same as the design's, or blank, is dropped (the design's shows). Errors: BAD_PHONE, BAD_WHATSAPP, BAD_EMAIL.","body":{"changes":{"texts":{"en":{"hero_l1":"Cleaner homes"},"ar":{"hero_l1":"بيوت أنظف"}},"services":{"c1":{"en":{"title":"Deep cleaning"}}},"contact":{"phone":"+974 3133 3973","whatsapp":"97431333973","email":"info@cleany.qa"},"social":[{"k":"instagram","url":"https://www.instagram.com/cleany.qa","handle":"@cleany.qa"}],"partners":[{"name":"3M","img":"/img/p-3m.webp"},{"name":"New partner","img":"","logoId":"…"}]}}},
  {"method":"post","path":"/api/v1/website-content/publish","tag":"Website","access":"website.manage","summary":"Publish the draft: cleany.qa shows it within a minute","description":"Error NOTHING_TO_PUBLISH: the draft is already live.","body":{"note":"New summer texts"}},
  {"method":"post","path":"/api/v1/website-content/discard","tag":"Website","access":"website.manage","summary":"Discard the draft's changes (back to what is live)"},
  {"method":"get","path":"/api/v1/website-content/history","tag":"Website","access":"website.manage","summary":"Earlier publishes (the last 30)","example":{"items":[{"id":3,"publishedAt":"…","publishedBy":"Sara","note":"","changes":4,"live":true}]}},
  {"method":"post","path":"/api/v1/website-content/history/{id}/restore","tag":"Website","access":"website.manage","summary":"Bring an earlier publish back into the draft (then Publish)"},
  {"method":"post","path":"/api/v1/website-logos","tag":"Website","access":"website.manage","summary":"A new partner logo: then upload its picture (POST /api/v1/attachments, ownerType website_logo, purpose logo) and add { name, logoId } to the draft's partners","body":{"name":"New partner"},"example":{"id":"…"}},
  {"method":"get","path":"/api/v1/website-leads","tag":"Website","access":"inquiries.manage","csv":true,"summary":"Inquiries & leads: the website's contact form messages and company profile downloads, with the campaign each came from","description":"Query: `status` (new · contacted · closed · all), `kind` (inquiry · profile), `q` (name, email, phone, company, message), `campaign` (a utm_source or utm_campaign), `from`, `to` (YYYY-MM-DD, Qatar time), `sort` (newest · oldest), `page`, `pageSize`. `campaigns`: the ones to filter by.","example":{"items":[{"id":"…","kind":"inquiry","name":"Aisha","email":"aisha@example.com","phone":"+974 5512 3456","company":"","message":"A quote for our office, please.","lang":"en","status":"new","source":{"utmSource":"instagram","utmMedium":"","utmCampaign":"summer","referrer":"instagram.com","page":"/contact"},"handledBy":null,"notes":0,"createdAt":"…","updatedAt":"…"}],"total":1,"page":1,"pageSize":20,"counts":{"all":1,"new":1,"contacted":0,"closed":0},"campaigns":["instagram","summer"]}},
  {"method":"get","path":"/api/v1/website-leads/{id}","tag":"Website","access":"inquiries.manage","summary":"A lead with its history (notes and status changes)","example":{"id":"…","kind":"inquiry","name":"Aisha","email":"aisha@example.com","phone":"+974 5512 3456","company":"","message":"A quote for our office, please.","lang":"en","status":"new","source":{"utmSource":"instagram","utmMedium":"","utmCampaign":"summer","referrer":"instagram.com","page":"/contact"},"handledBy":null,"notes":0,"createdAt":"…","updatedAt":"…","history":[{"id":1,"kind":"status","body":"contacted","by":"Sara","at":"…"},{"id":2,"kind":"note","body":"Called, sending a quote","by":"Sara","at":"…"}]},"errors":[["LEAD_NOT_FOUND","No such lead"]]},
  {"method":"patch","path":"/api/v1/website-leads/{id}","tag":"Website","access":"inquiries.manage","summary":"Move a lead: new · contacted · closed (kept in its history)","body":{"status":"contacted"}},
  {"method":"post","path":"/api/v1/website-leads/{id}/notes","tag":"Website","access":"inquiries.manage","summary":"Add a note to a lead","body":{"body":"Called, sending a quote"}},
  {"method":"delete","path":"/api/v1/website-leads/{id}","tag":"Website","access":"inquiries.manage","summary":"Remove a lead from the list (spam); kept in the database"},
  {"method":"get","path":"/api/v1/website-lead-settings","tag":"Website","access":"inquiries.manage","summary":"Who gets an email about a new lead, the office connections not counted in Visitors (with this connection's address), and the company profile PDFs","description":"Upload a profile PDF with POST /api/v1/attachments: ownerType website_profile, ownerId (from `profiles`), purpose pdf.","example":{"alertEmails":["sales@cleany.qa"],"officeIps":[{"ip":"37.210.1.2","label":"Office"}],"yourIp":"37.210.1.2","profiles":[{"lang":"en","ownerId":"…","file":null},{"lang":"ar","ownerId":"…","file":null}],"updatedAt":"…"}},
  {"method":"put","path":"/api/v1/website-lead-settings","tag":"Website","access":"inquiries.manage","summary":"Save the lead alerts (up to 10 emails) and the office connections (up to 20 addresses)","body":{"alertEmails":["sales@cleany.qa"],"officeIps":[{"ip":"37.210.1.2","label":"Office"}]}},
  {"method":"get","path":"/api/v1/visitors","tag":"Website","access":"visitors.view","summary":"The website's visitors over 7, 30 or 90 days (counted without cookies: one browser on one day), against the period before; by day, pages, sources, campaigns, devices and languages","description":"Query: `days` (7 · 30 · 90; 30 by default). The office connections set in Inquiries & leads aren't counted.","example":{"days":30,"totals":{"visitors":412,"views":1290,"leads":9},"previous":{"visitors":380,"views":1105,"leads":6},"byDay":[{"day":"2026-11-14","visitors":20,"views":61}],"pages":[{"key":"/","visitors":300,"views":520}],"sources":[{"key":"instagram.com","visitors":80,"views":140}],"campaigns":[{"key":"instagram / summer","visitors":40,"views":66}],"devices":[{"key":"mobile","visitors":320,"views":900}],"languages":[{"key":"ar","visitors":250,"views":700}]}},
  // ---------------------------------------------------------------- reports
  {"method":"get","path":"/api/v1/reports","tag":"Reports","access":"reports.view","csv":true,"summary":"Reports: bookings, revenue, payments, order fees and wallets over a period against the one before; each company and Cleany Shop","description":"Query: `from`, `to` (YYYY-MM-DD, Qatar time; this month so far by default; up to 400 days), `category`. Compared with the period before of the same length; `timeline` by day up to 62 days, else by month. Received: requests made in the period; revenue: jobs completed in it (VAT included); payments and wallet rows: what went through in it; order fees: the category wallets' fees less refunds. Also `companyId` (one company: `companies` null). `?format=csv&table=` timeline · categories · companies · payments downloads that table. `shop`: Cleany Mart's orders placed, delivered (sales, delivery fees) and cancelled in the period, and its best sellers; an order paid by card online counts once it's paid (Mart delivery 8: one never paid doesn't count).","query":["from","to","companyId","category","format","table"],"example":{"period":{"from":"2026-11-01","to":"2026-11-14","days":14,"step":"day","previous":{"from":"2026-10-18","to":"2026-10-31"}},"scope":{"companyId":null,"category":null},"current":{"bookings":{"received":16,"completed":7,"cancelled":2,"unable":0,"open":7,"customers":2},"completionRate":77.8,"revenue":{"jobs":7,"total":851.44,"average":121.63,"vat":0,"discounts":79.56,"cleany":0,"partners":851.44},"payments":{"charges":851.44,"cancellationFees":0,"refunds":0},"orderFees":{"charged":307.17,"refunded":36.76,"net":270.41},"wallets":{"deposits":1250,"orderPayments":0,"payouts":0,"adjustments":0}},"previous":{"bookings":{"received":16,"completed":7,"cancelled":2,"unable":0,"open":7,"customers":2},"completionRate":77.8,"revenue":{"jobs":7,"total":851.44,"average":121.63,"vat":0,"discounts":79.56,"cleany":0,"partners":851.44},"payments":{"charges":851.44,"cancellationFees":0,"refunds":0},"orderFees":{"charged":307.17,"refunded":36.76,"net":270.41},"wallets":{"deposits":1250,"orderPayments":0,"payouts":0,"adjustments":0}},"timeline":[{"key":"2026-11-12","received":11,"completed":6,"revenue":715.54,"fees":107.34}],"bookings":{"byStatus":[{"key":"completed","count":7}],"byCategory":[{"key":"residential_cleaning","nameEn":"Residential Cleaning","nameAr":"تنظيف المنازل","received":12,"completed":7,"revenue":851.44}],"bySource":[{"key":"app","count":16}],"byArea":[{"key":"al_sadd","nameEn":"Al Sadd","nameAr":"السد","count":10}]},"payments":{"byMethod":[{"key":"cash","count":7,"amount":851.44}],"outstanding":{"count":0,"amount":0}},"cancellations":[{"key":"accepted","count":2,"fees":0}],"companies":[{"id":"…","kind":"partner","nameEn":"Sidra Cleaning Services","nameAr":"سدرة","accountStatus":"active","received":10,"completed":7,"lost":2,"revenue":851.44,"fees":270.41,"rating":5,"reviews":2,"balance":1222.18}],"shop":{"current":{"placed":6,"delivered":2,"cancelled":4,"sales":50,"deliveryFees":0},"previous":{"placed":0,"delivered":0,"cancelled":0,"sales":0,"deliveryFees":0},"top":[{"id":"…","nameEn":"Microfiber Cloths ×5","nameAr":"…","qty":2,"sales":50}]}},"errors":[["INVALID_PERIOD","`from` after `to`"],["PERIOD_TOO_LONG","More than 400 days"]]},
  {"method":"get","path":"/api/v1/shop/reports","tag":"Reports","access":"reports.view","summary":"Cleany Shop -> Shop reports (Mart delivery 7): every shop or one, over a period against the one before","description":"Every shop together, or one (`store`): the numbers a shop's company sees on its own Reports page (Companies API GET /shop/reports), and `shops` (each shop: orders placed and delivered, sales, refunds, Cleany's fees) when no `store` is given. Filters: `from`, `to` (YYYY-MM-DD, Qatar days; this month so far by default; up to 400 days), `store` (one shop; none: every shop), `branch` (its id), `method` (cash · card_on_delivery · online), `driver` (a team member's id). Against the period before of the same length (`cards`: each number `now` and `before`); `timeline` by day up to 62 days, else by month. What each number counts is in `definitions` (English and Arabic): orders placed by the day they were placed with their status today; a sale on the day it's delivered (`grossSales` at the price before any offer, `discounts` from 23 November 2026); a return on the day it's refunded; `netSales` = gross − discounts − returns; `deliveryFees` less the ones refunded with a whole order; `collected` / `owed`; `cleanyFees` charged less given back; `keeps` = net sales + delivery fees − Cleany's fees. Also `byMethod` (`cardNote` until card payments are on), `products` (top 20, fewest 10, most returned 10), `categories`, `branches`, `drivers`, `lowStock`, `options` (the filters' choices). New filters (after delivery 8): `product` and `category` (their ids) and `employee` (a login of the shop's company). With a product or a category, the money is its lines and the orders are the ones that include it (`byLine` true); what's only counted per order is null: the cards `deliveryFees`, `collected`, `owed`, `cleanyFees`, `keeps`, `byMethod`'s `collected` and `owed`, `returns.deliveryFees` and `refunded`, `cleany`, the drivers' `cash` and `refunds`, the shops' `refunds` and `cleanyFees`. With an employee, the orders that login accepted or rejected. `employees`: each login who did something in the period (`accepted` with `minutesToAccept`, `rejected`, `ready`, `drivers`, `collected`: cash recorded at the shop, `returnsDecided`, `refundsMarked`, `stockChanges`). `payments` (null with a product or a category): card payments online in the period, each `{ count, amount }`: `paid`, `failed`, `waiting` (a payment page not finished), `unpaidOrders` (cancelled before their payment came: the shop never saw them), `refunded` and `refundsWaiting` (refunds to the card); card brands come with the gateway. `cardMoney` (null without a partner company's shop): for whole companies whatever the other filters (a shop narrows it to its company): `sales` (card sales into the wallets), `returns` (refunded to the card), `payouts` in the period, and now `payableNow`, `coming`, `nextAt`. `notes`: how these are counted, in English and Arabic. `options` adds `products` (up to 500), `categories` and `employees`.","query":["from","to","store","branch","method","driver","product","category","employee"],"example":{"period":{"from":"2026-11-01","to":"2026-11-23","days":23,"previous":{"from":"2026-10-09","to":"2026-10-31"},"step":"day"},"filters":{"store":null,"branch":null,"method":null,"driver":null,"product":null,"category":null,"employee":null},"byLine":false,"options":{"stores":[{"key":"cleany","nameEn":"Cleany Shop","nameAr":"متجر كليني"},{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"}],"branches":[{"id":"…","store":"sidra-mart","nameEn":"Al Sadd","nameAr":"السد"}],"drivers":[{"id":"…","name":"Joy Mendoza","nameAr":"جوي مندوزا"},{"id":"…","name":"Maria Santos","nameAr":"ماريا سانتوس"}],"methods":[{"key":"cash","label":{"en":"Cash","ar":"نقدًا"}},{"key":"card_on_delivery","label":{"en":"Card at the door","ar":"بالبطاقة عند الباب"}}],"products":[{"id":"…","store":"sidra-mart","nameEn":"Floor Cleaner, Pine","nameAr":"منظف الأرضيات، صنوبر","sizeEn":"2 L","sizeAr":"2 لتر"}],"categories":[{"id":"…","store":"sidra-mart","nameEn":"Floor cleaners","nameAr":"منظفات الأرضيات"}],"employees":[{"id":"…","name":"Hamad Al Kuwari","nameAr":"حمد الكواري","role":"owner"}]},"cards":{"orders":{"now":8,"before":0},"grossSales":{"now":71,"before":0},"discounts":{"now":0,"before":0},"returns":{"now":38,"before":0},"netSales":{"now":33,"before":0},"deliveryFees":{"now":0,"before":0},"collected":{"now":83,"before":0},"owed":{"now":0,"before":0},"cleanyFees":{"now":3.3,"before":0},"keeps":{"now":29.7,"before":0}},"orders":{"placed":8,"byStatus":{"new":0,"accepted":0,"ready":0,"out":0,"delivered":2,"cancelled":6},"returned":1,"delivered":2,"collected":2,"owed":0},"returns":{"count":2,"whole":1,"partial":1,"products":38,"deliveryFees":12,"refunded":50},"cleany":{"charged":13.7,"back":10.4,"net":3.3},"timeline":[{"key":"2026-11-22","placed":3,"delivered":2,"sales":71,"refunds":0},{"key":"2026-11-23","placed":5,"delivered":0,"sales":0,"refunds":50}],"byMethod":[{"key":"cash","label":{"en":"Cash","ar":"نقدًا"},"orders":2,"amount":83,"collected":83,"owed":0}],"cardNote":{"en":"Card payments show here once they're on: for now customers pay in cash on delivery.","ar":"تظهر هنا مدفوعات البطاقات بعد تفعيلها: يدفع العملاء حاليًا نقدًا عند التوصيل."},"products":{"top":[{"id":"…","store":"sidra-mart","nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","sku":null,"qty":5,"sales":55,"returnedQty":2,"returnedValue":22},{"id":"…","store":"sidra-mart","nameEn":"Floor Cleaner, Pine","nameAr":"منظف الأرضيات، صنوبر","sizeEn":"2 L","sizeAr":"2 لتر","sku":null,"qty":1,"sales":16,"returnedQty":1,"returnedValue":16}],"fewest":[{"id":"…","store":"sidra-mart","nameEn":"Kitchen Sponges ×6","nameAr":"إسفنج المطبخ ×6","sizeEn":"6 pieces","sizeAr":"6 قطع","sku":null,"stock":60,"qty":0},{"id":"…","store":"sidra-mart","nameEn":"Laundry Powder","nameAr":"مسحوق الغسيل","sizeEn":"3 kg","sizeAr":"3 كغ","sku":null,"stock":25,"qty":0}],"returned":[{"id":"…","store":"sidra-mart","nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","sku":null,"qty":5,"sales":55,"returnedQty":2,"returnedValue":22},{"id":"…","store":"sidra-mart","nameEn":"Floor Cleaner, Pine","nameAr":"منظف الأرضيات، صنوبر","sizeEn":"2 L","sizeAr":"2 لتر","sku":null,"qty":1,"sales":16,"returnedQty":1,"returnedValue":16}],"count":2},"categories":[{"store":"sidra-mart","key":"kitchen_care","nameEn":"Kitchen & Dishes","nameAr":"المطبخ والأطباق","qty":5,"sales":55},{"store":"sidra-mart","key":"cleaning_solutions","nameEn":"Floors & Surfaces","nameAr":"الأرضيات والأسطح","qty":1,"sales":16}],"branches":[{"id":"…","store":"sidra-mart","nameEn":"Al Sadd","nameAr":"السد","placed":6,"delivered":2,"cancelled":4,"sales":71,"minutes":0},{"id":"…","store":"sidra-mart","nameEn":"E2E Al Waab","nameAr":null,"placed":1,"delivered":0,"cancelled":1,"sales":0,"minutes":null}],"drivers":[{"id":"…","name":"Maria Santos","nameAr":"ماريا سانتوس","deliveries":2,"cash":83,"failed":1,"pickups":0,"refunds":0},{"id":"…","name":"Joy Mendoza","nameAr":"جوي مندوزا","deliveries":0,"cash":0,"failed":1,"pickups":1,"refunds":11}],"lowStock":[],"shops":[{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت","placed":8,"delivered":2,"sales":71,"refunds":50,"cleanyFees":3.3},{"key":"cleany","nameEn":"Cleany Shop","nameAr":"متجر كليني","placed":10,"delivered":6,"sales":150,"refunds":0,"cleanyFees":0}],"employees":[{"id":"…","name":"Hamad Al Kuwari","nameAr":"حمد الكواري","role":"owner","accepted":14,"minutesToAccept":6,"rejected":2,"ready":9,"drivers":15,"collected":0,"returnsDecided":3,"refundsMarked":1,"stockChanges":10}],"payments":{"paid":{"count":26,"amount":1170},"failed":{"count":3,"amount":135},"waiting":{"count":0,"amount":0},"unpaidOrders":{"count":2,"amount":90},"refunded":{"count":4,"amount":162},"refundsWaiting":{"count":0,"amount":0}},"cardMoney":{"companies":1,"sales":{"count":4,"amount":180},"returns":{"count":1,"amount":22},"payouts":{"count":1,"amount":45},"payableNow":68,"coming":45,"nextAt":"2026-11-28T09:40:00.000Z"},"notes":{"byLine":{"en":"With a product or a category chosen, the money is that product's (or category's) lines…","ar":"…"},"employees":{"en":"…","ar":"…"},"payments":{"en":"…","ar":"…"},"cardMoney":{"en":"…","ar":"…"}},"definitions":[{"key":"orders","label":{"en":"Orders placed","ar":"الطلبات المستلمة"},"text":{"en":"The orders placed in the period, whatever happened to them since, by their status today.","ar":"الطلبات التي وصلت خلال الفترة، أيًّا كان ما حدث لها بعد ذلك، موزّعة حسب حالتها اليوم."}},{"key":"…","label":{"en":"…","ar":"…"},"text":{"en":"…","ar":"…"}}]},"errors":[["STORE_NOT_FOUND","No such shop"],["INVALID_PERIOD","`from` is after `to`"],["PERIOD_TOO_LONG","Over 400 days"]]},
  {"method":"get","path":"/api/v1/shop/reports/orders","tag":"Reports","access":"reports.view","summary":"The shop report's orders: placed or delivered in the period, newest first, each with its money","description":"The report's filters, and `status` (new · accepted · ready · out · delivered · cancelled), `page`, `pageSize` (up to 100). Each order: its dates, status (`group`), shop, branch, driver, payment, items, `subtotal` (the products at the price paid), `discount`, `deliveryFee`, `total`, `cleanyFee` (net of any given back), `refunded`. `product`, `category` and `employee` as in GET /shop/reports: the orders that include the product or category, or that the login accepted or rejected.","query":["from","to","store","branch","method","driver","product","category","employee","status","page","pageSize"],"example":{"orders":[{"id":"…","ref":"CS-2026-0157","placedAt":"2026-11-23T11:55:49.559Z","deliveredAt":"2026-11-23T11:55:55.363Z","cancelledAt":null,"status":"delivered","group":"delivered","store":{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"},"branch":{"nameEn":"Al Sadd","nameAr":"السد"},"driver":{"name":"Maria Santos","nameAr":"ماريا سانتوس"},"payMethod":"cash","paymentStatus":"collected","items":3,"subtotal":38,"discount":0,"deliveryFee":12,"total":50,"cleanyFee":0,"refunded":50}],"total":2,"page":1,"pageSize":20,"pages":1},"errors":[["STORE_NOT_FOUND","No such shop"],["INVALID_PERIOD","`from` is after `to`"],["PERIOD_TOO_LONG","Over 400 days"]]},
  {"method":"get","path":"/api/v1/shop/reports/file","tag":"Reports","access":"reports.view","summary":"Download the shop report: Excel (everything) or PDF (the summary)","description":"`format`: xlsx · pdf; `lang`: en · ar (the request's language by default; Arabic sheets read right to left); the report's filters. Excel: Summary, By day (or By month), Orders (up to 10,000), Products, Categories, Branches, Drivers, Returns, Low stock, Shops (every shop, without `store`), How each number is counted. PDF: the summary and the main tables. `product`, `category` and `employee` as in GET /shop/reports: the orders that include the product or category, or that the login accepted or rejected.","query":["format","lang","from","to","store","branch","method","driver","product","category","employee"],"download":["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/pdf"],"errors":[["PDF_UNAVAILABLE","The server can't print PDFs right now"],["STORE_NOT_FOUND","No such shop"],["INVALID_PERIOD","`from` is after `to`"],["PERIOD_TOO_LONG","Over 400 days"]]},
  // ---------------------------------------------------------------- admins
  {
    method: "get",
    path: "/api/v1/users",
    tag: "Admins",
    access: "users.view",
    summary: "Admins",
    csv: true,
    query: [...PAGE, "search", "roleId", "status"],
  },
  {
    method: "post",
    path: "/api/v1/users",
    tag: "Admins",
    access: "users.create",
    summary: "Invite an admin (emailed a link)",
    body: { name: "Sara", email: "sara@example.com", roleId: "…" },
  },
  {
    method: "post",
    path: "/api/v1/users/add",
    tag: "Admins",
    access: "users.addDirect",
    summary: "Add an admin with a password (nothing emailed)",
    body: {
      name: "Sara",
      email: "sara@example.com",
      roleId: "…",
      password: "Secret123!",
    },
  },
  {
    method: "patch",
    path: "/api/v1/users/{id}",
    tag: "Admins",
    access: "users.edit",
    summary: "Change an admin (status needs users.suspend)",
    body: { roleId: "…" },
  },
  {
    method: "post",
    path: "/api/v1/users/{id}/invite",
    tag: "Admins",
    access: "users.create",
    summary: "A new invite link",
  },
  {
    method: "post",
    path: "/api/v1/users/{id}/password",
    tag: "Admins",
    access: "users.addDirect",
    summary: "Set an admin's password (signs them out everywhere)",
    body: { password: "Secret123!" },
  },
  {
    method: "post",
    path: "/api/v1/users/{id}/two-factor/disable",
    tag: "Admins",
    access: "superAdmin",
    summary: "Turn off an admin's two-step verification (lost phone and codes)",
  },
  {
    method: "get",
    path: "/api/v1/roles",
    tag: "Roles & permissions",
    access: "roles.view",
    summary: "Roles",
    query: ["status"],
  },
  {
    method: "post",
    path: "/api/v1/roles",
    tag: "Roles & permissions",
    access: "roles.manage",
    summary: "Add a role",
    body: { nameEn: "Editor", nameAr: "محرر", copyPermissionsFrom: "…" },
  },
  {
    method: "patch",
    path: "/api/v1/roles/{id}",
    tag: "Roles & permissions",
    access: "roles.manage",
    summary: "Edit a role",
    body: { isActive: false },
  },
  {
    method: "delete",
    path: "/api/v1/roles/{id}",
    tag: "Roles & permissions",
    access: "roles.manage",
    summary: "Delete a role no admin has",
  },
  {
    method: "get",
    path: "/api/v1/permissions",
    tag: "Roles & permissions",
    access: "roles.view",
    summary: "Permissions, roles and who has what",
  },
  {
    method: "put",
    path: "/api/v1/permissions",
    tag: "Roles & permissions",
    access: "roles.manage",
    summary: "Save the permission matrix",
    body: { matrix: { "<roleId>": ["members.view"] } },
  },

  // ---------------------------------------------------------------- super admin
  {
    method: "get",
    path: "/api/v1/app-versions",
    tag: "Super admin",
    access: "superAdmin",
    summary: "An app's latest and minimum versions per platform (?app=customer, the default, or partner: the Team app)",
    query: ["app"],
  },
  {
    method: "put",
    path: "/api/v1/app-versions/{platform}",
    tag: "Super admin",
    access: "superAdmin",
    summary: "Set a platform's versions (android | ios) for ?app=customer (default) or partner",
    query: ["app"],
    body: {
      minVersion: "1.0.0",
      latestVersion: "1.2.0",
      storeUrl: "https://…",
      messageEn: "…",
      messageAr: "…",
    },
  },
  {
    method: "get",
    path: "/api/v1/maintenance",
    tag: "Super admin",
    access: "superAdmin",
    summary: "Maintenance mode",
  },
  {
    method: "put",
    path: "/api/v1/maintenance",
    tag: "Super admin",
    access: "superAdmin",
    summary: "Turn maintenance mode on or off",
    body: {
      enabled: true,
      messageEn: "Back by 6 pm",
      messageAr: "…",
      until: "2026-10-17T15:00:00.000Z",
    },
  },
  {
    method: "get",
    path: "/api/v1/jobs",
    tag: "Super admin",
    access: "superAdmin",
    summary: "Background jobs and their last runs",
  },
  {
    method: "post",
    path: "/api/v1/jobs/{name}",
    tag: "Super admin",
    access: "superAdmin",
    summary: "Run a job now",
    errors: [
      ["JOB_NOT_FOUND", "No job with this name"],
      ["JOB_RUNNING", "It's running right now"],
    ],
  },

  // ---------------------------------------------------------------- system
  {
    method: "get",
    path: "/api/v1/settings",
    tag: "System",
    access: "settings.view",
    summary: "Settings",
  },
  {
    method: "put",
    path: "/api/v1/settings",
    tag: "System",
    access: "settings.manage",
    summary: "Save settings (requireAdminTwoFactor: super admin only)",
    body: {
      organizationName: "…",
      supportEmail: "support@cleany.qa",
      defaultLocale: "en",
      sessionTimeoutMinutes: 60,
      requireAdminTwoFactor: false,
    },
  },
  {
    method: "get",
    path: "/api/v1/audit-log",
    tag: "System",
    access: "auditLog.view",
    summary: "Who changed what, newest first",
    description:
      "Cleany's team's changes, and (delivery 7, the change log) the companies' own: `actor` team · companies, `companyId` (the entries about one company: its shops, logins and team, and the team's changes to it). Each item's `actor { type: user · company_user · staff · system, id, name }`, `company` and `store`; `changes`: { field: [before, after] }.",
    csv: true,
    query: [
      ...PAGE,
      "search",
      "action",
      "userId",
      "entityType",
      "entityId",
      "actor",
      "companyId",
      "dateFrom",
      "dateTo",
    ],
  },
  {
    method: "get",
    path: "/api/v1/audit-log/actions",
    tag: "System",
    access: "auditLog.view",
    summary: "The actions recorded so far, and the companies entries are about (for the filters)",
    description: "`{ items: ['shop_product.update', …], companies: [{ id, nameEn, nameAr }] }`: delivery 7's Company filter lists the companies with entries (Cleany's own among them, for its shop).",
  },
  {
    method: "get",
    path: "/api/v1/error-logs",
    tag: "System",
    access: "errorLogs.view",
    summary: "Errors and slow requests from both APIs and the app",
    csv: true,
    query: [
      ...PAGE,
      "source",
      "category",
      "severity",
      "code",
      "search",
      "path",
      "who",
      "platform",
      "appVersion",
      "dateFrom",
      "dateTo",
      "sortBy",
      "sortDir",
    ],
  },
  {
    method: "get",
    path: "/api/v1/error-logs/summary",
    tag: "System",
    access: "errorLogs.view",
    summary: "Counts for the last 24 hours and the most frequent codes",
  },
  {
    method: "get",
    path: "/api/v1/error-logs/{id}",
    tag: "System",
    access: "errorLogs.view",
    summary: "One error in full (stack, context)",
  },
];

const ERROR = { $ref: "#/components/schemas/Error" };
const errorList = (list: [string, string][]) =>
  list.map(([code, why]) => `- \`${code}\` — ${why}`).join("\n");
const ACCESS_TEXT = (a: Access) =>
  a === "public"
    ? "No sign-in."
    : a === "signedIn"
      ? "Any signed-in admin."
      : a === "superAdmin"
        ? "**Super admin only.**"
        : `Permission ${a
            .split(" or ")
            .map((p) => `\`${p}\``)
            .join(" or ")}.`;

function operation(r: RouteDoc) {
  const pathParams = [...r.path.matchAll(/\{(\w+)\}/g)].map((m) => ({
    name: m[1],
    in: "path",
    required: true,
    schema: { type: "string" },
  }));
  // Each parameter once (a route listing `format` itself and csv: true gave it twice: an invalid document)
  const query = [...new Set([...(r.query ?? []), ...(r.csv ? ["format"] : [])])].map(
    (name) => ({
      name,
      in: "query",
      required: false,
      schema:
        name === "format"
          ? { type: "string", enum: ["csv"] }
          : { type: "string" },
      ...(name === "format"
        ? {
            description:
              "csv: the same list (every page, up to 50,000 rows) as a CSV download",
          }
        : {}),
    }),
  );
  const usual: [string, string][] = [
    ["VALIDATION_ERROR", "A field is missing or invalid; `message` names it"],
    ...(r.access === "public"
      ? []
      : ([["PERMISSION_DENIED", "Not allowed for this admin"]] as [
          string,
          string,
        ][])),
    ...(r.errors ?? []),
  ];
  return {
    tags: [r.tag],
    summary: r.summary,
    description: [ACCESS_TEXT(r.access), r.description]
      .filter(Boolean)
      .join("\n\n"),
    ...(r.access === "public" ? {} : { security: [{ bearerAuth: [] }] }),
    parameters: [
      ...pathParams,
      ...query,
      { $ref: "#/components/parameters/AcceptLanguage" },
    ],
    ...(r.body
      ? {
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { type: "object" },
                example: r.body,
              },
            },
          },
        }
      : {}),
    ...(r.form
      ? {
          requestBody: {
            required: true,
            content: {
              "multipart/form-data": {
                schema: {
                  type: "object",
                  properties: Object.fromEntries(
                    r.form.map((f) => [
                      f,
                      f === "file"
                        ? { type: "string", format: "binary" }
                        : { type: "string" },
                    ]),
                  ),
                },
              },
            },
          },
        }
      : {}),
    responses: {
      [r.method === "post" && /create|Add|Invite|Publish/i.test(r.summary)
        ? 201
        : 200]: r.download ? { description: "The file (errors answer JSON)", content: Object.fromEntries([r.download].flat().map((t) => [t, { schema: { type: "string", format: "binary" } }])) } : {
        description: r.csv
          ? "The page (JSON), or a CSV file with `format=csv`"
          : "OK",
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                success: { type: "boolean", example: true },
                data: {},
              },
            },
            ...(r.example
              ? { example: { success: true, data: r.example } }
              : {}),
          },
          ...(r.csv ? { "text/csv": { schema: { type: "string" } } } : {}),
        },
      },
      400: {
        description: `Failed. Codes:\n\n${errorList(usual)}`,
        content: { "application/json": { schema: ERROR } },
      },
      ...(r.access === "public"
        ? {}
        : {
            401: {
              description: errorList([
                ["AUTH_REQUIRED", "No Bearer token"],
                ["TOKEN_EXPIRED", "Sign in again"],
                ["TOKEN_INVALID", "Sign in again"],
                [
                  "TWO_FACTOR_SETUP_REQUIRED",
                  "Two-step verification is required: set it up first",
                ],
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
    title: `${APP_NAME.en} Dashboard API`,
    version: "1.0.0",
    description: [
      "The API behind the admin dashboard. Every answer uses the same envelope:",
      "",
      '- Success: `{ "success": true, "data": … }` (HTTP 200, or 201 when something is created).',
      '- Error: `{ "success": false, "message": "…", "code": "ERROR_CODE" }`: HTTP 400, or 401 for',
      "  sign-in problems. Branch on `code`: `message` is English, for logs (the dashboard shows its own text per code).",
      "",
      "**Signing in:** `POST /auth/login` → `accessToken` (send `Authorization: Bearer …`). With two-step verification on, the answer",
      "is a `challengeToken`: send it with the code to `POST /auth/2fa/verify`. Use **Authorize** above to try the endpoints.",
      "",
      "**Permissions:** each endpoint says what it needs. The super admin has every permission; some endpoints are super admin only.",
      "",
      "**Language:** names and texts are stored in English and Arabic (`nameEn` / `nameAr`…).",
      "",
      "**CSV:** lists marked so answer a CSV file with `?format=csv` (the same filters, every page). Every change made through this API",
      "is recorded in the audit log.",
    ].join("\n"),
  },
  servers: [{ url: "/", description: "This server" }],
  tags: [...new Set(ROUTES.map((r) => r.tag))].map((name) => ({ name })),
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "The `accessToken` from /auth/login or /auth/2fa/verify",
      },
    },
    parameters: {
      AcceptLanguage: {
        name: "Accept-Language",
        in: "header",
        required: false,
        schema: { type: "string", enum: ["en", "ar"], default: "en" },
      },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["success", "message", "code"],
        properties: {
          success: { type: "boolean", example: false },
          message: { type: "string" },
          code: { type: "string" },
        },
      },
    },
  },
  paths,
};
