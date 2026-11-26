// OpenAPI 3 description of the Mobile API, served at /api/openapi.json and shown by Swagger UI at
// /api/docs. Keep it in step with the routes in src/app/api/v1 and the modules they call.

import { CUSTOMER_NOTICE_KINDS } from "@cleany/rules/notices";
import { APP_NAME } from "@/config/brand";
import { fromExample, fromZod, isBareObject } from "@cleany/server/openapi-schema";
import { bookingBody } from "@/modules/bookings/bookings";
import { estimateInput } from "@/modules/catalog/catalog";
import { createBody as addressBody, updateBody as addressPatch } from "@/modules/addresses/addresses";

const errorExample = (code: string, message: string) => ({
  success: false,
  message,
  code,
});

/** A 400 / 401 response listing the error codes the endpoint can return. */
/** page (from 1) and pageSize (up to 50): every list answers { items, total, page, pageSize, pages } */
const PAGING = [
  { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
  { name: "pageSize", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
];

function errors(status: 400 | 401 | 409, list: [string, string][]) {
  return {
    description: `${status === 400 ? "Application error" : status === 409 ? "Conflict (the one 409: a basket holds one shop at a time)" : "Authentication error"}. Branch on \`code\`:\n\n${list
      .map(([code, message]) => `- \`${code}\` — ${message}`)
      .join("\n")}`,
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/Error" },
        examples: Object.fromEntries(
          list.map(([code, message]) => [
            code,
            { value: errorExample(code, message) },
          ]),
        ),
      },
    },
  };
}

/** GET /catalog: its booking rules typed (the rest: the example) */
const CATALOG_SCHEMA = {
  type: "object",
  required: ["categories", "families", "featured", "booking", "discounts"],
  properties: {
    booking: {
      type: "object",
      required: ["hours", "windows", "leadMinutes", "daysAhead", "closedDays", "maxTypes", "maxTypeHours", "maxVisitHours", "vatRate", "estimate", "policy"],
      properties: {
        leadMinutes: { type: "integer", description: "A visit can be booked from this many minutes ahead" },
        daysAhead: { type: "integer", description: "…and up to this many days ahead" },
        maxTypes: { type: "integer" },
        maxTypeHours: { type: "number" },
        maxVisitHours: { type: "number" },
        vatRate: { type: "number", description: "A **percent** (5 = 5 %), not a fraction; 0 today" },
      },
    },
  },
};

/** GET /bookings/{id}: the booking's answers and money, the lines and the cancellation typed (the rest: the example) */
const num = (description?: string) => ({ type: "number", nullable: true, ...(description ? { description } : {}) });
const str = (description?: string) => ({ type: "string", nullable: true, ...(description ? { description } : {}) });
const BOOKING_DETAIL_SCHEMA = {
  type: "object",
  properties: {
    policy: {
      type: "object",
      properties: {
        siteVisitFee: { type: "number", nullable: true, description: 'A quotation booking\'s site visit (the inspection), QAR: 0 = free ("Free inspection"). null on a priced booking (C160)' },
      },
    },
    booking: {
      type: "object",
      properties: {
        answers: {
          type: "object",
          description: "The booking form's answers as sent: only those the category's family asks",
          properties: {
            rooms: { type: "integer" },
            bathrooms: { type: "integer" },
            size: { type: "number", description: "m²" },
            workers: { description: '"auto" or 1–5', oneOf: [{ type: "string", enum: ["auto"] }, { type: "integer", minimum: 1, maximum: 5 }] },
            hours: { type: "object", additionalProperties: { type: "number" }, description: "The hours the customer chose, by service type" },
            materials: { type: "string", enum: ["company", "customer"] },
            wantsQuote: { type: "boolean" },
            propertyType: { type: "string", enum: ["apartment", "villa", "office", "commercial", "other"] },
            frequency: { type: "string", description: "once · daily · weekly · monthly" },
            equipment: { type: "string", enum: ["cleany", "customer"] },
            description: { type: "string" },
            started: { type: "string", description: "today · days · weeks · unsure" },
            urgency: { type: "string", description: "urgent · soon · flexible" },
            problemLocation: { type: "array", items: { type: "string" }, description: "Where (repairs): a list; bookings before 15 November: one key as a string" },
            requiredServices: { type: "array", items: { type: "string" } },
            contract: { type: "string", description: "one_time · monthly · yearly" },
            facilityType: { type: "string" },
            totalArea: { type: "number", description: "m²" },
            floors: { type: "integer" },
            facilityUnits: { type: "integer" },
            units: { type: "integer", description: "AC units, rooms or points" },
          },
        },
        money: {
          type: "object",
          required: ["subtotal", "discountKind", "discount", "vat", "total", "paymentMethod", "paymentStatus", "collected", "balance"],
          properties: {
            subtotal: num("Before the discount; null until priced (a quotation)"),
            discountKind: { type: "string", nullable: true, enum: ["first", "morning", "company"] },
            discount: { type: "number" },
            vat: { type: "number" },
            total: num("null until priced"),
            paymentMethod: { type: "string", description: "cash · card_on_site · pay_link · online" },
            paymentStatus: { type: "string", description: "due · outstanding · collected · paid · refunded · void" },
            collected: { type: "number", description: "Taken by the team so far" },
            balance: num("total − collected: still owed (above 0); null without a total"),
          },
        },
      },
    },
    lines: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "typeKey", "nameEn", "nameAr", "hours", "rate", "amount", "done", "state", "skipReason"],
        properties: {
          id: { type: "string", format: "uuid" },
          typeKey: { type: "string" },
          nameEn: { type: "string" },
          nameAr: { type: "string" },
          hours: num(),
          rate: num("Per hour and worker; null: a fixed price or a quotation"),
          amount: num(),
          done: { type: "boolean" },
          state: { type: "string", enum: ["done", "skipped", "todo"] },
          skipReason: str("Skipped: the team member's own words (free text, up to 200 characters), else null"),
        },
      },
    },
    cancellation: {
      type: "object",
      nullable: true,
      properties: {
        companyNote: str("The company's words with its decision (why it declined), or null"),
      },
    },
  },
};

const ok = (description: string, schema: object, example?: object) => ({
  description,
  content: {
    "application/json": {
      schema: {
        type: "object",
        required: ["success", "data"],
        properties: {
          success: { type: "boolean", example: true },
          data: schema,
        },
      },
      ...(example ? { example: { success: true, data: example } } : {}),
    },
  },
});

// A shop order's timeline for the customer (GET /shop/orders… `steps`), on its way
// Cleany Mart step 4: an order's stage, its timeline by stage, and where its driver is (while it's under way)
const SHOP_STAGES_EXAMPLE = [
  { key: "new", label: "Order placed", at: "…", done: true, current: false },
  { key: "accepted", label: "Accepted", at: "…", done: true, current: false },
  { key: "ready", label: "Ready for pickup", at: "…", done: true, current: false },
  { key: "driver_assigned", label: "Driver assigned", at: "…", done: true, current: false },
  { key: "picked_up", label: "Picked up", at: "…", done: true, current: false },
  { key: "on_the_way", label: "On the way", at: "…", done: true, current: true },
  { key: "delivered", label: "Delivered", at: null, done: false, current: false },
];
const SHOP_LIVE_EXAMPLE = { position: { lat: 25.29, lng: 51.513, heading: 90, speedKmh: 28, at: "…" }, km: 2.06, etaMin: 7, eta: "…" };
const SHOP_STAGE_FIELDS = { stage: "on_the_way", stageLabel: "On the way", stages: SHOP_STAGES_EXAMPLE, failed: null, live: SHOP_LIVE_EXAMPLE };
/** Mart delivery 7: an order's returns (not delivered yet: none can be asked) */
const SHOP_RETURNS_EXAMPLE = { state: "none", label: null, canAsk: false, until: null, days: null, why: "not_delivered", whyText: "A return can be asked for once the order is delivered.", open: null, refunded: 0 };

const SHOP_STEPS_EXAMPLE = [
  { key: "placed", label: "Order placed", at: "…", done: true, current: false },
  { key: "confirmed", label: "Accepted", at: "…", done: true, current: false },
  { key: "packed", label: "Packed", at: "…", done: true, current: false },
  { key: "out_for_delivery", label: "On the way", at: "…", done: true, current: true },
  { key: "delivered", label: "Delivered", at: null, done: false, current: false },
];

// Cleany Mart step 3: where the customer is (any one: a saved address, a map pin, an area)
const LOCATION = [
  { name: "addressId", in: "query", description: "One of the signed-in customer's saved addresses (its area and map pin); ADDRESS_NOT_FOUND otherwise", schema: { type: "string", format: "uuid" } },
  { name: "lat", in: "query", description: "The customer's map pin (the phone's location or a pin): with `lng`; its area comes from the areas' outlines", schema: { type: "number", example: 25.29 } },
  { name: "lng", in: "query", schema: { type: "number", example: 51.5 } },
  { name: "area", in: "query", description: "The customer's area (a service area's key)", schema: { type: "string", example: "al_sadd" } },
];
const LOCATION_TEXT =
  "Where the customer is (Cleany Mart): `addressId` (a saved address, signed in), `lat` & `lng` (a map pin; lat without lng: VALIDATION_ERROR) or `area`. " +
  "A shop's branch delivers there when the area is one of its delivery areas and, with a radius, the pin is within it (what isn't known doesn't count against it); the one that serves the customer is open, then nearest.";
// A shop as the lists show it, with a location
const MART_CARD = {
  id: "sidra-mart",
  name: "Sidra Mart",
  logo: { small: "…", medium: "…", large: "…" },
  rating: null,
  eta: { min: 35, max: 50 },
  deliveryFee: 12,
  open: true,
  distanceKm: 1.2,
  tagline: "Cleaning supplies, delivered fast",
  cover: null,
  tags: ["Cleaning", "Tools", "Offers"],
  ratingCount: null,
  freeOver: 100,
  minOrder: 30,
  opensAt: null,
  closesAt: "2026-11-22T20:00:00.000Z",
  promo: "Up to 20% off",
  offerPct: 20,
  freeDelivery: false,
  deliversHere: true,
  branch: { id: "…", name: "Al Sadd", distanceKm: 1.2, openNow: true },
  bigBrand: true,
};
const MART_CARD_TEXT =
  "With a location: `deliversHere` (one of its branches delivers there; null without a location), `branch { id, name, distanceKm, openNow }` (the one that serves the customer; null: none, or a shop without branches), " +
  "`distanceKm` (null: not known), `eta { min, max }` from that branch (its preparation, the drive, 10 minutes at the door; without a location or a pin: the shop's own), `deliveryFee` by distance (the shop's fee up to some km, then so much a km more) and `open` (the shop and that branch). " +
  "`offerPct`: the most % off among its products (\"20% OFF\"; null: none on offer); `freeDelivery`: no delivery fee; `bigBrand`: one of the big brands. `opensAt` (closed: the next opening, \"Opens tomorrow at 7:00 AM\").";

const jsonBody = (schema: object, example: object) => ({
  required: true,
  content: { "application/json": { schema, example } },
});

const VALIDATION: [string, string] = [
  "VALIDATION_ERROR",
  "A field is missing or invalid; `message` names the field",
];
const BAD_JSON: [string, string] = [
  "INVALID_REQUEST",
  "The body isn't valid JSON",
];
const TOO_MANY: [string, string] = [
  "TOO_MANY_ATTEMPTS",
  "Rate limit hit; wait a few minutes",
];
// Only active members can sign in or stay signed in; each other status has its own code
const NOT_ACTIVE: [string, string][] = [
  ["ACCOUNT_SUSPENDED", "Suspended by an admin"],
  ["ACCOUNT_DEACTIVATED", "Deactivated by an admin"],
  ["ACCOUNT_DELETED", "The member deleted this account"],
  ["ACCOUNT_NOT_ACTIVE", "Any other status that can't sign in"],
];

const TOKEN_ERRORS: [string, string][] = [
  ["AUTH_REQUIRED", "No `Authorization: Bearer <accessToken>` header"],
  ["TOKEN_EXPIRED", "Access token expired: call /auth/refresh, then retry"],
  ["TOKEN_INVALID", "Access token is invalid: sign in again"],
  ...NOT_ACTIVE,
];

// Sign-up screens: the versions of the Terms of use / Privacy policy the member accepted (GET /legal/{kind})
const ACCEPTED_LEGAL = {
  acceptedLegal: {
    type: "object",
    properties: {
      terms: { type: "integer", minimum: 1 },
      privacy: { type: "integer", minimum: 1 },
    },
    description:
      "Optional. The `version`s of the Terms of use / Privacy policy shown on the sign-up screen and accepted. Saves a later " +
      "POST /legal/accept. Each must be the latest version, else `LEGAL_VERSION_OUTDATED` (load them again).",
  },
};
const LEGAL_OUTDATED: [string, string] = [
  "LEGAL_VERSION_OUTDATED",
  "acceptedLegal names an older version: load GET /legal/{kind} again",
];

// Recorded with every sign-in (with X-Device-Id, X-Platform, X-App-Version, the language and IP)
const SIGN_IN_DEVICE = {
  deviceName: {
    type: "string",
    maxLength: 100,
    description: "Optional label the member may have set",
  },
};

// Members are identified by an email OR a mobile number: exactly one of the two
// Optional on the endpoints that send a code: the Android SMS Retriever hash
const APP_SIGNATURE = {
  appSignature: {
    type: "string",
    pattern: "^[A-Za-z0-9+/]{11}$",
    example: "FA+9qCX9VSu",
    description:
      "Optional. The Android app's SMS Retriever hash (11 characters). When sent and the code goes by SMS, it's added as the last " +
      "line of the message, so Android hands the code to the app automatically. Ignored for email.",
  },
};
const CONTACT = {
  email: { type: "string", format: "email", description: "Either this…" },
  phone: {
    type: "string",
    description:
      "…or this: 7–15 digits; spaces, dashes, brackets and a leading + are fine",
  },
};
// Forgot password and sign-in with a code: before the member proves the account is theirs, nothing about it is
// told. An unknown email / number and an account that can't sign in (suspended, deactivated...) get the same
// "sent" answer as a real one, but no code goes out; the next step then answers OTP_INVALID (C134)
const NOT_REGISTERED: [string, string][] = [
  [
    "INVALID_CREDENTIALS",
    "Badly written email / mobile number only (an unknown one is answered as sent)",
  ],
];

const CONTACT_ERRORS: [string, string][] = [
  ["EMAIL_OR_PHONE_REQUIRED", "Send exactly one of `email` or `phone`"],
  [
    "INVALID_CREDENTIALS",
    'Badly written email / mobile number: "Invalid credentials. Please check your details and try again."',
  ],
];
const CODE_SENT_ERRORS: [string, string][] = [
  [
    "OTP_DELIVERY_UNAVAILABLE",
    "Codes can't be sent on this channel right now (e.g. SMS not set up): offer email",
  ],
  ["OTP_DELIVERY_FAILED", "The email / SMS couldn't be sent: try again"],
];
const CODE_SENT = {
  type: "object",
  properties: {
    otpSent: { type: "boolean" },
    channel: { type: "string", enum: ["email", "sms"] },
    destination: {
      type: "string",
      description: 'Masked, for "code sent to …"',
    },
    expiresInSeconds: {
      type: "integer",
      example: 180,
      description: "Every code is valid for 3 minutes",
    },
    resendAfterSeconds: {
      type: "integer",
      example: 60,
      description: 'Show "resend" after this',
    },
  },
};
const codeSentExample = {
  otpSent: true,
  channel: "sms",
  destination: "+1*******567",
  expiresInSeconds: 180,
  resendAfterSeconds: 60,
};
const OTP_CODE = {
  type: "string",
  pattern: "^\\d{6}$",
  description: "The 6-digit code",
};

const profileExample = {
  id: "5b0f5c1e-8e2a-4c55-9b0e-3f2f6f1d9a10",
  name: "Mona Saeed",
  email: "mona@example.com",
  phone: "+15551234567",
  emailVerified: true,
  phoneVerified: false,
  status: "active",
  statusLabel: "Active",
  source: "mobile_app",
  sourceLabel: "Signed up in the app",
  mustChangePassword: false,
  hasPassword: true,
  googleLinked: false,
  appleLinked: false,
  twoFactorEnabled: false,
  lastLoginAt: "2026-09-24T10:15:00.000Z",
  createdAt: "2026-09-24T10:14:00.000Z",
  photo: { url: "/api/v1/profile/photo?v=…", updatedAt: "2026-11-14T10:00:00.000Z" },
};

const tokensExample = {
  tokenType: "Bearer",
  accessToken: "eyJhbGciOiJIUzI1NiJ9.eyJzaWQiOiI…",
  expiresIn: 900,
  refreshToken: "q8Zb0Q3tV1…",
  refreshTokenExpiresAt: "2026-10-24T10:15:00.000Z",
  refreshTokenExpiresIn: 604800,
  serverTime: "2026-10-17T10:15:00.000Z",
};

const authResultExample = {
  ...tokensExample,
  mustChangePassword: false,
  member: profileExample,
};

const deviceExample = {
  id: "8c7a2b1e-0f4d-4f7a-9d1e-5b6c7d8e9f00",
  deviceId: "3f1c9a52-7d7e-4c1b-9b1f-2c4f0a8e6d11",
  platform: "android",
  locale: "en",
  appVersion: "2.4.1",
  pushEnabled: true,
  current: true,
  lastSeenAt: "2026-09-24T12:00:00.000Z",
  registeredAt: "2026-09-24T12:00:00.000Z",
};

const inboxExample = {
  id: "0f3c2a1b-7e6d-4c5b-8a9f-1e2d3c4b5a60",
  kind: "team_on_the_way",
  group: "bookings",
  title: "Your team is on the way",
  body: "Sparkle Co.'s team is on the way for CL-1042.",
  data: { bookingId: "6a1f…", ref: "CL-1042", screen: "booking" },
  read: false,
  createdAt: "2026-09-24T12:00:00.000Z",
};

/** Every kind of the customer's notifications, by the bell's group, with the data keys each carries */
const NOTICE_KINDS_TEXT = Object.entries(CUSTOMER_NOTICE_KINDS)
  .map(([group, list]) => `**${group}**: ${list.map((k) => `${k.kind}`).join(", ")} (data: ${[...new Set(list.flatMap((k) => k.data))].join(", ")})`)
  .join(". ");

const switchesExample = {
  items: [
    { key: "bookings", group: "bookings", icon: "calendar", title: "Bookings", description: "Your bookings: confirmed, the team on its way, done, quotations.", enabled: true, locked: true, channels: { push: true, email: null } },
    { key: "shop", group: "shop", icon: "bag", title: "Cleany Shop orders", description: "Your shop orders: accepted, on the way, delivered.", enabled: true, locked: true, channels: { push: true, email: true } },
    { key: "announcements", group: "offers", icon: "megaphone", title: "Announcements", description: "News and updates from the team.", enabled: true, locked: false, channels: { push: false, email: null } },
  ],
  channels: ["push", "email"],
};
const SWITCHES = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          key: { type: "string", example: "announcements" },
          group: { type: "string", enum: ["bookings", "shop", "support", "offers", "account"] },
          icon: { type: "string", example: "megaphone", description: "calendar · bag · chat · shield · megaphone · bell" },
          title: { type: "string" },
          description: { type: "string" },
          enabled: { type: "boolean" },
          locked: { type: "boolean", description: "Always on: no switch to turn it off (its channels can be chosen)" },
          channels: {
            type: "object",
            properties: {
              push: { type: "boolean" },
              email: { type: "boolean", nullable: true, description: "null: this type isn't emailed (no switch)" },
            },
          },
        },
      },
    },
    channels: { type: "array", items: { type: "string" }, description: "The channels there are: push, email (SMS isn't used for notices)" },
  },
};

const legalExample = {
  kind: "terms",
  version: 3,
  title: "Terms of use",
  body: "Welcome to our app…\n\nBy creating an account you agree to…",
  requiresAcceptance: true,
  publishedAt: "2026-10-01T09:00:00.000Z",
  changes: "We now explain how long we keep booking photos.",
  url: "https://cleany.qa/en/terms",
};

/** A support request as the list and the detail show it */
const supportRequestExample = {
  id: "6c1f…",
  ref: "SR-1001",
  type: "quality",
  description: "The bathroom wasn't cleaned.",
  contactPhone: "+97455551234",
  status: "resolved",
  resolution: { key: "reclean", name: "Free re-clean" },
  booking: { id: "…", ref: "CL-1042", startAt: "2026-11-20T06:00:00.000Z", preferredDate: "2026-11-20", serviceName: "Regular cleaning" },
  shopOrder: null,
  hasReply: true,
  lastMessage: { from: "cleany", body: "We'll send the team again on Sunday.", createdAt: "…" },
  createdAt: "…",
  updatedAt: "…",
  lastActivityAt: "…",
  resolvedAt: "…",
};
const supportPhotoExample = { id: "…", url: "/api/v1/support-requests/…/photos/…?exp=1795000000&sig=…", thumbUrl: "/api/v1/support-requests/…/photos/…?size=small&exp=1795000000&sig=…", width: 1600, height: 1200 };

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: `${APP_NAME.en} Mobile API`,
    version: "1.0.0",
    description: [
      `API for the ${APP_NAME.en} app. Every response uses the same envelope:`,
      "",
      '- Success: `{ "success": true, "data": … }` with HTTP 200 (201 when something is created).',
      '- Error: `{ "success": false, "message": "…", "code": "ERROR_CODE" }`. The app should branch on `code`, never on `message`.',
      "  - **POST / PATCH:** HTTP **400**.",
      "  - **GET:** HTTP **200** with `success: false` and empty `data` (`null`, `[]` or an empty page, as documented per endpoint),",
      "    so a screen shows its empty state instead of breaking. Check `success`, not only the status.",
      "  - **401** (any method) only for sign-in / token problems, so the refresh flow below keeps working.",
      "  - Unknown paths answer `ROUTE_NOT_FOUND` the same way. Every error is recorded server-side (api_error_logs) with the",
      "    app version, device and cause.",
      "",
      "**Language:** send `Accept-Language: en` or `ar`. Everything comes back in that language: error",
      "`message`s, legal pages, help, notifications, and display labels (`statusLabel`, `sourceLabel`).",
      "",
      "**Email or mobile number:** members sign in with an email **or** a mobile number. Every auth body takes",
      "exactly one of `email` / `phone` (`EMAIL_OR_PHONE_REQUIRED` otherwise); codes go to whichever was used.",
      "Sign-up is the one exception: the app's sign-up sends **both** (the code goes to the mobile number by SMS; the",
      "email is confirmed afterwards by a button or a code in one email, valid 24 hours, without blocking anything).",
      "",
      "- **Sign up:** `POST /auth/register` (name, mobile number and / or email, password) sends a 6-digit code →",
      "  `POST /auth/register/verify` with the code creates the account and signs in. The email's confirmation:",
      "  `POST /profile/email/verify { code }` or the email's button; again: `POST /profile/email/resend`.",
      "- **Sign in with a password:** `POST /auth/login`.",
      "- **Sign in with a code:** `POST /auth/otp/send` → `POST /auth/otp/verify`.",
      "- **Forgot password:** `POST /auth/forgot-password` → `POST /auth/reset-password`.",
      "",
      "Codes are valid **3 minutes** (after a forgot-password code is checked, the new password can be set for 10 minutes;",
      "the email confirmation's code: 24 hours), allow 5 wrong tries (the 5th erases the code), work once, and can be re-sent after",
      "`resendAfterSeconds` (60) by calling the",
      "same send endpoint again (the new code replaces the old one); at most 5 per hour. Calling again sooner (a double",
      "tap) sends nothing and answers the same, with `resendAfterSeconds` = the seconds left: show a countdown.",
      "",
      "**Too many requests:** besides `TOO_MANY_ATTEMPTS` (per account / address limits, HTTP 400), the server's front door",
      'answers HTTP **429** `TOO_MANY_REQUESTS` when one address floods it. Treat both as "wait a moment". Disable a',
      "button while its request is running.",
      "",
      "**Passwords:** 8–72 characters with an uppercase letter, a lowercase letter, a number and a symbol",
      "(`WEAK_PASSWORD` otherwise) for registration, reset and change.",
      "",
      "**App versions:** call `GET /api/v1/app/version` at start. If the app is older than the minimum version for its",
      'platform, **every** endpoint answers `APP_UPDATE_REQUIRED`: show a "please update" screen with `storeUrl`.',
      "The error also has `details: { storeUrl, minVersion, latestVersion }`, so the Update button works from any screen.",
      "The path version (`/api/v1`) is the API contract: v1 never changes in a breaking way; a breaking change ships as",
      "`/api/v2` while v1 keeps serving older apps until they're below the minimum version.",
      "",
      "**Tokens and sessions:**",
      "",
      "- Sign-in (login, OTP, Google, two-factor verify, register) and `/auth/refresh` return an `accessToken` (send it as",
      "  `Authorization: Bearer …`, valid `expiresIn` seconds: 15 minutes) and a `refreshToken` (valid 7 days from the last",
      "  sign-in or refresh: a member who opens the app at least once a week stays signed in).",
      "- **Rotation:** every refresh returns a **new** refresh token and the old one stops working. Keep only the newest. Sending",
      "  an old one again counts as stolen: `REFRESH_TOKEN_REUSED` and that whole sign-in ends. With several web tabs, let one",
      "  refresh and the others pick up the stored new tokens.",
      "- **When to refresh:** when a request fails with 401 `TOKEN_EXPIRED` (refresh once, then retry once; requests failing",
      "  together share one refresh), or just before the access token's `exp`, judged by the **server's** clock.",
      "- **Time:** never compare the server's times with the device clock (it can be wrong by hours). Use `serverTime` from",
      "  the token responses (or the `Date` header on any response, readable from the web too) to know how far off the",
      "  device is, or use the countdowns `expiresIn` / `refreshTokenExpiresIn`.",
      "- **The session ends only when `/auth/refresh` answers 401:** `REFRESH_TOKEN_EXPIRED`, `REFRESH_TOKEN_INVALID`,",
      "  `REFRESH_TOKEN_REUSED` or a blocked account (`ACCOUNT_SUSPENDED`…). Then send the member to sign in. Time-outs and",
      "  lost connections never end it: keep the tokens and try again later.",
      "",
      "**Temporary passwords:** members added by an admin sign in with a temporary password and get",
      "`mustChangePassword: true`; the app should show the change-password screen before anything else.",
      "",
      "**Device headers:** the app's HTTP interceptor sends these on every request (all endpoints accept them):",
      "",
      "| Header | Example | |",
      "| --- | --- | --- |",
      "| `X-App-Version` | `2.4.1` | The app's own version (the API contract version is the `/api/v1` in the path) |",
      "| `X-Platform` | `android` / `ios` | |",
      "| `X-Device-Id` | `3f1c…` | Created once per app install and kept |",
      "| `Accept-Language` | `en` / `ar` | The app's language: replies use it, and so will push notifications |",
      "",
      "They identify the device at sign-in, keep its app version, language and last-seen time current on signed-in",
      "requests, and let sign-out stop that device's notifications. `/devices/register` requires `X-Device-Id` and `X-Platform`.",
      "",
      "**Push notifications (FCM):** call `POST /devices/register` with the FCM token after sign-in, when the app",
      "starts signed in, and whenever Firebase gives a new token; not on every request.",
      "",
      "**Terms of use and Privacy policy:** show them from `GET /legal/{kind}` (also before sign-in). After sign-in, when the",
      "profile's `legalPending` (or `GET /legal/status`) isn't empty, show those documents and `POST /legal/accept` each one",
      "before anything else.",
      "",
      "**Maintenance mode:** while the team has it on, every endpoint except `/app/version`, `/app/errors` and",
      "`/legal/{kind}` answers `MAINTENANCE` (HTTP 400 / 200 for GET) with the team's `message` in the app's language:",
      "show a maintenance screen with it and try again later (e.g. every 30 seconds).",
    ].join("\n"),
  },
  servers: [{ url: "/", description: "This server" }],
  tags: [
    {
      name: "Auth",
      description: "Registration, sign-in, tokens and passwords",
    },
    { name: "Profile", description: "The signed-in member" },
    { name: "Website", description: "What cleany.qa reads: the content published in the dashboard" },
    { name: "Search", description: "One search box for the service categories, services, partner companies and shop products, in English or Arabic; recent searches (the customer's, or a guest's by X-Device-Id), popular and trending searches, recently viewed, and companies near you." },
    { name: "Cleany Shop", description: "The shops (C170: Cleany's own and partner shops such as Lulu, each run by its company; GET /shop/stores), a shop's catalogue, the cart (one shop at a time; a guest's by X-Device-Id joins the customer's at sign-in), delivery times, checkout, the customer's orders and one search across the shops. Every call takes the shop (`store`: its id, e.g. `lulu`; none: Cleany's, as before). Prices and stock are the server's." },
    { name: "Addresses", description: "The customer's saved addresses (the booking form's step 3 can use one: `addressId`)" },
    {
      name: "Two-factor",
      description:
        "Authenticator app codes (Google / Microsoft Authenticator, TOTP) at sign-in",
    },
    { name: "Devices", description: "Push notification (FCM) registration" },
    {
      name: "Notifications",
      description: "The member's in-app inbox (every push is also saved here)",
    },
    {
      name: "App",
      description: "Version check and error reports from the app",
    },
    {
      name: "Help & Support",
      description:
        "The questions and the Contact Support screen (managed in the dashboard)",
    },
    {
      name: "Feedback",
      description:
        "One-way feedback (Help & Support -> Send feedback): an issue, an improvement idea or general feedback. No reply; the team reads it in the dashboard",
    },
    {
      name: "Legal",
      description:
        "Terms of use and Privacy policy (managed in the dashboard): show them and record what the member accepted",
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "The `accessToken` from sign-in or refresh",
      },
      bookingToken: {
        type: "apiKey",
        in: "header",
        name: "X-Booking-Token",
        description: "Without an account (the website): the `trackingToken` POST /bookings answered, for that booking only (or `?token=`)",
      },
    },
    parameters: {
      XAppVersion: {
        name: "X-App-Version",
        in: "header",
        required: false,
        schema: { type: "string", example: "2.4.1" },
        description: "The app's version",
      },
      XPlatform: {
        name: "X-Platform",
        in: "header",
        required: false,
        schema: { type: "string", enum: ["android", "ios"] },
        description: "The phone's platform",
      },
      XDeviceId: {
        name: "X-Device-Id",
        in: "header",
        required: false,
        schema: {
          type: "string",
          maxLength: 200,
          pattern: "^[A-Za-z0-9._:-]+$",
          example: "3f1c9a52-7d7e-4c1b-9b1f-2c4f0a8e6d11",
        },
        description: "Id created once per app install",
      },
      AcceptLanguage: {
        name: "Accept-Language",
        in: "header",
        required: false,
        schema: { type: "string", enum: ["en", "ar"], default: "en" },
        description:
          "The app's language: replies are in it, and the device keeps it for push notifications",
      },
    },
    schemas: {
      InboxItem: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          kind: {
            type: "string",
            example: "team_on_the_way",
            description: `What it's about. ${NOTICE_KINDS_TEXT}. The account's own notices are in bookings.`,
          },
          group: { type: "string", enum: ["bookings", "offers", "support", "shop"], description: "The bell's filter" },
          title: {
            type: "string",
            description: "In the request's language (Accept-Language)",
          },
          body: { type: "string" },
          data: {
            type: "object",
            additionalProperties: { type: "string" },
            description:
              "What to open: `screen` (booking · shop_order · support_request · update · none) with its id: `bookingId`, `shopOrderId`, " +
              "`supportRequestId` or `updateId`, and `ref` (the booking's or order's reference). The push carries the same keys, with " +
              "`notificationId`, `kind` and `group`.",
          },
          read: { type: "boolean" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Device: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          deviceId: { type: "string", description: "X-Device-Id" },
          platform: { type: "string", enum: ["android", "ios"] },
          locale: {
            type: "string",
            enum: ["en", "ar"],
            nullable: true,
            description: "The app's language (Accept-Language)",
          },
          appVersion: { type: "string", nullable: true },
          pushEnabled: {
            type: "boolean",
            description: "An FCM token is registered for this device",
          },
          current: {
            type: "boolean",
            description: "The device making this request",
          },
          lastSeenAt: { type: "string", format: "date-time" },
          registeredAt: { type: "string", format: "date-time" },
        },
      },
      Error: {
        type: "object",
        required: ["success", "message", "code"],
        properties: {
          success: { type: "boolean", example: false },
          message: {
            type: "string",
            description: "Human-readable; for display or logs only",
          },
          code: {
            type: "string",
            description: "Stable error code for app logic",
          },
        },
      },
      Tokens: {
        type: "object",
        required: [
          "tokenType",
          "accessToken",
          "expiresIn",
          "refreshToken",
          "refreshTokenExpiresAt",
          "refreshTokenExpiresIn",
          "serverTime",
        ],
        properties: {
          tokenType: { type: "string", enum: ["Bearer"] },
          accessToken: {
            type: "string",
            description: "Send as `Authorization: Bearer <accessToken>`",
          },
          expiresIn: {
            type: "integer",
            description:
              "Seconds until the access token expires (default 900 = 15 min)",
          },
          refreshToken: {
            type: "string",
            description:
              "Store securely (Keychain / Keystore). Single use: each refresh returns a new one.",
          },
          refreshTokenExpiresAt: {
            type: "string",
            format: "date-time",
            description:
              "After this the member must sign in again: 7 days, renewed on every refresh. By the **server's** clock: don't compare it with " +
              "the device clock (use `refreshTokenExpiresIn` or `serverTime`). The refresh token is replaced on every use " +
              "(keep only the newest); keep both tokens in encrypted storage (Keychain / Keystore, e.g. flutter_secure_storage), never plain preferences",
          },
          refreshTokenExpiresIn: {
            type: "integer",
            example: 604800,
            description:
              "Seconds until the refresh token expires (604800 = 7 days): a countdown, no clock needed",
          },
          serverTime: {
            type: "string",
            format: "date-time",
            description:
              "The server's time when these tokens were issued (ISO 8601 UTC). The app's time source: device clock offset = serverTime - device time " +
              "at receipt; judge the access token's `exp` with it. (The `Date` response header gives the same on every response, also readable from the web.)",
          },
        },
      },
      AuthResult: {
        allOf: [
          { $ref: "#/components/schemas/Tokens" },
          {
            type: "object",
            required: ["mustChangePassword", "member"],
            properties: {
              mustChangePassword: {
                type: "boolean",
                description:
                  "True after signing in with a temporary password from an admin",
              },
              member: { $ref: "#/components/schemas/Profile" },
            },
          },
        ],
      },
      Profile: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          email: {
            type: "string",
            format: "email",
            nullable: true,
            description: "Null for members who signed up with a mobile number",
          },
          phone: {
            type: "string",
            nullable: true,
            example: "+15551234567",
            description: "Digits and a leading +, no spaces",
          },
          emailVerified: {
            type: "boolean",
            description:
              "A code sent to the email was entered (or Google confirmed it)",
          },
          phoneVerified: {
            type: "boolean",
            description:
              "A code sent to the number was entered; changing the number resets it",
          },
          status: {
            type: "string",
            enum: ["active", "suspended", "deactivated", "deleted"],
            description:
              "active = can sign in (the only status that can) · suspended / deactivated = turned off by an admin · deleted = the member deleted the account",
          },
          statusLabel: {
            type: "string",
            example: "Active",
            description:
              '`status` in the request\'s language ("نشط" in Arabic)',
          },
          source: {
            type: "string",
            enum: ["mobile_app", "admin"],
            description: "Signed up in the app, or added by an admin",
          },
          sourceLabel: {
            type: "string",
            example: "Signed up in the app",
            description: "`source` in the request's language",
          },
          mustChangePassword: { type: "boolean" },
          hasPassword: {
            type: "boolean",
            description: "False for Google / Apple-only accounts",
          },
          googleLinked: { type: "boolean" },
          appleLinked: { type: "boolean" },
          twoFactorEnabled: {
            type: "boolean",
            description:
              "Sign-in asks for an authenticator code (the app's Security switch)",
          },
          lastLoginAt: { type: "string", format: "date-time", nullable: true },
          createdAt: { type: "string", format: "date-time" },
          photo: {
            type: "object",
            nullable: true,
            description: "The profile photo (POST /profile/photo): load `url` with the member's token; it changes with each new photo",
            properties: { url: { type: "string" }, updatedAt: { type: "string", format: "date-time" } },
          },
          legalPending: {
            type: "array",
            description:
              "GET /profile only: Terms / Privacy versions the member still has to accept. Not empty: show them first (POST /legal/accept)",
            items: {
              type: "object",
              properties: {
                kind: { type: "string", enum: ["terms", "privacy"] },
                version: { type: "integer" },
              },
            },
          },
        },
      },
      LegalDocument: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["terms", "privacy"] },
          version: {
            type: "integer",
            description: "Goes up by one with every published change",
          },
          title: { type: "string", description: "In the request's language" },
          body: {
            type: "string",
            description:
              "Plain text: paragraphs separated by blank lines (may use simple Markdown)",
          },
          requiresAcceptance: {
            type: "boolean",
            description:
              "Members who accepted an older version are asked again",
          },
          publishedAt: { type: "string", format: "date-time" },
          changes: { type: "string", nullable: true, description: "What changed in this version (null: not written)" },
          url: { type: "string", description: "The same page on the website (the stores' privacy policy link)" },
        },
      },
    },
  },
  paths: {
    "/api/v1/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Sign up, step 1: send a code",
        description:
          "Name, a mobile number, an email, **or both**, and a password (and `acceptedLegal` when the sign-up screen shows the Terms / Privacy). " +
          "The number: a **Qatar mobile**, +974 and 8 digits starting with 3, 5, 6 or 7 (`NOT_QATAR_MOBILE` otherwise). " +
          "Sends a 6-digit code to the mobile number (to the email when there's no number); **no account exists yet**. Next: `/auth/register/verify`. " +
          "**With both** (the app's sign-up): the code goes by SMS; the email is kept and confirmed afterwards (see `/auth/register/verify`). " +
          "To resend, call this again after `resendAfterSeconds`. Neither the email nor the number may belong to another member. " +
          "Codes last 3 minutes (`expiresInSeconds`); the email confirmation's code and button last 24 hours.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["name", "password"],
            properties: {
              name: { type: "string", minLength: 2, maxLength: 100 },
              ...CONTACT,
              password: {
                type: "string",
                minLength: 8,
                maxLength: 72,
                format: "password",
                description: "Upper + lower case letter, number and symbol",
              },
              ...ACCEPTED_LEGAL,
              ...APP_SIGNATURE,
            },
          },
          {
            name: "Mona Saeed",
            phone: "+974 5512 3456",
            email: "mona@example.com",
            password: "Secret123!",
            acceptedLegal: { terms: 3, privacy: 2 },
          },
        ),
        responses: {
          200: ok("Code sent", CODE_SENT, codeSentExample),
          400: errors(400, [
            ["NOT_QATAR_MOBILE", "Not a Qatar mobile number (+974 and 8 digits starting with 3, 5, 6 or 7)"],
            [
              "EMAIL_ALREADY_EXISTS",
              "An account with this email already exists",
            ],
            [
              "PHONE_ALREADY_EXISTS",
              "An account with this mobile number already exists",
            ],
            ...CONTACT_ERRORS,
            [
              "WEAK_PASSWORD",
              "The password needs 8+ characters with upper and lower case letters, a number and a symbol",
            ],
            LEGAL_OUTDATED,
            ...CODE_SENT_ERRORS,
            VALIDATION,
            BAD_JSON,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/register/verify": {
      post: {
        tags: ["Auth"],
        summary: "Sign up, step 2: the code",
        description:
          "Creates the member **active** right away (no admin approval), records the accepted Terms / Privacy, marks the email / " +
          "number the code went to as verified and signs them in. Signed up with a mobile number **and** an email: the email is saved " +
          "unconfirmed (`member.emailVerified: false`) and one email is sent to it with a **Confirm my email** button (GET /auth/confirm-email) " +
          "and the same as a 6-digit code (POST /profile/email/verify `{ code }`), both valid 24 hours; Profile → Send email again: POST " +
          "/profile/email/resend. Booking never waits for the email. Send the mobile number with the code (the email may be sent too).",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["code"],
            properties: { ...CONTACT, code: OTP_CODE, ...SIGN_IN_DEVICE },
          },
          { phone: "+1 555 123 4567", code: "482913" },
        ),
        responses: {
          201: ok(
            "Registered and signed in",
            { $ref: "#/components/schemas/AuthResult" },
            {
              ...authResultExample,
              member: {
                ...profileExample,
                email: null,
                emailVerified: false,
                phoneVerified: true,
              },
            },
          ),
          400: errors(400, [
            [
              "OTP_INVALID",
              "Wrong, used, replaced or over-used code (5 wrong tries end it): request a new one",
            ],
            [
              "OTP_EXPIRED",
              'The code\'s minute is up: "The OTP has expired. Please try again." Request a new one',
            ],
            [
              "EMAIL_ALREADY_EXISTS",
              "Someone registered this email in the meantime",
            ],
            [
              "PHONE_ALREADY_EXISTS",
              "Someone registered this number in the meantime",
            ],
            ...CONTACT_ERRORS,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with email or mobile number and password",
        description:
          "If `mustChangePassword` is true (temporary password from an admin), show the change-password screen next." +
          "\n\n**Two-factor authentication on:** the first step is right but no tokens are issued; the answer is `200` with " +
          '`code: "TWO_FACTOR_REQUIRED"` and `data: { twoFactorRequired: true, challengeToken, expiresInSeconds: 300 }`. Open the ' +
          '"Enter your authenticator code" screen and send the code with the challenge to `POST /auth/2fa/verify`.',
        requestBody: jsonBody(
          {
            type: "object",
            required: ["password"],
            properties: {
              ...CONTACT,
              password: { type: "string", format: "password" },
              ...SIGN_IN_DEVICE,
            },
          },
          { email: "mona@example.com", password: "Secret123!" },
        ),
        responses: {
          200: ok(
            "Signed in",
            { $ref: "#/components/schemas/AuthResult" },
            authResultExample,
          ),
          400: errors(400, [
            [
              "INVALID_CREDENTIALS",
              "Wrong or unknown email / number, or wrong password — one answer, no reason given",
            ],
            ...NOT_ACTIVE,
            ...CONTACT_ERRORS,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/otp/send": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with a code, step 1: send it",
        description:
          "Sends a 6-digit code to the member's email or mobile number. An unknown email / number, or an account that can't " +
          "sign in, gets the same answer but no code (`/auth/otp/verify` then answers `OTP_INVALID`), so the answer never tells " +
          "which numbers have an account. A badly written one: `INVALID_CREDENTIALS`. Next: `/auth/otp/verify`.",
        requestBody: jsonBody(
          { type: "object", properties: { ...CONTACT, ...APP_SIGNATURE } },
          { phone: "+1 555 123 4567", appSignature: "FA+9qCX9VSu" },
        ),
        responses: {
          200: ok("Code sent", CODE_SENT, codeSentExample),
          400: errors(400, [
            ...NOT_REGISTERED,
            ...CONTACT_ERRORS,
            ...CODE_SENT_ERRORS,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/otp/verify": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with a code, step 2",
        description:
          "Signs in and marks the email / number as verified." +
          "\n\n**Two-factor authentication on:** the first step is right but no tokens are issued; the answer is `200` with " +
          '`code: "TWO_FACTOR_REQUIRED"` and `data: { twoFactorRequired: true, challengeToken, expiresInSeconds: 300 }`. Open the ' +
          '"Enter your authenticator code" screen and send the code with the challenge to `POST /auth/2fa/verify`.',
        requestBody: jsonBody(
          {
            type: "object",
            required: ["code"],
            properties: { ...CONTACT, code: OTP_CODE, ...SIGN_IN_DEVICE },
          },
          { phone: "+1 555 123 4567", code: "482913" },
        ),
        responses: {
          200: ok(
            "Signed in",
            { $ref: "#/components/schemas/AuthResult" },
            authResultExample,
          ),
          400: errors(400, [
            [
              "OTP_INVALID",
              "Wrong, used, replaced or over-used code (5 wrong tries end it): request a new one",
            ],
            [
              "OTP_EXPIRED",
              'The code\'s minute is up: "The OTP has expired. Please try again." Request a new one',
            ],
            ...NOT_ACTIVE,
            ...CONTACT_ERRORS,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/google": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with Google",
        description:
          "Send the **ID token** from Google Sign-In on the phone (not the access token). The server checks Google's signature and that the token " +
          "was issued for one of its `GOOGLE_CLIENT_IDS`. It signs in the member linked to that Google account; otherwise links the account to the " +
          "member with the same verified email; otherwise creates a new member (`isNewMember: true`, no phone yet).\n\n" +
          "New members are active right away. Send `acceptedLegal` when the screen showed the Terms / Privacy; otherwise check " +
          "`legalPending` on the profile after sign-in." +
          "\n\n**Two-factor authentication on:** the first step is right but no tokens are issued; the answer is `200` with " +
          '`code: "TWO_FACTOR_REQUIRED"` and `data: { twoFactorRequired: true, challengeToken, expiresInSeconds: 300 }`. Open the ' +
          '"Enter your authenticator code" screen and send the code with the challenge to `POST /auth/2fa/verify`.',
        parameters: [{ $ref: "#/components/parameters/AcceptLanguage" }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["idToken"],
            properties: {
              idToken: { type: "string", description: "Google ID token (JWT)" },
              ...SIGN_IN_DEVICE,
              ...ACCEPTED_LEGAL,
            },
          },
          {
            idToken: "eyJhbGciOiJSUzI1NiIsImtpZCI6…",
            deviceName: "Mona's iPhone",
          },
        ),
        responses: {
          200: ok(
            "Signed in",
            {
              allOf: [
                { $ref: "#/components/schemas/AuthResult" },
                {
                  type: "object",
                  properties: {
                    isNewMember: {
                      type: "boolean",
                      description:
                        "A member was just created for this Google account",
                    },
                  },
                },
              ],
            },
            {
              ...authResultExample,
              isNewMember: false,
              member: { ...profileExample, googleLinked: true },
            },
          ),
          400: errors(400, [
            [
              "GOOGLE_TOKEN_INVALID",
              "The ID token is invalid, expired, or for another app",
            ],
            [
              "GOOGLE_EMAIL_NOT_VERIFIED",
              "The Google account's email isn't verified",
            ],
            [
              "GOOGLE_ACCOUNT_MISMATCH",
              "This email is already linked to a different Google account",
            ],
            [
              "GOOGLE_SIGN_IN_DISABLED",
              "Google sign-in isn't set up on the server (GOOGLE_CLIENT_IDS)",
            ],
            LEGAL_OUTDATED,
            ...NOT_ACTIVE,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/apple": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with Apple",
        description:
          "Send the **identity token** from Sign in with Apple on the phone. The server checks Apple's signature and that the token " +
          "was issued for one of its `APPLE_CLIENT_IDS` (the iOS bundle id, and the Services ID for Android / web). It signs in the " +
          "member linked to that Apple account; otherwise links the account to the member with the same verified email; otherwise " +
          "creates a new member (`isNewMember: true`). Apple may hide the email (a relay address) and gives the **name only the " +
          "first time**: send `name` then." +
          "\n\n**Two-factor authentication on:** the first step is right but no tokens are issued; the answer is `200` with " +
          '`code: "TWO_FACTOR_REQUIRED"` and `data: { twoFactorRequired: true, challengeToken, expiresInSeconds: 300 }`. Open the ' +
          '"Enter your authenticator code" screen and send the code with the challenge to `POST /auth/2fa/verify`.',
        requestBody: jsonBody(
          {
            type: "object",
            required: ["identityToken"],
            properties: {
              identityToken: {
                type: "string",
                description: "Apple identity token (JWT)",
              },
              name: {
                type: "string",
                maxLength: 100,
                description:
                  "Only Apple's first answer has it: used for a new account",
              },
              ...SIGN_IN_DEVICE,
              ...ACCEPTED_LEGAL,
            },
          },
          {
            identityToken: "eyJraWQiOiJXNldjT0tCIiwiYWxnIjoiUlMyNTYifQ…",
            name: "Mona Saeed",
          },
        ),
        responses: {
          200: ok(
            "Signed in",
            {
              allOf: [
                { $ref: "#/components/schemas/AuthResult" },
                {
                  type: "object",
                  properties: {
                    isNewMember: {
                      type: "boolean",
                      description:
                        "A member was just created for this Apple account",
                    },
                  },
                },
              ],
            },
            {
              ...authResultExample,
              isNewMember: true,
              member: {
                ...profileExample,
                appleLinked: true,
                hasPassword: false,
              },
            },
          ),
          400: errors(400, [
            [
              "APPLE_TOKEN_INVALID",
              "The identity token is invalid, expired, or for another app",
            ],
            [
              "APPLE_ACCOUNT_MISMATCH",
              "This email is already linked to a different Apple account",
            ],
            [
              "APPLE_SIGN_IN_DISABLED",
              "Sign in with Apple isn't set up on the server (APPLE_CLIENT_IDS)",
            ],
            LEGAL_OUTDATED,
            ...NOT_ACTIVE,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/2fa/setup": {
      post: {
        tags: ["Two-factor"],
        summary: "Two-factor, step 1: a new secret for the authenticator app",
        description:
          "Creates a new secret (saved encrypted, **not live yet**) and returns it with an `otpauth://` URI: draw the QR from " +
          "`otpauthUri` and show `secret` as text. Calling it again before enabling replaces the secret. Next: `/auth/2fa/enable`. " +
          'Successes on /auth/2fa/* carry `code: "OK"` and a `message`; every 2FA error is a **400** (never 401).',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object" }, {}),
        responses: {
          200: ok(
            "Scan it",
            {
              type: "object",
              properties: {
                secret: { type: "string" },
                otpauthUri: { type: "string" },
              },
            },
            {
              secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
              otpauthUri:
                "otpauth://totp/MyApp%3Asara%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=MyApp&algorithm=SHA1&digits=6&period=30",
            },
          ),
          400: errors(400, [
            [
              "TWO_FACTOR_ALREADY_ENABLED",
              "It's already on: refresh the profile",
            ],
            [
              "TWO_FACTOR_UNAVAILABLE",
              "2FA isn't set up on the server (TWO_FACTOR_ENCRYPTION_KEY)",
            ],
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/auth/2fa/enable": {
      post: {
        tags: ["Two-factor"],
        summary: "Two-factor, step 2: turn it on with the first code",
        description:
          "The first 6-digit code from the authenticator app. Turns 2FA on and returns **10 backup codes, shown once** (each works " +
          "once instead of a code, at sign-in or to turn 2FA off). New backup codes: turn 2FA off and on again.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["code"],
            properties: { code: OTP_CODE },
          },
          { code: "492039" },
        ),
        responses: {
          200: ok(
            "On",
            {
              type: "object",
              properties: {
                backupCodes: { type: "array", items: { type: "string" } },
              },
            },
            { backupCodes: ["7KQ2-9XMA", "P4TD-2WNE", "…8 more"] },
          ),
          400: errors(400, [
            [
              "INVALID_TWO_FACTOR_CODE",
              "Wrong code, or setup wasn't called first",
            ],
            ["TWO_FACTOR_ALREADY_ENABLED", "It's already on"],
            [
              "TOO_MANY_ATTEMPTS",
              "5 wrong codes within 15 minutes: locked for 15 minutes",
            ],
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/auth/2fa/verify": {
      post: {
        tags: ["Two-factor"],
        summary: "Sign in with two-factor: the code",
        description:
          "After a sign-in answered `TWO_FACTOR_REQUIRED`: the `challengeToken` plus the 6-digit `code` **or** a `backupCode`. No " +
          "Bearer token. The answer is the same as a normal sign-in (tokens + profile). A challenge works **once** and for **5 " +
          "minutes**; a new sign-in replaces it. The challenge token is never accepted as an access token.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["challengeToken"],
            properties: {
              challengeToken: { type: "string" },
              code: OTP_CODE,
              backupCode: { type: "string", example: "7KQ2-9XMA" },
            },
          },
          { challengeToken: "mB7d0Qe1…", code: "492039" },
        ),
        responses: {
          200: ok(
            "Signed in",
            { $ref: "#/components/schemas/AuthResult" },
            {
              ...authResultExample,
              member: { ...profileExample, twoFactorEnabled: true },
            },
          ),
          400: errors(400, [
            [
              "INVALID_TWO_FACTOR_CODE",
              "Wrong or already used code, or unknown / used backup code: clear the boxes",
            ],
            [
              "TWO_FACTOR_CHALLENGE_EXPIRED",
              "Challenge invalid, used, or older than 5 minutes: back to sign-in",
            ],
            [
              "TOO_MANY_ATTEMPTS",
              "5 wrong codes within 15 minutes: back to sign-in",
            ],
            ...NOT_ACTIVE,
            VALIDATION,
          ]),
        },
      },
    },
    "/api/v1/auth/2fa/disable": {
      post: {
        tags: ["Two-factor"],
        summary: "Turn two-factor off",
        description:
          "A current code **or** a backup code. Clears the secret; the backup codes stop working. Works for Google-only accounts " +
          "too (no password needed). A member who lost their phone and backup codes contacts support: a super admin can turn it off " +
          "in the dashboard.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            properties: { code: OTP_CODE, backupCode: { type: "string" } },
          },
          { code: "492039" },
        ),
        responses: {
          200: ok("Off (`data` is null)", { type: "object", nullable: true }),
          400: errors(400, [
            ["INVALID_TWO_FACTOR_CODE", "Wrong code or backup code"],
            ["TWO_FACTOR_NOT_ENABLED", "It's already off: refresh the profile"],
            [
              "TOO_MANY_ATTEMPTS",
              "5 wrong codes within 15 minutes: locked for 15 minutes",
            ],
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/auth/refresh": {
      post: {
        tags: ["Auth"],
        summary: "Get new tokens with the refresh token",
        description:
          "Call when a request fails with 401 `TOKEN_EXPIRED` (once, then retry the request once), or just before the access token expires by the " +
          "server's clock. Returns a new access token **and a new refresh token** (another 7 days); the old refresh token stops working. " +
          "Only a 401 from here ends the session (sign in again); a time-out or lost connection doesn't: keep the tokens and retry later.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["refreshToken"],
            properties: { refreshToken: { type: "string" } },
          },
          { refreshToken: "q8Zb0Q3tV1…" },
        ),
        responses: {
          200: ok(
            "New tokens",
            { $ref: "#/components/schemas/Tokens" },
            tokensExample,
          ),
          400: errors(400, [VALIDATION, BAD_JSON]),
          401: errors(401, [
            ["REFRESH_TOKEN_INVALID", "Unknown or signed-out refresh token"],
            [
              "REFRESH_TOKEN_EXPIRED",
              "No sign-in or refresh for 7 days (REFRESH_TOKEN_DAYS)",
            ],
            [
              "REFRESH_TOKEN_REUSED",
              "An old refresh token was used again; the whole sign-in was revoked for safety",
            ],
            ...NOT_ACTIVE,
          ]),
        },
      },
    },
    "/api/v1/auth/logout": {
      post: {
        tags: ["Auth"],
        summary: "Sign out this device",
        description:
          "The refresh token (and every token refreshed from it) stops working. Always succeeds. The app should also delete its stored tokens.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["refreshToken"],
            properties: { refreshToken: { type: "string" } },
          },
          { refreshToken: "q8Zb0Q3tV1…" },
        ),
        responses: {
          200: ok(
            "Signed out",
            {
              type: "object",
              properties: { loggedOut: { type: "boolean", example: true } },
            },
            { loggedOut: true },
          ),
          400: errors(400, [VALIDATION, BAD_JSON]),
        },
      },
    },
    "/api/v1/auth/forgot-password": {
      post: {
        tags: ["Auth"],
        summary: "Forgot password: send a code",
        description:
          "Sends a 6-digit code to the email or mobile number; asking again (after `resendAfterSeconds`) replaces it. The email / number " +
          "gets the same answer whether or not it has an account (none: no code goes out, and the next steps answer `OTP_INVALID`), " +
          "so it never tells which numbers have one. " +
          "Next: `/auth/forgot-password/verify`.",
        requestBody: jsonBody(
          { type: "object", properties: { ...CONTACT, ...APP_SIGNATURE } },
          { email: "mona@example.com" },
        ),
        responses: {
          200: ok(
            "Code sent",
            {
              allOf: [
                CODE_SENT,
                { type: "object", properties: { sent: { type: "boolean" } } },
              ],
            },
            {
              sent: true,
              ...codeSentExample,
              channel: "email",
              destination: "mo***@example.com",
            },
          ),
          400: errors(400, [
            ...NOT_REGISTERED,
            ...CONTACT_ERRORS,
            ...CODE_SENT_ERRORS,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/forgot-password/verify": {
      post: {
        tags: ["Auth"],
        summary: "Forgot password: check the code",
        description:
          "Step 2 of 3. Checks the code (wrong tries count: 5 end it) without using it up, so the app can open the new-password " +
          "screen. Keep the code: step 3 (`/auth/reset-password`) sends it again with the new password. The code expires 10 minutes " +
          "after it was sent (`expiresInSeconds` is what's left); after that both steps answer `OTP_EXPIRED`.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["code"],
            properties: { ...CONTACT, code: OTP_CODE },
          },
          { email: "mona@example.com", code: "482913" },
        ),
        responses: {
          200: ok(
            "The code is right",
            {
              type: "object",
              properties: {
                verified: { type: "boolean", example: true },
                expiresInSeconds: { type: "integer", example: 540 },
              },
            },
            { verified: true, expiresInSeconds: 540 },
          ),
          400: errors(400, [
            [
              "OTP_INVALID",
              "Wrong, replaced or over-used code (5 wrong tries end it): request a new one",
            ],
            [
              "OTP_EXPIRED",
              'The code\'s minute is up: "The OTP has expired. Please try again." Request a new one',
            ],
            ...NOT_REGISTERED,
            ...CONTACT_ERRORS,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/reset-password": {
      post: {
        tags: ["Auth"],
        summary: "Forgot password: set a new password with the code",
        description:
          "Step 3 of 3. Send the same email / number and code as step 2 with the new password. If the member waited too long and the " +
          "code has expired: `OTP_EXPIRED` (start again with `/auth/forgot-password`). All devices are signed out; the app then signs in " +
          "with the new password.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["code", "newPassword"],
            properties: {
              ...CONTACT,
              code: OTP_CODE,
              newPassword: {
                type: "string",
                minLength: 8,
                maxLength: 72,
                format: "password",
                description: "Upper + lower case letter, number and symbol",
              },
            },
          },
          {
            email: "mona@example.com",
            code: "482913",
            newPassword: "NewSecret456!",
          },
        ),
        responses: {
          200: ok(
            "Password changed",
            {
              type: "object",
              properties: { passwordReset: { type: "boolean", example: true } },
            },
            { passwordReset: true },
          ),
          400: errors(400, [
            [
              "OTP_INVALID",
              "Wrong, used, replaced or over-used code (5 wrong tries end it): request a new one",
            ],
            [
              "OTP_EXPIRED",
              'The code\'s minute is up: "The OTP has expired. Please try again." Request a new one',
            ],
            ["WEAK_PASSWORD", "The new password isn't strong enough"],
            ...NOT_REGISTERED,
            ...CONTACT_ERRORS,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/change-password": {
      post: {
        tags: ["Auth"],
        summary: "Change password (signed in)",
        description:
          "Also replaces a temporary password from an admin (clears `mustChangePassword`). Other devices are signed out; this one stays signed in.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["currentPassword", "newPassword"],
            properties: {
              currentPassword: { type: "string", format: "password" },
              newPassword: {
                type: "string",
                minLength: 8,
                maxLength: 72,
                format: "password",
                description: "Upper + lower case letter, number and symbol",
              },
            },
          },
          { currentPassword: "Temp1234abcd", newPassword: "NewSecret456!" },
        ),
        responses: {
          200: ok(
            "Password changed",
            {
              type: "object",
              properties: {
                passwordChanged: { type: "boolean" },
                mustChangePassword: { type: "boolean" },
              },
            },
            { passwordChanged: true, mustChangePassword: false },
          ),
          400: errors(400, [
            ["CURRENT_PASSWORD_INCORRECT", "Current password is incorrect"],
            [
              "PASSWORD_UNCHANGED",
              "The new password is the same as the current one",
            ],
            [
              "NO_PASSWORD_SET",
              "Google-only account: use forgot password to set one",
            ],
            VALIDATION,
            TOO_MANY,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/devices/register": {
      post: {
        tags: ["Devices"],
        summary: "Register this device's FCM token",
        description:
          "Saves the FCM token for the signed-in member on this device (from `X-Device-Id` / `X-Platform`, both **required** here; " +
          "`X-App-Version` and the `Accept-Language` language are saved too). The member comes from the access token, never from the body. One record " +
          "per member and device: calling again updates it. An FCM token belongs to one install, so if another member was registered " +
          "with this token or this device, they stop getting notifications here.\n\nCall after sign-in, when the app starts signed in, " +
          "and when Firebase gives a new token. Sign-out (logout, password reset, or a password change on another device) stops " +
          "notifications to that device until it registers again.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["fcmToken"],
            properties: {
              fcmToken: {
                type: "string",
                description: "From FirebaseMessaging.getToken()",
              },
            },
          },
          { fcmToken: "dGhpcyBpcyBhbiBGQ00gdG9rZW4…" },
        ),
        responses: {
          201: ok(
            "Device registered for the first time",
            { $ref: "#/components/schemas/Device" },
            deviceExample,
          ),
          200: ok(
            "Device updated (new token or versions)",
            { $ref: "#/components/schemas/Device" },
            deviceExample,
          ),
          400: errors(400, [
            [
              "INVALID_DEVICE_HEADERS",
              "X-Device-Id and/or X-Platform (android | ios) is missing or invalid",
            ],
            VALIDATION,
            BAD_JSON,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/app/version": {
      get: {
        tags: ["App"],
        summary: "Is this app version supported?",
        description:
          "Call at app start (no sign-in). Uses `X-Platform` and `X-App-Version`. `updateRequired`: block the app and open `storeUrl`. " +
          "`updateAvailable`: suggest the update. This endpoint answers even for versions below the minimum, and during maintenance: " +
          "`maintenance.on` → show the maintenance screen with `message` (the team's, in the app's language) and `until` (when it should end, or null); every other call answers MAINTENANCE meanwhile.",
        responses: {
          200: ok(
            "Version status",
            {
              type: "object",
              properties: {
                platform: { type: "string", enum: ["android", "ios"] },
                version: { type: "string", nullable: true },
                apiVersion: {
                  type: "string",
                  example: "v1",
                  description:
                    "The API contract this server offers the app at /api/v1",
                },
                minVersion: { type: "string", nullable: true },
                latestVersion: { type: "string", nullable: true },
                updateRequired: { type: "boolean" },
                updateAvailable: { type: "boolean" },
                storeUrl: { type: "string", nullable: true },
                message: {
                  type: "string",
                  nullable: true,
                  description:
                    "A note from the team with the update (what's new / why), in the app's language; show it in the update dialog when there is one",
                },
                maintenance: {
                  type: "object",
                  properties: { on: { type: "boolean" }, message: { type: "string", nullable: true }, until: { type: "string", format: "date-time", nullable: true } },
                },
              },
            },
            {
              platform: "android",
              version: "1.0.0",
              apiVersion: "v1",
              minVersion: "1.0.0",
              latestVersion: "1.2.0",
              updateRequired: false,
              updateAvailable: true,
              storeUrl: "https://play.google.com/store/apps/details?id=…",
              message: "A faster app and a new look.",
              maintenance: { on: false, message: null, until: null },
            },
          ),
        },
      },
    },
    "/api/v1/app/errors": {
      post: {
        tags: ["App"],
        summary: "Report an error or crash from the app",
        description:
          "Stored in api_error_logs with the device headers, so app-side problems can be traced like API ones. No sign-in needed; send the " +
          "access token if there is one and the member is attached. Never include passwords or tokens. Rate limited per device.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["message"],
            properties: {
              level: {
                type: "string",
                enum: ["crash", "error"],
                default: "error",
              },
              code: {
                type: "string",
                maxLength: 100,
                description: "The app's own error code",
              },
              message: { type: "string", maxLength: 2000 },
              stack: { type: "string", maxLength: 20000 },
              screen: { type: "string", maxLength: 200 },
              context: {
                type: "object",
                additionalProperties: true,
                description: "Up to 30 small string / number / boolean values",
              },
            },
          },
          {
            level: "error",
            code: "PROFILE_PARSE_FAILED",
            message: "type 'Null' is not a subtype of type 'String'",
            screen: "ProfileScreen",
          },
        ),
        responses: {
          201: ok(
            "Stored",
            { type: "object", properties: { received: { type: "boolean" } } },
            { received: true },
          ),
          400: errors(400, [VALIDATION, BAD_JSON, TOO_MANY]),
        },
      },
    },
    "/api/v1/catalog": {
      get: {
        tags: ["Services"],
        summary: "The categories for Home, Home's featured services, and what the booking form needs",
        description:
          "The categories Cleany's team switched on, in order, in the app's language (`nameEn` / `nameAr`: both names; `keywords`: " +
          "search words in both languages; `tips`: the booking form's \"Good to know\"). `providers`: how many companies customers " +
          "can book in it now (Cleany included); `lowest`: the lowest hourly and starting prices shown in it. `include=types,providers`: " +
          "each category also has its `types` and `providers` as on GET /catalog/{key} (one call at start instead of one per " +
          "category). `families`: the families, each with `name`, `subtitle` (a short line under it, C108; null: none set) and `photo` (null: none set). `featured`: Home's featured services (open the category's form with that " +
          "service). `booking`: service hours, times of day (with `name`), closed days, how many services fit one visit, `estimate` " +
          "(the rounding and the Auto team table: [up to worker-hours, team]) and `policy` (moving at least 24 h before, cancelling " +
          "free until 24 h before then 50 %, the 45-minute site visit, a quotation's 3 days, the note shown after booking). " +
          "`discounts`: one per visit, the largest, never on materials; the first booking's `categories` and, signed in, " +
          "`eligible`. No sign-in needed; cached for a short time (CACHE_SECONDS).",
        parameters: [
          { name: "include", in: "query", required: false, schema: { type: "string" }, example: "types,providers", description: "types, providers: each category with them" },
        ],
        security: [{}, { bearerAuth: [] }],
        responses: {
          200: ok("The catalog", CATALOG_SCHEMA, {
            areas: [{ key: "al_sadd", name: "Al Sadd" }, { key: "lusail", name: "Lusail" }],
            categories: [
              {
                key: "residential_cleaning",
                family: "cleaning",
                name: "Residential Cleaning",
                description: "…",
                icon: "home",
                tint: "#b38446",
                photo: { small: "…/residential_cleaning-small.webp", medium: "…", large: "…", width: 1600, height: 1067 },
                photoPosition: "50% 40%",
                pricing: "estimate",
                providers: 3,
                lowest: { hourly: 35, from: null },
                nameEn: "Residential Cleaning",
                nameAr: "تنظيف المنازل",
                tips: ["Clear the floors before the team arrives."],
                keywords: ["home", "maid", "منزل", "خادمة"],
              },
            ],
            families: [
              { key: "cleaning", name: "Cleaning", subtitle: "Homes, offices and deep cleans", photo: { small: "…/small.webp", medium: "…/medium.webp", large: "…/large.webp", width: 1600, height: 1000 } },
              { key: "maintenance", name: "Maintenance", subtitle: null, photo: null },
            ],
            featured: [{ category: "residential_cleaning", type: "res_regular", name: "Regular home cleaning", summary: "Weekly or one-off", icon: "broom", pricing: "estimate", photo: null }],
            booking: {
              hours: { sat: ["08:00", "20:00"], fri: ["13:00", "20:00"] },
              windows: [{ k: "morning", from: "08:00", to: "12:00", name: "Morning" }],
              leadMinutes: 120,
              daysAhead: 30,
              closedDays: [{ day: "2026-12-18", name: "National Day" }],
              maxTypes: 4,
              maxTypeHours: 8,
              maxVisitHours: 10,
              vatRate: 0,
              estimate: { roundTo: 0.5, autoWorkers: [[4, 1], [10, 2], [18, 3], [28, 4], [9999, 5]], maxWorkers: 5, materialsPerHour: 10 },
              policy: { rescheduleMinHours: 24, freeCancelHours: 24, lateCancelFeePct: 50, siteVisitMinutes: 45, siteVisitFee: 0, quoteValidDays: 3, confirmationNote: "The company confirms within 2 hours." },
            },
            discounts: { firstBooking: { pct: 15, categories: ["residential_cleaning", "deep_cleaning"], eligible: true }, morning: { pct: 10, days: ["sun", "mon", "tue", "wed"], window: "morning" } },
          }),
        },
      },
    },
    "/api/v1/catalog/{category}": {
      get: {
        tags: ["Services"],
        summary: "A category: its services, and the companies customers can book in it",
        description:
          "`types`: the booking form's services. `providers`: Cleany first, then the partner companies showing in the category (approved " +
          "services, switched on, and money in the company's wallet for the category), each with its own services and prices: hourly " +
          "(per worker-hour), fixed (the visit), from (a starting price; a quotation follows) or quote. Each type: `summary`, `photo`, " +
          "`included` / `excluded`, `teamSize` (null: from the hours), `audience` (home · business · both), `defaultHours` (null: the " +
          "minimum), `featured`, and `estimate` (worker-hours = base + rooms × room + bathrooms × bath, or size ÷ sqm, at least " +
          "minHours; null for a quoted service). Each provider's company has `logo` and `areas`. Opening it adds the category to " +
          "\"recently viewed\"; `record=false` doesn't (loading it in the background).",
        parameters: [
          { name: "category", in: "path", required: true, schema: { type: "string" }, example: "residential_cleaning" },
          { name: "record", in: "query", required: false, schema: { type: "boolean", default: true } },
        ],
        responses: {
          200: ok("The category", { type: "object" }, {
            category: { key: "residential_cleaning", name: "Residential Cleaning", pricing: "estimate", providers: 3, lowest: { hourly: 35, from: null } },
            types: [
              {
                key: "res_regular",
                name: "Regular home cleaning",
                description: "",
                summary: "Weekly or one-off",
                icon: "broom",
                photo: null,
                pricing: "estimate",
                minHours: 2,
                defaultHours: 2,
                included: ["Dusting", "Floors", "Kitchen surfaces"],
                excluded: ["Inside the oven"],
                teamSize: null,
                audience: { key: "home", name: "Homes" },
                featured: true,
                estimate: { minHours: 2, base: 1, room: 0.75, bath: 0.5, sqm: 45 },
              },
            ],
            providers: [
              {
                company: { id: "…", kind: "cleany", name: "Cleany", tagline: "", color: null, logo: null, areas: [{ key: "al_sadd", name: "Al Sadd" }] },
                materialsPerHour: 10,
                services: [{ id: "…", typeKey: "res_regular", name: "Regular home cleaning", description: "", priceType: "hourly", price: 40, minHours: 2, photo: null }],
              },
            ],
          }),
          400: errors(400, [["CATEGORY_NOT_FOUND", "No such category, or it is switched off"]]),
        },
      },
    },
    "/api/v1/companies": {
      get: {
        tags: ["Services"],
        summary: "The partner companies customers can book now",
        description:
          "Active partners (their profile published by Cleany) with an active account and at least one service showing (approved, " +
          "switched on, and money in the company's wallet for its category): premium, then featured listings first, then the " +
          "partners longest with Cleany. `category`: only the companies with a service in it. What customers read is the published " +
          "profile (a change waiting for Cleany isn't shown). Each row: `about`, `website`, `materialsPerHour`, `rating` (published " +
          "reviews' average; null: none), `reviewsCount`, `jobsDone`, `responseMinutes` (how fast it usually answers a new request; " +
          "null under 3 requests), `badges`, `languages`, `listing` (standard · featured · premium), `featured`, `promo` (null: none), " +
          "`coverPosition`. No sign-in needed; cached for a short time (CACHE_SECONDS). A page of the list: `items`, with `total`, " +
          "`page`, `pageSize` and `pages`.",
        parameters: [
          { name: "category", in: "query", required: false, schema: { type: "string" }, example: "residential_cleaning" },
          { name: "area", in: "query", required: false, schema: { type: "string" }, example: "the_pearl", description: "Only companies working in this area" },
          { name: "q", in: "query", required: false, schema: { type: "string" }, description: "A part of the name" },
          { name: "sort", in: "query", required: false, schema: { type: "string", enum: ["featured", "name", "price", "newest"], default: "featured" }, description: "featured: premium and featured listings, then partners longest with Cleany · price: the lowest price first" },
          ...PAGING,
        ],
        responses: {
          200: ok("The companies", { type: "object" }, {
            total: 2,
            page: 1,
            pageSize: 20,
            pages: 1,
            items: [
              {
                id: "5a1d0000-0000-4000-8000-000000000001",
                kind: "partner",
                name: "Sidra Cleaning Services",
                tagline: "Homes and offices, spotless every week",
                color: "#3E7C6B",
                logo: { small: "…-small.webp", medium: "…", large: "…", width: 512, height: 512 },
                cover: null,
                coverPosition: "50% 40%",
                about: "…",
                website: "https://sidra.qa",
                materialsPerHour: 12,
                rating: 4.8,
                reviewsCount: 37,
                jobsDone: 412,
                responseMinutes: 18,
                badges: [{ key: "verified", icon: "shield-check", name: "Verified by Cleany" }],
                languages: [{ key: "en", name: "English" }, { key: "ar", name: "Arabic" }],
                listing: "featured",
                featured: true,
                promo: "15% off deep cleaning this month",
                categories: [{ key: "residential_cleaning", name: "Residential Cleaning" }],
                services: 3,
                lowest: { hourly: 37, from: null },
                areas: [{ key: "al_sadd", name: "Al Sadd" }],
                hours: { days: "sat_thu", daysLabel: "Saturday to Thursday", from: "08:00", to: "20:00" },
                emergency: { key: "limited", label: "Yes, at set hours" },
                partnerSince: "2026-09-05T08:00:00.000Z",
              },
            ],
          }),
        },
      },
    },
    "/api/v1/companies/{id}": {
      get: {
        tags: ["Services"],
        summary: "A company's page (a partner's, or Cleany's own): its profile and the services customers can book",
        description:
          "The list's fields (`kind`: cleany · partner), the company's price for cleaning materials, and its services by category " +
          "(hourly, fixed, from or quote, as in /catalog/{category}). Book one with POST /estimate and the company's id. Opening it " +
          "adds it to \"recently viewed\"; `record=false` doesn't (loading it in the background).",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          { name: "record", in: "query", required: false, schema: { type: "boolean", default: true } },
        ],
        responses: {
          200: ok("The company", { type: "object" }, {
            company: {
              id: "5a1d0000-0000-4000-8000-000000000001",
              kind: "partner",
              name: "Sidra Cleaning Services",
              tagline: "Homes and offices, spotless every week",
              color: "#3E7C6B",
              logo: { small: "…-small.webp", medium: "…", large: "…", width: 512, height: 512 },
              cover: null,
              coverPosition: "50% 40%",
              about: "…",
              website: "https://sidra.qa",
              materialsPerHour: 12,
              rating: 4.8,
              reviewsCount: 37,
              jobsDone: 412,
              responseMinutes: 18,
              badges: [{ key: "verified", icon: "shield-check", name: "Verified by Cleany" }],
              languages: [{ key: "en", name: "English" }, { key: "ar", name: "Arabic" }],
              listing: "featured",
              featured: true,
              promo: "15% off deep cleaning this month",
              categories: [{ key: "residential_cleaning", name: "Residential Cleaning" }],
              services: 3,
              lowest: { hourly: 37, from: null },
              areas: [{ key: "al_sadd", name: "Al Sadd" }],
              hours: { days: "sat_thu", daysLabel: "Saturday to Thursday", from: "08:00", to: "20:00" },
              emergency: { key: "limited", label: "Yes, at set hours" },
              partnerSince: "2026-09-05T08:00:00.000Z",
            },
            materialsPerHour: 12,
            categories: [
              {
                key: "residential_cleaning",
                name: "Residential Cleaning",
                pricing: "estimate",
                services: [{ id: "…", typeKey: "res_regular", name: "Regular home cleaning", description: "", priceType: "hourly", price: 37, minHours: null, photo: null }],
              },
            ],
          }),
          400: errors(400, [["COMPANY_NOT_FOUND", "No such company, or customers can't book it now"]]),
        },
      },
    },
    "/api/v1/booking/form": {
      get: {
        tags: ["Bookings"],
        summary: "The booking form: its steps, each family's questions, the labels, options and limits (no sign-in)",
        description:
          "The same kit as the website's form and the server's checks, in the app's language. `form[family][step]` lists the questions: " +
          "`{ key, required, when }`; a `when` is asked (and required) only when that condition holds (`conditions`: scheduled, " +
          "business, home, size: which answer turns it on). `common`: the customer, location and review steps every booking has. " +
          "`fields`: each question's `name`, `placeholder`, `hint`, `unit`. `options`: every list (`{ key, name, subtitle? }`). " +
          "`limits`: the photos (`files`: 4, `image_mb`: 10, `total_mb`: 40, `image_types`: photos only since 15 November, no videos), `fields` " +
          "(each question's `max` characters, or `min` / `max` for numbers, as POST /bookings checks them), `saved_address` (POST " +
          "/addresses' own), `cancel_note`, `review_comment`. `options` also has `access_suggestions` and `request_suggestions`: " +
          "lines to tap under the access and special instructions (the text then goes in as typed). `workers` is asked before the " +
          "schedule (the team the customer picks decides the free times); the location has no map link (the address's pin). `text`: " +
          "the estimate's and the confirmation's sentences, with placeholders the app fills in: `{h}` the hours (est_line, est_line_1, est_team, " +
          "est_team_1), `{n}` the workers (est_line, est_team), `{rate}` the hourly rate in QAR (est_line, est_line_1) or the VAT percent " +
          "(est_vat), `{company}` the company's name (est_note, confirm_note, and in `options`: provider and materials `cleany`, workers `auto`, pricing's first `subtitle`). Replace each one wherever it appears, texts and options alike; the other sentences " +
          "have none. A category asks its family's questions, so a new category needs no app update. The categories and their " +
          "services: GET /catalog.",
        responses: {
          200: ok("The form", { type: "object" }, {
            version: 2,
            steps: [{ key: "customer", name: "Customer details", subtitle: "Who the booking is for" }],
            families: [{ key: "cleaning", name: "Cleaning", pricing: "estimate" }],
            form: { cleaning: { property: [{ key: "property_type", required: true, when: null }, { key: "rooms", required: true, when: "home" }] } },
            common: { customer: [{ key: "company", required: true, when: "business" }] },
            conditions: { home: { field: "property_type", in: ["apartment", "villa"] }, scheduled: { field: "booking_type", in: ["scheduled"] } },
            fields: { size: { name: "Property size", unit: "m²", placeholder: "e.g. 150", hint: "Required for offices and commercial places" } },
            options: { booking_type: [{ key: "immediate", name: "Immediate", subtitle: "The first available team" }] },
            limits: { files: 4, image_mb: 10, total_mb: 40, description: 2000, instructions: 1000 },
            text: { confirm_note: { name: "{company} confirms the exact arrival time within your preferred time of day." }, est_line: { name: "{h} h × {n} workers × QAR {rate}" } },
          }),
        },
      },
    },
    "/api/v1/availability": {
      get: {
        tags: ["Bookings"],
        summary: "The free times of day for a visit with one company (the booking form's schedule step, the Next free times pop-up)",
        description:
          "Public. For each day from `from` (today when left out, up to the booking window), the morning, afternoon and evening, each `ok` when a team " +
          "trained for every service in `types` is on shift and free for the whole visit (`hours`, `teamSize`; 30 minutes of travel between jobs), " +
          "inside Cleany's service hours, the company's working hours and outside closed days, at least the lead time ahead; else `reason`: " +
          "`past` (over, or less than the lead time away: today's answers change as the day goes on), `closed` (Cleany or the company is closed then), " +
          "`no_team` (not enough people trained for these services work then, even with no other visits) or `full` (they're busy with other " +
          "visits, or the visit doesn't fit). " +
          "Requests waiting to be accepted and confirmed visits without a team count too. `next`: the next four free ones. " +
          "**The visit:** send the form's answers (`rooms`, `bathrooms`, `size`, `workers`, `typeHours`) and the server works out its " +
          "hours and team as POST /estimate does (`need` says what it used); or `hours` and `teamSize` (`workers` is the same as " +
          "teamSize). Without them: 2 hours, 1 person. Without `types`: any member counts (no skill check). **The area:** `area` or " +
          "`addressId` (signed in) answers AREA_NOT_SERVED at once for a company that doesn't work there. A time of day with the " +
          "quiet-morning discount has `promo { kind: \"morning\", pct }`: for a **Scheduled** visit only (POST /bookings applies it then). An Immediate booking never gets it: send `bookingType=immediate` and no `promo` comes; its price is POST /estimate without `date` and `window`. **The team:** use `need.teamSize` (and POST /estimate's `workers` / `maxWorkers`), never a size worked out in the app: the server never picks more than the company's trained members (Cleany: 1 for several cleaning services today).",
        parameters: [
          { name: "company", in: "query", schema: { type: "string", format: "uuid" }, description: "The company (Cleany when left out)" },
          { name: "types", in: "query", schema: { type: "string" }, example: "res_regular,deep_home", description: "service_types keys, comma-separated" },
          { name: "rooms", in: "query", schema: { type: "integer" } },
          { name: "bathrooms", in: "query", schema: { type: "integer" } },
          { name: "size", in: "query", schema: { type: "number" }, description: "m²" },
          { name: "workers", in: "query", schema: { type: "string" }, example: "auto", description: "\"auto\" or 1–5" },
          { name: "bookingType", in: "query", schema: { type: "string", enum: ["scheduled", "immediate"] }, description: "immediate: no `promo` (the morning offer is for Scheduled visits)" },
          { name: "typeHours", in: "query", schema: { type: "string" }, example: "res_regular:3,deep_home:2", description: "The hours the customer chose per service (1–8)" },
          { name: "hours", in: "query", schema: { type: "number", default: 2 }, description: "Without the form's answers" },
          { name: "teamSize", in: "query", schema: { type: "integer", default: 1 }, description: "Without the form's answers" },
          { name: "area", in: "query", schema: { type: "string" }, example: "al_sadd" },
          { name: "addressId", in: "query", schema: { type: "string", format: "uuid" }, description: "One of the customer's saved addresses (signed in)" },
          { name: "from", in: "query", schema: { type: "string", format: "date" } },
          { name: "days", in: "query", schema: { type: "integer", default: 7, maximum: 31 } },
        ],
        responses: {
          200: ok("Day by day, and the next free ones", { type: "object" }, {
            companyId: "5a1d0000-0000-4000-8000-000000000001",
            need: { hours: 3, teamSize: 2 },
            days: [{ day: "2026-11-15", windows: [{ k: "morning", from: "08:00", to: "12:00", ok: true, reason: null, start: "2026-11-15T05:00:00.000Z", promo: { kind: "morning", pct: 10 } }] }],
            next: [{ day: "2026-11-15", k: "morning", start: "2026-11-15T05:00:00.000Z" }],
          }),
          400: errors(400, [
            VALIDATION,
            TOO_MANY,
            ["COMPANY_NOT_FOUND", "No such company taking bookings"],
            ["SERVICE_NOT_FOUND", "One of `types` isn't in the catalogue"],
            ["AREA_NOT_SERVED", "The company doesn't work in the customer's area"],
            ["AREA_NOT_FOUND", "Not one of the areas Cleany serves"],
            ["ADDRESS_NOT_FOUND", "Not one of the customer's addresses"],
            ["SERVICE_NOT_OFFERED", "With the form's answers: the company doesn't offer one of these services"],
          ]),
        },
      },
    },
    "/api/v1/bookings": {
      post: {
        tags: ["Bookings"],
        summary: "Send a booking request (the six-step booking form)",
        // Signed in (the app) or not (the website)
        security: [{}, { bearerAuth: [] }],
        description:
          "Signed in or not (the website). The estimate's fields, plus `schedule` (immediate, or a date, a time of day and an optional alternative day), " +
          "`contact`, `address` (an area Cleany and the company serve; signed in, `addressId` instead: a saved address, with `address.notes` for this " +
          "visit only, e.g. a gate code or parking, added to the saved address's notes), `instructions` and `payment` (cash only for now; cards come with the card " +
          "gateway). Priced here like POST /estimate, and checked against the free times of day (Immediate takes the earliest free today or tomorrow). " +
          "The company accepts it at an exact arrival time in its company dashboard. A partner's order fee is taken from the category's wallet now. " +
          "Without an account the answer has `trackingToken` (the website's private link). The same `idempotencyKey` from a signed-in customer makes one booking. " +
          "**The form's other answers** go at the top level, as the booking kit's form asks them per family (each checked when sent, kept on " +
          "the booking's `answers` and shown to the company): `propertyType`, `frequency` (kept: repeat visits aren't created yet), `equipment`, " +
          "`description`, `started`, `urgency`, `problemLocation` (one or more places: a key or a list, kept as a list), `requiredServices`, `contract`, `facilityType`, `totalArea`, `floors`, " +
          "`facilityUnits`, `units`; plus `taxNumber` (a business's) and `termsVersion` (the Terms accepted on the last step). The address keeps " +
          "the map pin (`lat`/`lng`), `buildingName`, `floor` and `propertyType` (a saved address's too). Photos: POST /bookings/{id}/files right after.",
        requestBody: jsonBody(fromZod(bookingBody), {
          companyId: "5a1d0000-0000-4000-8000-000000000001",
          category: "deep_cleaning",
          types: ["deep_home"],
          rooms: 3,
          bathrooms: 2,
          workers: 2,
          materials: "company",
          schedule: { type: "scheduled", date: "2026-11-16", window: "afternoon", altDate: "2026-11-17" },
          contact: { type: "individual", name: "Fatima Al-Kaabi", phone: "+974 3344 5566", email: "fatima@example.qa" },
          address: { area: "the_pearl", zone: "66", street: "Porto Arabia", building: "9", buildingName: "Tower 9", unit: "1204", floor: "12", lat: 25.3701, lng: 51.5513, propertyType: "apartment", mapLink: "", notes: "Call on arrival." },
          instructions: "Please focus on the kitchen.",
          propertyType: "apartment",
          frequency: "once",
          equipment: "cleany",
          termsVersion: 3,
          payment: "cash",
          idempotencyKey: "5f0c…",
        }),
        responses: {
          201: ok("Sent", { type: "object" }, { id: "…", ref: "CLN-40002", status: "received", pricing: "estimate", total: 504, preferredDate: "2026-11-16", timeWindow: "afternoon", trackingToken: null }),
          400: errors(400, [
            VALIDATION,
            BAD_JSON,
            TOO_MANY,
            ["SERVICE_NOT_OFFERED", "The company doesn't offer one of these services now"],
            ["AREA_NOT_FOUND", "Not an area Cleany serves"],
            ["AREA_NOT_SERVED", "The company doesn't work in that area"],
            ["DATE_OUT_OF_RANGE", "Before today or past the booking window"],
            ["ALT_DATE_INVALID", "The alternative day is the same day or out of range"],
            ["SLOT_TAKEN", "No team is free for that time of day any more"],
            ["NO_TIME_FREE", "Immediate: nothing free today or tomorrow"],
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      get: {
        tags: ["Bookings"],
        summary: "The signed-in customer's bookings: a page, filtered and sorted",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "tab", in: "query", required: false, schema: { type: "string", enum: ["upcoming", "active", "past"] }, description: "The app's tabs: active is an assigned visit today, or one under way" },
          { name: "status", in: "query", required: false, schema: { type: "string" }, example: "confirmed" },
          { name: "category", in: "query", required: false, schema: { type: "string" } },
          { name: "q", in: "query", required: false, schema: { type: "string" }, description: "A part of the reference (CLN-40002)" },
          { name: "sort", in: "query", required: false, schema: { type: "string", enum: ["newest", "oldest", "date"], default: "newest" }, description: "date: the visit's day, soonest first" },
          ...PAGING,
        ],
        responses: {
          200: ok("Bookings, and each tab's count (`counts`)", { type: "object" }, {
            total: 1,
            page: 1,
            pageSize: 20,
            pages: 1,
            counts: { upcoming: 3, active: 1, past: 4 },
            items: [
              {
                id: "…",
                ref: "CLN-40002",
                status: "confirmed",
                pricing: "estimate",
                categoryKey: "deep_cleaning",
                preferredDate: "2026-11-16",
                timeWindow: "afternoon",
                startAt: "2026-11-16T10:00:00.000Z",
                endAt: "2026-11-16T14:00:00.000Z",
                arrivedAt: null,
                completedAt: null,
                total: 504,
                company: { id: "5a1d0000-0000-4000-8000-000000000001", kind: "partner", nameEn: "Sidra Cleaning Services", nameAr: "سدرة لخدمات التنظيف" },
                companyName: "Sidra Cleaning Services",
                services: [{ typeKey: "deep_home", nameEn: "Deep cleaning", nameAr: "التنظيف العميق" }],
                hours: 4,
                workers: 2,
                address: { area: { key: "the_pearl", nameEn: "The Pearl", nameAr: "اللؤلؤة" }, zone: "66", street: "Porto Arabia", building: "9" },
                reviewed: false,
                cancelRequest: null,
              },
            ],
          }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/bookings/{id}": {
      get: {
        tags: ["Bookings"],
        summary: "One booking, as its customer sees it: where it stands, the services, the price, the team, the quotations, the site visit, the timeline, and the decisions open now",
        description:
          "The signed-in customer's booking, or the one the website's private link opens: its token as `X-Booking-Token` (or `?token=`). " +
          "A request priced by quotation: the company books the free site visit (`siteVisit`: day, technician, then the inspection's " +
          "`issue`, `findings` and `photos`), then sends the final quotation (`quotes.final`, null until sent; `quotes.initial`: only on " +
          "requests made before 14 November). `can` says which of the customer's decisions are open. " +
          "`booking` has every answer (`answers`), the address (`address`: pin, building name, floor), the times (`startAt`, `endAt`, " +
          "`timeConfirmedAt`, `onTheWayAt`, `arrivedAt`, `startedAt`, `completedAt`, `cancelledAt`), `rescheduled` (how many times it was moved) " +
          "and `money` (`subtotal`, `discountKind`, `discount`, `vat`, `total`, `paymentMethod`, `paymentStatus`, and what the team " +
          "`collected`, with the `balance` still owed); `lines` the services (hours, rate, " +
          "amount, `done`, and the checklist's `state`: done · skipped · todo, with `skipReason`); `events` the timeline; `cancellation` the " +
          "customer's cancellation request (`free`: no fee; `refund`: what goes back of what's been paid); `team[] { id, name, nameAr, " +
          "jobTitle }` (no personal phones or photos); `quotes.final`: `subtotal` (parts + labour) + `vat` = `total` (= `amount`), `vatRate` " +
          "a percent, `parts` a number (the materials' total; each one in `materials`); `quotes.final.basis`: site_visit (priced after the site visit) or review (priced " +
          "from the request), `declineReasonKey` and each material's `nameAr`; `review { id, rating, tags, comment, status, reply, " +
          "createdAt }`; `files` the photos and " +
          "videos sent with it; `finishPhotos` the team's photos of the finished work; `due` what's still owed (`outstanding` after the visit, " +
          "also when the team collected less than the total, or a late cancellation's `late_fee`), else null; `booking.cancelReason`: the " +
          "company's reason when it couldn't do it (`unable`), when it gave one; " +
          "`reviewUntil` until when it can be rated; `policy.siteVisitFee` a quotation booking's inspection fee (0 = free, null on a priced booking).",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          { name: "X-Booking-Token", in: "header", required: false, schema: { type: "string" }, description: "Without an account: the token POST /bookings answered" },
        ],
        responses: {
          200: ok("The booking", BOOKING_DETAIL_SCHEMA, {
            booking: { id: "…", ref: "CLN-40004", status: "quote_sent", pricing: "quote" },
            quotes: { initial: null, final: { amount: 290, subtotal: 290, vat: 0, vatRate: 0, total: 290, issue: "Blocked drain line", work: ["Clear the drain line"], materials: [{ name: "Drain tray", nameAr: "صينية التصريف", qty: 1, price: 85, amount: 85 }], labour: 180, duration: { value: 3, unit: "hours" }, validUntil: "…", expired: false, status: "sent", sentAt: "…", declineReason: null, declineReasonKey: null, basis: "site_visit" } },
            policy: { siteVisitFee: 0 },
            siteVisit: { start: "…", end: "…", status: "done", technician: "Rahul Nair", issue: "Blocked drain line", findings: "The drain tray is cracked.", photos: [{ id: "…", kind: "image", name: "tray.webp", mimeType: "image/webp", sizeBytes: 120400, width: 1600, height: 1200, createdAt: "…", url: "/api/v1/bookings/…/files/…" }] },
            company: { id: "…", kind: "cleany", nameEn: "Cleany", nameAr: "كليني" },
            team: [{ id: "…", name: "Rahul Nair", nameAr: "راهول ناير", jobTitle: "Technician", photo: { url: "/api/v1/bookings/…/team/…/photo?v=…", updatedAt: "…" } }],
            lines: [{ id: "…", typeKey: "pl_block", nameEn: "Blocked drains", nameAr: "انسداد المجاري", hours: 3, rate: null, amount: null, done: false, state: "skipped", skipReason: "No access to the roof." }],
            cancellation: null,
            files: [{ id: "…", kind: "image", name: "leak.webp", mimeType: "image/webp", sizeBytes: 184220, width: 1600, height: 1200, createdAt: "…", url: "/api/v1/bookings/…/files/…" }],
            finishPhotos: [],
            due: null,
            reviewUntil: null,
            events: [{ kind: "status", status: "received", note: null, createdAt: "…" }],
            can: { approveVisit: false, declineVisit: false, acceptFinal: true, declineFinal: true, review: false, receipt: false },
            review: null,
          }),
          400: errors(400, [["BOOKING_NOT_FOUND", "Not yours, or no such booking"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/bookings/{id}/files": {
      post: {
        tags: ["Bookings"],
        summary: "Add the request's photos (step 5 of the booking form), right after POST /bookings",
        description:
          "multipart/form-data, field `files` (one or more). **Photos only** (since 15 November: a video answers `MEDIA_NOT_ALLOWED`). Up to **4** per booking in all; a photo up to **10 MB** (JPG, PNG or WebP: kept as " +
          "WebP; send iPhone HEIC photos as JPEG), **40 MB** in all. The type is read from the file itself, not its name. Until the work " +
          "starts. The company, its team member and Cleany's team see them with the order. Same owner rules as GET /bookings/{id}.",
        requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", required: ["files"], properties: { files: { type: "array", items: { type: "string", format: "binary" } } } } } } },
        responses: {
          201: ok("The booking's files now", { type: "object" }, { files: [{ id: "…", kind: "image", name: "leak.webp", mimeType: "image/webp", sizeBytes: 184220, width: 1600, height: 1200, createdAt: "…", url: "/api/v1/bookings/…/files/…" }] }),
          400: errors(400, [
            ["BOOKING_NOT_FOUND", "Not yours, or no such booking"],
            ["FILES_CLOSED", "The work has started (or the booking is closed)"],
            ["TOO_MANY_FILES", "More than 6 in all"],
            ["FILE_TOO_LARGE", "A photo over 10 MB"],
            ["VIDEO_TOO_LARGE", "A video over 40 MB"],
            ["FILES_TOO_LARGE", "Over 100 MB in all"],
            ["MEDIA_NOT_ALLOWED", "Not a photo (JPG, PNG, WebP) or a video (MP4, MOV, WebM): iPhone HEIC photos too"],
            VALIDATION,
            TOO_MANY,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/bookings/{id}/team/{staffId}/photo": {
      get: {
        tags: ["Bookings"],
        summary: "The photo of a team member on the booking (25 November 2026): who's coming (image/webp)",
        description: "From `team[].photo.url` in GET /bookings/{id} (`v` changes with each photo). Same owner rules as GET /bookings/{id}; only a member on the booking now. Errors answer JSON (FILE_NOT_FOUND: no photo, or not on it; BOOKING_NOT_FOUND).",
        parameters: [{ name: "staffId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "v", in: "query", required: false, schema: { type: "string" } }],
        responses: { 200: { description: "The photo (512 × 512)", content: { "image/webp": { schema: { type: "string", format: "binary" } } } } },
      },
    },
    "/api/v1/bookings/{id}/files/{fileId}": {
      get: {
        tags: ["Bookings"],
        summary: "One of the booking's photos (image/webp) or videos (video/mp4, video/quicktime, video/webm): the file itself",
        description: "Same owner rules as GET /bookings/{id}. Errors answer JSON (FILE_NOT_FOUND, BOOKING_NOT_FOUND).",
        parameters: [{ name: "fileId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { 200: { description: "The file", content: { "image/webp": { schema: { type: "string", format: "binary" } }, "video/mp4": { schema: { type: "string", format: "binary" } } } } },
      },
    },
    "/api/v1/bookings/{id}/visit/approve": {
      post: {
        tags: ["Bookings"],
        summary: "Approve the free site visit: only a request made before 14 November that waits in `visit_approval` (new requests go straight to the visit)",
        requestBody: jsonBody({ type: "object" }, {}),
        responses: { 200: ok("The booking", { type: "object" }, { booking: { status: "visit_approved" } }), 400: errors(400, [["WRONG_STEP", "Not waiting for this"], ["BOOKING_NOT_FOUND", "Not yours"]]) },
      },
    },
    "/api/v1/bookings/{id}/visit/decline": {
      post: {
        tags: ["Bookings"],
        summary: "Decline the site visit: the request closes (only a request made before 14 November, in `visit_approval`)",
        description: "The booking's status becomes `quote_declined` (the closed state of a quoted request, whichever step was declined); its event is `visit.declined`. `reasonKey`: one of GET /app/config → values.declineReasons.",
        requestBody: jsonBody(
          { type: "object", properties: { reason: { type: "string", maxLength: 500 }, reasonKey: { type: "string", enum: ["price", "time", "other_co", "not_needed", "other"] } } },
          { reason: "Too expensive.", reasonKey: "price" },
        ),
        responses: { 200: ok("The booking", { type: "object" }, { booking: { status: "quote_declined" } }), 400: errors(400, [["WRONG_STEP", "Not waiting for this"], ["BOOKING_NOT_FOUND", "Not yours"], VALIDATION]) },
      },
    },
    "/api/v1/bookings/{id}/quote/accept": {
      post: {
        tags: ["Bookings"],
        summary: "Accept the final quotation (within its 3 days): it becomes the booking's price; the company books the work",
        requestBody: jsonBody({ type: "object" }, {}),
        responses: { 200: ok("The booking", { type: "object" }, { booking: { status: "quote_accepted", money: { total: 290 } } }), 400: errors(400, [["QUOTE_EXPIRED", "More than 3 days old"], ["WRONG_STEP", "Not waiting for this"]]) },
      },
    },
    "/api/v1/bookings/{id}/quote/decline": {
      post: {
        tags: ["Bookings"],
        summary: "Decline the final quotation: the request closes",
        description: "`reasonKey`: price · time · other_co · not_needed · other (names: GET /app/config → values.declineReasons); it comes back on `quotes.final.declineReasonKey`, with `declineReasonName { en, ar }` (the reason's words) and `declineReason` (the customer's own words).",
        requestBody: jsonBody(
          { type: "object", properties: { reason: { type: "string", maxLength: 500 }, reasonKey: { type: "string", enum: ["price", "time", "other_co", "not_needed", "other"] } } },
          { reason: "I'll wait.", reasonKey: "time" },
        ),
        responses: { 200: ok("The booking", { type: "object" }, { booking: { status: "quote_declined" } }), 400: errors(400, [["WRONG_STEP", "Not waiting for this"], ["BOOKING_NOT_FOUND", "Not yours"], VALIDATION]) },
      },
    },
    "/api/v1/bookings/{id}/policy": {
      get: {
        tags: ["Bookings"],
        summary: "What the customer can do now: move the visit (until when) and ask to cancel it (with the fee)",
        description:
          "Moving: until 24 hours before the visit, while it isn't on the way and no cancellation request waits. Cancelling (a partner's booking " +
          "only; Cleany's own visits are moved instead): free until 24 hours before, then 50 % of the total. Same owner rules as GET /bookings/{id}. " +
          "`reschedule.minHours` (24), `cancel.freeCancelHours` (24), `cancel.lateFeePct` (50), `cancel.paid` (paid so far), `cancel.refund` " +
          "(what would go back: paid less the fee) and `reasons` (the cancellation's reasons, to send as `reason`).",
        responses: {
          200: ok("The policy", { type: "object" }, {
            reschedule: { allowed: true, reason: null, until: "2026-11-14T05:00:00.000Z", minHours: 24 },
            cancel: { allowed: true, reason: null, feePct: 0, fee: 0, freeUntil: "2026-11-14T05:00:00.000Z", freeCancelHours: 24, lateFeePct: 50, paid: 0, refund: 0 },
            reasons: [{ key: "plans", name: "My plans changed" }, { key: "mistake", name: "Booked by mistake" }, { key: "time", name: "The time doesn't suit me" }, { key: "price", name: "The price" }, { key: "other", name: "Something else" }],
          }),
          400: errors(400, [["BOOKING_NOT_FOUND", "Not this customer's booking"]]),
        },
      },
    },
    "/api/v1/bookings/{id}/reschedule": {
      post: {
        tags: ["Bookings"],
        summary: "Move the visit to another free day and time of day: the price stays, the company accepts it again (→ received)",
        description:
          "Intended (C149): a moved visit is a new time for the company to confirm, whatever its status was (confirmed or assigned). It goes back to `received` " +
          "with no arrival time (`start` null) and **no team**: the team members it had are told it moved (their `job_moved` notice) and it leaves their list; the " +
          "company is told to accept it again at an arrival time and to choose the team for the new day. The customer gets `booking_rescheduled` (the company " +
          "confirms the new arrival time), then `booking_confirmed` and `team_assigned` as for a new booking. Free days and times: GET /availability.",
        requestBody: jsonBody({ type: "object", required: ["date", "window"] }, { date: "2026-11-18", window: "afternoon" }),
        responses: {
          200: ok("The booking", { type: "object" }, { booking: { status: "received", preferredDate: "2026-11-18", timeWindow: "afternoon" } }),
          400: errors(400, [
            ["TOO_LATE_TO_MOVE", "Less than 24 hours before the visit, or the team is on the way"],
            ["CANCEL_PENDING", "A cancellation request waits"],
            ["DATE_OUT_OF_RANGE", "Outside the booking window"],
            ["SLOT_TAKEN", "No team free then"],
            ["WRONG_STEP", "Not a booking that can be moved (done, cancelled, quoted)"],
          ]),
        },
      },
    },
    "/api/v1/bookings/{id}/cancel-request": {
      post: {
        tags: ["Bookings"],
        summary: "Ask the company to cancel (a partner's booking): free until 24 hours before, then a 50 % fee, fixed now",
        description: "The company accepts (cancelled) or declines (the visit goes ahead). A request not answered when the visit starts closes by itself.",
        requestBody: jsonBody({ type: "object", required: ["reason"] }, { reason: "plans", note: "We'll be travelling." }),
        responses: {
          200: ok("The booking", { type: "object" }, { booking: { status: "confirmed" } }),
          400: errors(400, [
            ["CANNOT_CANCEL", "Cleany's own visit: move it instead"],
            ["CANCEL_PENDING", "Already asked"],
            ["WRONG_STEP", "Started, done or cancelled"],
          ]),
        },
      },
    },
    "/api/v1/search": {
      get: {
        tags: ["Search"],
        summary: "Search everything: categories, services, companies and shop products (`type=all`: a few of each with each kind's total; one `type`: a page of it)",
        description: "English or Arabic: letter forms (أ إ آ · ة · ى) and diacritics don't matter. Kept in Recent searches (signed in, or with X-Device-Id) unless `record=false` (search as you type: GET /search/suggest).",
        parameters: [
          { name: "q", in: "query", schema: {type: "string"} },
          { name: "type", in: "query", schema: {type: "string",enum: ["all","categories","services","companies","products"],default: "all"} },
          { name: "sort", in: "query", schema: {type: "string",enum: ["relevance","name","price_asc","price_desc"],default: "relevance"} },
          { name: "record", in: "query", schema: {type: "boolean",default: true} },
          { name: "page", in: "query", schema: {type: "integer",default: 1} },
          { name: "pageSize", in: "query", schema: {type: "integer",default: 20,maximum: 50} },
        ],
        responses: { 200: ok("The results", { type: "object" }, { q: "deep", total: 9, categories: { items: [{ key: "deep_cleaning", name: "Deep Cleaning", photo: { small: "…" }, providers: 3, lowest: { hourly: 45, from: null } }], total: 1 }, services: { items: [{ key: "deep_home", name: "Full home deep cleaning", pricing: "estimate", category: { key: "deep_cleaning", name: "Deep Cleaning" } }], total: 4 }, companies: { items: [], total: 0 }, products: { items: [], total: 0 } }) },
      },
    },
    "/api/v1/search/suggest": {
      get: {
        tags: ["Search"],
        summary: "Suggestions as you type: popular or trending words, then categories, services, companies and products (nothing is remembered)",
        parameters: [{ name: "q", in: "query", schema: {type: "string"} }, { name: "limit", in: "query", schema: {type: "integer",default: 8,maximum: 20} }],
        responses: { 200: ok("Suggestions", { type: "object" }, { items: [{ kind: "query", text: "Deep cleaning" }, { kind: "category", text: "Deep Cleaning", key: "deep_cleaning" }, { kind: "service", text: "Full home deep cleaning", key: "deep_home", category: "deep_cleaning" }, { kind: "company", text: "Sidra Cleaning Services", id: "…" }, { kind: "product", text: "All-Purpose Degreaser", id: "…" }] }) },
      },
    },
    "/api/v1/search/home": {
      get: {
        tags: ["Search"],
        summary: "The Search screen in one call: recent searches, popular searches, trending, recently viewed, the categories to browse (the Home's order) and whether the Shop is open",
        description: "Signed in, or a guest with X-Device-Id (otherwise empty).",
        responses: { 200: ok("The Search screen", { type: "object" }, { recent: [{ id: "12", query: "sofa", at: "…" }], popular: ["Deep cleaning", "AC cleaning"], trending: [{ query: "pest control", searches: 18 }], recentlyViewed: [{ kind: "company", viewedAt: "…", item: { id: "…", name: "Sidra Cleaning Services" } }], categories: [{ key: "deep_cleaning", name: "Deep Cleaning", photo: { small: "…" }, providers: 3, lowest: { hourly: 45, from: null } }], shopOpen: true }) },
      },
    },
    "/api/v1/search/recent": {
      get: {
        tags: ["Search"],
        summary: "Recent searches (newest first, the same words once, up to 15)",
        description: "Signed in, or a guest with X-Device-Id (otherwise empty).",
        responses: { 200: ok("Recent searches", { type: "object" }, { items: [{ id: "12", query: "sofa", at: "…" }] }) },
      },
      delete: {
        tags: ["Search"],
        summary: "Clear all recent searches",
        responses: { 200: ok("Done", { type: "object" }, { ok: true }) },
      },
    },
    "/api/v1/search/recent/{id}": {
      delete: {
        tags: ["Search"],
        summary: "Remove one recent search (the ×): those words are gone from Recent searches",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: ok("Done", { type: "object" }, { ok: true }), 400: errors(400, [["SEARCH_NOT_FOUND", "Not in this person's recent searches"]]) },
      },
    },
    "/api/v1/search/trending": {
      get: {
        tags: ["Search"],
        summary: "Trending searches: what most people searched and found lately",
        parameters: [{ name: "days", in: "query", schema: {type: "integer",default: 7,maximum: 90} }, { name: "limit", in: "query", schema: {type: "integer",default: 10,maximum: 30} }],
        responses: { 200: ok("Trending", { type: "object" }, { items: [{ query: "pest control", searches: 18 }] }) },
      },
    },
    "/api/v1/search/recently-viewed": {
      get: {
        tags: ["Search"],
        summary: "Recently viewed: the companies, categories and products the customer opened (newest first; what no longer shows is left out)",
        description: "Signed in, or a guest with X-Device-Id (otherwise empty). Opening GET /companies/{id}, /catalog/{category} or /shop/products/{id} adds to it.",
        parameters: [{ name: "kind", in: "query", schema: {type: "string",enum: ["company","category","product"]} }, { name: "limit", in: "query", schema: {type: "integer",default: 15,maximum: 30} }],
        responses: { 200: ok("Recently viewed", { type: "object" }, { items: [{ kind: "product", viewedAt: "…", item: { id: "…", name: "Reed Diffuser", price: 65 } }] }) },
      },
      delete: {
        tags: ["Search"],
        summary: "Clear recently viewed",
        responses: { 200: ok("Done", { type: "object" }, { ok: true }) },
      },
    },
    "/api/v1/companies/nearby": {
      get: {
        tags: ["Search"],
        summary: "Companies near you: the partner companies that work in the customer's area",
        description: "The area: `area`, or (signed in) `addressId`, or the default saved address.",
        parameters: [
          { name: "area", in: "query", schema: {type: "string"} },
          { name: "addressId", in: "query", schema: {type: "string",format: "uuid"} },
          { name: "category", in: "query", schema: {type: "string"} },
          { name: "sort", in: "query", schema: {type: "string",enum: ["featured","name","price"],default: "featured"} },
          { name: "page", in: "query", schema: {type: "integer",default: 1} },
          { name: "pageSize", in: "query", schema: {type: "integer",default: 20,maximum: 50} },
        ],
        responses: { 200: ok("The companies", { type: "object" }, { area: { key: "al_sadd", name: "Al Sadd" }, items: [{ id: "…", name: "Sidra Cleaning Services" }], total: 1, page: 1, pageSize: 20, pages: 1 }), 400: errors(400, [["AREA_REQUIRED", "No area and no saved address"], ["AREA_NOT_FOUND", "Not an area Cleany serves"], ["ADDRESS_NOT_FOUND", "Not this customer's"]]) },
      },
    },
    "/api/v1/shop/stores": {
      get: {
        tags: ["Cleany Shop"],
        summary: "The shops, in the order to show them (C170), a page at a time, with filters and search (C176)",
        description:
          "**C176 (26 November 2026): the answer is a page, `{ items, total, page, pageSize, pages, openCount, filters }` (it was the bare list).** `filter` (one or more: `filter=offers&filter=fast` or `filter=offers,fast`; every one must match): offers (`offerPct` set) · free_delivery (`freeDelivery`) · fast (arrives within 30 minutes: `eta.max` ≤ 30); unknown: VALIDATION_ERROR. " +
          "`q`: the shop's name or tags, English or Arabic, at least 2 characters (shorter: VALIDATION_ERROR). `bigBrand=true`: only the big brands that deliver to the customer (\"Big brands\" → See all). `page` (from 1) and `pageSize` (default 20, up to 50). " +
          "`openCount`: how many of all that match are open and deliver to the customer (not only this page). `filters`: `[{ key, label, icon }]`, labels in the request's language, the same as GET /shop/mart's. " +
          "No sign-in. Names, taglines, tags and promos in the request's language. `logo` (square) and `cover` (3:1): `{ small, medium, large }` or null. `eta { min, max }`: minutes (null: not shown; Cleany's shop delivers in day windows). " +
          "`deliveryFee` (0: free delivery), `freeOver` (null: always free), `minOrder` (null: none): QAR. `open`: takes orders now; `opensAt` (closed: the next opening) / `closesAt` (open): instants, null when it has no hours. " +
          "`rating` / `ratingCount`: null (no shop ratings yet). `promo`: the ribbon (null: none). " +
          "Cleany Mart: only the shops in the app are listed (active, and their company onboarded and active; a suspended or closed one is left out, its orders still show). Every shop in the app is listed: open ones first, closed ones at the bottom; with a location, " +
          "the ones that deliver there nearest first and the ones that don't at the very end (checkout refuses those with NOT_DELIVERED_HERE). " +
          LOCATION_TEXT +
          " " +
          MART_CARD_TEXT,
        parameters: [
          ...LOCATION,
          { name: "filter", in: "query", description: "offers · free_delivery · fast; repeat it or separate with commas (all must match)", schema: { type: "array", items: { type: "string", enum: ["offers", "free_delivery", "fast"] } }, style: "form", explode: true },
          { name: "q", in: "query", description: "Search by the shop's name or tags (at least 2 characters)", schema: { type: "string", example: "lulu" } },
          { name: "bigBrand", in: "query", description: "true: only the big brands that deliver to the customer", schema: { type: "boolean" } },
          { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          200: ok("A page of shops", { type: "object" }, {
            items: [
              MART_CARD,
              { id: "cleany", name: "Cleany Shop", logo: null, rating: null, eta: null, deliveryFee: 10, open: true, distanceKm: null, tagline: "Cleaning products our teams use", cover: null, tags: [], ratingCount: null, freeOver: 150, minOrder: null, opensAt: null, closesAt: null, promo: null, offerPct: null, freeDelivery: false, deliversHere: true, branch: null, bigBrand: false },
            ],
            total: 2,
            page: 1,
            pageSize: 20,
            pages: 1,
            openCount: 2,
            filters: [
              { key: "offers", label: "Offers", icon: "tag" },
              { key: "free_delivery", label: "Free delivery", icon: "truck" },
              { key: "fast", label: "Under 30 min", icon: "zap" },
            ],
          }),
        },
      },
    },
    "/api/v1/shop/mart": {
      get: {
        tags: ["Cleany Shop"],
        summary: "Cleany Mart's page in one call: its title and introduction, Cleany's own shop for the banner at the top, and the other shops below it",
        description:
          "No sign-in. `title` and `intro`: set in the dashboard (Customer app → Home & pop-up → texts; \"Cleany Mart\" by default), in the request's language. " +
          "`featured`: Cleany's own shop as GET /shop/stores shows it (its `cover`, `tagline` and `promo` make the banner; null: it isn't in the app); tapping it opens GET /shop (no `store`). " +
          "`stores`: every other shop in the app (\"All stores\"), in the order of GET /shop/stores (open first; with a location, nearest first), each opening GET /shop?store=…. " +
          "`brands`: \"Big brands near you\", the big brands among them that deliver to the customer. `openCount`: how many of them are open now and deliver there (the count above the list). `filters` (C176): the quick filters above \"All stores\", `[{ key, label, icon }]` (offers · free_delivery · fast), applied with GET /shop/stores?filter=…. `shopOn` false hides the Shop tab. " +
          LOCATION_TEXT +
          " " +
          MART_CARD_TEXT,
        parameters: LOCATION,
        responses: {
          200: ok("Cleany Mart", { type: "object" }, {
            title: "Cleany Mart",
            intro: "Cleaning products, tools and equipment from Cleany and trusted stores.",
            featured: { id: "cleany", name: "Cleany Shop", logo: null, rating: null, eta: null, deliveryFee: 10, open: true, distanceKm: null, tagline: "Cleaning products our teams use", cover: { small: "…", medium: "…", large: "…" }, tags: [], ratingCount: null, freeOver: 150, minOrder: null, opensAt: null, closesAt: null, promo: null, offerPct: null, freeDelivery: false, deliversHere: true, branch: null, bigBrand: false },
            brands: [MART_CARD],
            stores: [MART_CARD],
            openCount: 1,
            filters: [
              { key: "offers", label: "Offers", icon: "tag" },
              { key: "free_delivery", label: "Free delivery", icon: "truck" },
              { key: "fast", label: "Under 30 min", icon: "zap" },
            ],
            shopOn: true,
          }),
        },
      },
    },
    "/api/v1/shop/search": {
      get: {
        tags: ["Cleany Shop"],
        summary: "One search across the shops (their names and tags) and their products, or within one shop (`store`: its products only, no shops)",
        description:
          "No sign-in. `q` (2 letters at least; shorter: VALIDATION_ERROR) matches English and Arabic whatever the language, ignoring case, Arabic diacritics and the alef / taa marbuta / yaa spellings. " +
          "`shops`: a short version of GET /shop/stores (id, name, logo, rating, eta, deliveryFee, open, distanceKm) whose name or tags match, up to 10. `products`: as in GET /shop, each with its `store`, one of each product's sizes and packs; `total`, `page`, `pages`: the products'. The Shop switched off: nothing found. " +
          "Cleany Mart step 3, from the Shop page (no `store`): `groups` by shop: first the shops whose name matched (`nameMatch: true`; their products that match, or their first ones), then every shop that sells what was typed, in the order of GET /shop/stores (with a location, nearest first): " +
          "`{ store (as GET /shop/stores), products (the first 6), total (how many), nameMatch }`; `others`: when a shop's name was typed, the other shops near the customer (\"other marts near you\"). With a location, each shop's branch near the customer and its stock. " +
          LOCATION_TEXT,
        parameters: [
          ...LOCATION,
          { name: "q", in: "query", required: true, schema: { type: "string", minLength: 2 } },
          { ...{ name: "store", in: "query", description: "The shop's id (GET /shop/stores); none: Cleany's. STORE_NOT_FOUND: no such shop on.", schema: { type: "string", example: "lulu" } }, description: "Only this shop's products (and no shops)" },
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", default: 30, maximum: 30 } },
        ],
        responses: { 200: ok("Shops and products", { type: "object" }, { shops: [{ id: "sidra-mart", name: "Sidra Mart", logo: null, rating: null, eta: { min: 35, max: 50 }, deliveryFee: 12, open: true, distanceKm: 1.2 }], groups: [{ store: MART_CARD, products: [], total: 5, nameMatch: true }], others: [], products: [{ id: "…", category: "kitchen_care", name: "All-Purpose Degreaser", size: "750 ml", price: 18, wasPrice: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, stock: { state: "low", left: 3, count: 3 }, bestSeller: true, usedByTeam: false, photo: { small: "…", medium: "…", large: "…" }, subcategory: null, brand: "Cleany", unit: { key: "bottle", name: "Bottle" }, sizes: 2, priceFrom: 18, maxPerOrder: 10 }], total: 1, page: 1, pages: 1 }) },
      },
    },
    "/api/v1/shop": {
      get: {
        tags: ["Cleany Shop"],
        summary: "A shop's catalogue (`store`; none: Cleany's): the categories, the products (or a category's, or a search in English or Arabic), the delivery money; `shopOn` false hides the Shop tab",
        description:
          "No sign-in. Stock: `in` · `low` (`left`: Only 3 left) · `out`, with `count` (how many there are). `usedByTeam`: \"Used by our team\". `wasPrice`: the price before a discount (strike it through, \"−20%\"); null when not on offer. `offer` (Mart delivery 7 part 5): Buy X, get Y free on today, `{ buy, get, until, label }` for a badge (\"Buy 1, get 1 free\"; `until`: its last day, null: none set); null: none (a product has one offer at a time: never with `wasPrice`). `store`: the product's shop. " +
          "Products have no ratings. Each category: `nameEn` / `nameAr`, `icon`, `tint`, `photo` (set by the shop in its dashboard) and `order`. " +
          "Cleany Mart: each shop has its own categories (made by its company), in its order: the ones that are on and have products in the app (Cleany's own shop: its empty ones too), each with the shop's `subcategories` in it that have products (`{ id, name, products }`; filter with `subcategory`). A category's `key` is the shop's (`category=`; two shops can each have a `kitchen_care`); a category switched off, or hidden by Cleany, takes its products out of the app. Each product has its `category` (its shop's key) and `subcategory` (`{ id, name }` or null). " +
          "`open`: the shop takes orders now (the Shop switch, the shop on, its hours; closed it can still be browsed and the basket filled). `store`: the shop as GET /shop/stores shows it. `settings.minOrder`: the basket's products must reach it to order (null: none). " +
          "Cleany Mart step 3: with a location, `store` has the branch that serves the customer, its distance, arrival time and fee by distance (as GET /shop/stores), and each product's `stock` is that branch's. " +
          LOCATION_TEXT +
          " " +
          "Cleany Mart step 2: a product that comes in sizes and packs (1 L, 5 L…) is listed once: `sizes` (how many; 1: this one only) and `priceFrom` (the lowest, \"from QAR 12\"; null: one size); the one listed matches the filters, in stock first. Each product: `brand` (empty: none), `unit` (`key`: piece · bottle · can · bag · box · carton · pack · set · roll · litre · kg · metre; `name` in the app's language) and `maxPerOrder` (at most this many in one order: its own limit, or the shop's `settings.maxPerProduct`). Products waiting for Cleany's review, or hidden by Cleany, aren't shown.",
        parameters: [
          { name: "store", in: "query", description: "The shop's id (GET /shop/stores); none: Cleany's. STORE_NOT_FOUND: no such shop on.", schema: { type: "string", example: "lulu" } },
          { name: "category", in: "query", schema: { type: "string" } },
          { name: "subcategory", in: "query", description: "One of the shop's subcategories (an id from `categories[].subcategories`)", schema: { type: "string", format: "uuid" } },
          { name: "q", in: "query", schema: { type: "string" } },
          { name: "sort", in: "query", schema: {type: "string",enum: ["featured","best_sellers","price_asc","price_desc","name","newest"],default: "featured"} },
          { name: "inStock", in: "query", schema: {type: "boolean"} },
          { name: "bestSeller", in: "query", schema: {type: "boolean"} },
          { name: "minPrice", in: "query", schema: {type: "number"} },
          { name: "maxPrice", in: "query", schema: {type: "number"} },
          { name: "page", in: "query", schema: {type: "integer",default: 1} },
          { name: "pageSize", in: "query", schema: {type: "integer",default: 50,maximum: 100} },
          ...LOCATION,
        ],
        responses: { 200: ok("The catalogue", { type: "object" }, { open: true, shopOn: true, store: { id: "cleany", name: "Cleany Shop", logo: null, rating: null, eta: null, deliveryFee: 10, open: true, tagline: "Cleaning products our teams use", cover: null, tags: [], ratingCount: null, freeOver: 150, minOrder: null, opensAt: null, closesAt: null, promo: null }, categories: [{ key: "kitchen_care", name: "Kitchen Care", nameEn: "Kitchen Care", nameAr: "العناية بالمطبخ", description: "Degreasers and dish care.", icon: "utensils", tint: "#b38446", photo: null, order: 30, products: 3 }], products: [{ id: "…", category: "kitchen_care", name: "All-Purpose Degreaser", size: "750 ml", price: 18, wasPrice: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, stock: { state: "low", left: 3, count: 3 }, bestSeller: true, usedByTeam: false, photo: { small: "…", medium: "…", large: "…" }, subcategory: null, brand: "Cleany", unit: { key: "bottle", name: "Bottle" }, sizes: 2, priceFrom: 18, maxPerOrder: 10 }], total: 1, page: 1, pageSize: 50, pages: 1, settings: { fee: 10, freeOver: 150, freeAll: false, maxPerProduct: 10, minOrder: null } }) },
      },
    },
    "/api/v1/shop/products/{id}": {
      get: {
        tags: ["Cleany Shop"],
        summary: "A product with its description and how to use, its warning and safety data sheet, its photos, its sizes and packs (`variants`), its `store`, and `related` (You may also like, from the same shop)",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, ...LOCATION],
        description:
          "PRODUCT_NOT_FOUND: no such product, or it's switched off, or its category is (GET: HTTP 200 with success false). With a location (Cleany Mart step 3), its `stock` and its sizes' are those of the branch that serves the customer. " +
          "Cleany Mart step 2: `photos` (its photo first, then up to 5 more), `warning` (safety warnings to show with it; empty: none), `sdsUrl` (a link to its safety data sheet; null: none), " +
          "`variants` (its sizes and packs in the shop's order, this one too with `current: true`; empty: one size; each `{ id, size, price, wasPrice, offer, stock, current }`: GET /shop/products/{id} for another one; each size has its own offer). `related` leaves out its own sizes.",
        responses: { 200: ok("The product", { type: "object" }, { ...{ id: "…", category: "kitchen_care", name: "All-Purpose Degreaser", size: "750 ml", price: 18, wasPrice: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, stock: { state: "low", left: 3, count: 3 }, bestSeller: true, usedByTeam: false, photo: { small: "…", medium: "…", large: "…" }, subcategory: null, brand: "Cleany", unit: { key: "bottle", name: "Bottle" }, sizes: 2, priceFrom: 18, maxPerOrder: 10 }, description: "For hobs, hoods and greasy pans.", howToUse: "Spray, leave 2 minutes, wipe off.", warning: "Irritating to eyes. Wear gloves.", sdsUrl: "https://cleany.qa/sds/degreaser.pdf", photos: [{ small: "…", medium: "…", large: "…" }], variants: [{ id: "…", size: "750 ml", price: 18, wasPrice: null, stock: { state: "low", left: 3, count: 3 }, current: true }, { id: "…", size: "5 L", price: 95, wasPrice: null, stock: { state: "in", left: null, count: 8 }, current: false }], related: [] }) },
      },
    },
    "/api/v1/shop/cart": {
      get: {
        tags: ["Cleany Shop"],
        summary: "The cart with its totals (the fee for a chosen day and time; `toFree`: how much more for free delivery)",
        description:
          "Signed in, or a guest with X-Device-Id (without either: CART_NEEDS_DEVICE). Signing in with the same X-Device-Id joins the guest's cart to the customer's; when the two are from different shops, the guest's (the newest) is kept and the customer's earlier one emptied. " +
          "A basket holds one shop's products: `store` is its shop (null when empty), `minOrder` that shop's minimum (null: none), and the fee and free-delivery amount are that shop's. " +
          "Cleany Mart step 3: `subtotalBefore` (the products at their prices before offers) and `discount` (what the offers take off: the cart's Discount line, shown only when above 0); `feeBefore`: the delivery's own price, struck through when `fee` is 0 (\"QAR 9.00 Free\"). " +
          "Mart delivery 7 part 5, Buy X get Y free (a line's `offer`): every buy + get units of it, get are free: `free` (the units free now, \"1 free\"), `addFree` (how many more can be added free now: \"Add 1 more, it's free\"; 0: none), `total` (what the line costs: units − free, at its price); the free units' value is in `discount`. " +
          "With a location (the address chosen, or changed): `branch` (the one the order would go out from: open, nearest, with everything in stock), `distanceKm`, the fee by distance, `eta` (minutes, for delivering now) and each line's `short` against that branch's stock; " +
          "`deliversHere` false when none of the shop's branches delivers there: ask the customer, then DELETE /shop/cart to empty the basket (or keep the earlier address). " +
          "After delivery 8, `largeOrder` (with a location): the basket reaches its branch's large orders, `{ fromItems, extraMinutes, text }`: a delivery now takes `extraMinutes` more to get ready (already in `eta`); show `text` by the arrival time (\"A large order (20 items or more): 15 more minutes to get it ready.\"). null: not a large order. " +
          LOCATION_TEXT,
        parameters: LOCATION,
        responses: { 200: ok("The cart", { type: "object" }, { lines: [{ ...{ id: "…", category: "kitchen_care", name: "All-Purpose Degreaser", size: "750 ml", price: 18, wasPrice: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, stock: { state: "low", left: 3, count: 3 }, bestSeller: true, usedByTeam: false, photo: { small: "…", medium: "…", large: "…" }, subcategory: null, brand: "Cleany", unit: { key: "bottle", name: "Bottle" }, sizes: 2, priceFrom: 18, maxPerOrder: 10 }, qty: 2, total: 36, short: false }], count: 2, subtotal: 36, subtotalBefore: 40, discount: 4, fee: 10, feeBefore: 10, total: 46, freeOver: 150, freeAll: false, toFree: 114, minOrder: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, deliversHere: null, branch: null, distanceKm: null, eta: null, largeOrder: null }) },
      },
      post: {
        tags: ["Cleany Shop"],
        summary: "Set a product's quantity in the cart (0 takes it out); another shop's product: 409 CART_OTHER_STORE, or `replace: true` to start a new basket",
        description:
          "Signed in, or a guest with X-Device-Id. `store`: the product's shop (optional; a different one: PRODUCT_NOT_FOUND). While the basket holds another shop's products the answer is HTTP 409 " +
          "`CART_OTHER_STORE` with `details.store` (the basket's shop) and a message naming it (\"Your basket has items from Lulu Hypermarket.\"); ask the customer, then send the same request with `replace: true`: the basket is emptied and the item added (200, the new cart). " +
          "A shop closed for now still takes items in the basket (only ordering waits). With a location (`addressId`, or `lat` & `lng`, or `area`: Cleany Mart step 3), OUT_OF_STOCK is against the stock of the branch that serves the customer, and the cart comes back as GET /shop/cart's with it.",
        requestBody: jsonBody({ type: "object", required: ["productId", "qty"] }, { productId: "…", qty: 1, store: "almeera", replace: true, addressId: "…" }),
        responses: { 200: ok("The cart", { type: "object" }, { lines: [{ ...{ id: "…", category: "kitchen_care", name: "All-Purpose Degreaser", size: "750 ml", price: 18, wasPrice: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, stock: { state: "low", left: 3, count: 3 }, bestSeller: true, usedByTeam: false, photo: { small: "…", medium: "…", large: "…" }, subcategory: null, brand: "Cleany", unit: { key: "bottle", name: "Bottle" }, sizes: 2, priceFrom: 18, maxPerOrder: 10 }, qty: 2, total: 36, short: false }], count: 2, subtotal: 36, subtotalBefore: 40, discount: 4, fee: 10, feeBefore: 10, total: 46, freeOver: 150, freeAll: false, toFree: 114, minOrder: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, deliversHere: null, branch: null, distanceKm: null, eta: null, largeOrder: null }), 400: errors(400, [["OUT_OF_STOCK", "data: { left }"], ["MAX_QTY", "data: { max } (the product's own limit, or the shop's)"], ["PRODUCT_NOT_FOUND", "Not available"], ["SHOP_CLOSED", "The Shop is off"], ["CART_NEEDS_DEVICE", "No X-Device-Id and not signed in"]]), 409: errors(409, [["CART_OTHER_STORE", "The basket holds another shop's products: details.store; send again with replace: true"]]) },
      },
      delete: {
        tags: ["Cleany Shop"],
        summary: "Empty the basket (Cleany Mart: the address changed to one its shop doesn't deliver to, and the customer agreed)",
        description: "Signed in, or a guest with X-Device-Id. The cart, empty.",
        responses: { 200: ok("The cart", { type: "object" }, { lines: [], count: 0, subtotal: 0, subtotalBefore: 0, discount: 0, fee: 0, feeBefore: 0, total: 0, freeOver: 150, freeAll: false, toFree: 0, minOrder: null, store: null, deliversHere: null, branch: null, distanceKm: null, eta: null, largeOrder: null }) },
      },
    },
    "/api/v1/shop/delivery": {
      get: {
        tags: ["Cleany Shop"],
        summary: "Delivery times: today and the next 6 days (10 AM–2 PM · 2–6 PM · 6–9 PM; Fridays from 2 PM; each closes 2 hours before), the free in 2-3 days window, and (signed in) the next visit by Cleany's team that can bring it",
        description:
          "`why` when a slot is shut: friday (Fridays open from 2 PM) · closed (the shop's day off or the window is switched off) · past (over, or less than 2 hours away) · full (no place left). " +
          "Each slot's `closesAt`: when it stops taking orders (`cutoffMinutes`, 120, before it starts). " +
          "`visit` (signed in): the next visit by the shop's own company that can bring it (Cleany's shop: Cleany's team; null for a shop whose company has no visit with the customer): `bookingId`, `ref`, `startAt`, `endAt` and its `address`. `store`: whose times (none: Cleany's). " +
          "Cleany Mart step 3, delivered now (checkout's \"Arriving in 20–40 mins\"): `now { offered (the shop delivers now), available (the shop is open and, with branches, the one that serves the customer is open), eta { min, max } (minutes), why }`; why not: not_offered · closed · not_delivered_here. " +
          "After delivery 8: when the caller's basket of this shop (signed in, or X-Device-Id) reaches the branch's large orders, `now.eta` has their extra time and `now.largeOrder` is `{ fromItems, extraMinutes, text }` (null: not one). " +
          LOCATION_TEXT,
        parameters: [{ name: "store", in: "query", description: "The shop's id (GET /shop/stores); none: Cleany's. STORE_NOT_FOUND: no such shop on.", schema: { type: "string", example: "lulu" } }, ...LOCATION],
        responses: { 200: ok("The times", { type: "object" }, { now: { offered: true, available: true, eta: { min: 35, max: 50 }, why: null, largeOrder: null }, cutoffMinutes: 120, days: [{ day: "2026-11-13", slots: [{ id: "w10", from: "10:00", to: "14:00", open: false, why: "friday", closesAt: "2026-11-13T05:00:00.000Z" }, { id: "w14", from: "14:00", to: "18:00", open: true, why: null, closesAt: "2026-11-13T09:00:00.000Z" }] }], standard: { day: "2026-11-14", slot: "w10", from: "10:00", to: "14:00" }, visit: { bookingId: "…", ref: "CLN-40012", startAt: "…" } }) },
      },
    },
    "/api/v1/shop/quote": {
      post: {
        tags: ["Cleany Shop"],
        summary: "The cart's totals with a delivery: `now` (Cleany Mart: as soon as possible) · `window` (QAR 10 under QAR 150) · `standard` (free in 2-3 days) · `visit` (free)",
        description:
          "Signed in, or a guest with X-Device-Id. The cart's shop's fee. `store` (optional): the cart's shop; another one: 409 CART_OTHER_STORE. Errors: CART_NEEDS_DEVICE (neither), VALIDATION_ERROR (an unknown delivery type), SHOP_CLOSED, " +
          "NOT_DELIVERED_HERE (the shop doesn't deliver to the address: `data` is the cart, `deliversHere` false). With the delivery address (`addressId`, or `lat` & `lng`, or `area`; Cleany Mart step 3): as GET /shop/cart with it: the branch, the fee by distance, `eta` and `short` lines.",
        requestBody: jsonBody({ type: "object" }, { delivery: { type: "now" }, store: "sidra-mart", addressId: "…" }),
        responses: { 200: ok("The cart", { type: "object" }, { lines: [{ ...{ id: "…", category: "kitchen_care", name: "All-Purpose Degreaser", size: "750 ml", price: 18, wasPrice: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, stock: { state: "low", left: 3, count: 3 }, bestSeller: true, usedByTeam: false, photo: { small: "…", medium: "…", large: "…" }, subcategory: null, brand: "Cleany", unit: { key: "bottle", name: "Bottle" }, sizes: 2, priceFrom: 18, maxPerOrder: 10 }, qty: 2, total: 36, short: false }], count: 2, subtotal: 36, subtotalBefore: 40, discount: 4, fee: 10, feeBefore: 10, total: 46, freeOver: 150, freeAll: false, toFree: 114, minOrder: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, deliversHere: null, branch: null, distanceKm: null, eta: null, largeOrder: null }) },
      },
    },
    "/api/v1/shop/orders": {
      get: {
        tags: ["Cleany Shop"],
        summary: "The customer's orders, newest first; `tab=active`: the ones on their way (Bookings → Upcoming), soonest first; `tab=past`: the order history (delivered or cancelled)",
        description:
          "`store { id, name, logo }`: the shop it's from (one list across every shop). `status`: `placed` (waiting for the shop's company to accept it) → `confirmed` (accepted: being prepared) → `packed` → `out_for_delivery` → `delivered`, or `cancelled` (by the customer until it's packed, " +
          "or by Cleany: the reason is in the notification): the full list, the first status included. `statusLabel`: the status in words in the request's language (With your team for an order coming with a visit); show it for any status the app doesn't know. `can.cancel` while it's placed or confirmed; `can.receipt` once it's delivered or paid online. `counts { active, past }` for the tabs' badges " +
          "(`active=true` still works: the same as `tab=active`). `steps`: the timeline (placed → accepted → packed → on the way, \"With your team\" for an order coming with a visit → delivered; " +
          "a cancelled order ends with `cancelled`), each with its time, `done` and the `current` one. `delivery.window`: the delivery time's hours. Cleany Mart step 3: `delivery.type` now (as soon as possible: `delivery.eta { min, max }`, the arrival time it was given in minutes from when it was placed, `label` \"As soon as possible (35–50 min)\", no `slot`; `tracking.eta` counts down to it) · window · standard · visit; `delivery.distanceKm`: km from its branch (null: not known). `driver` once the shop has chosen who brings it (accepted or ready, on its way, delivered): its name, and (Mart step 4) its `phone` only while it's under way (picked up until delivered); after delivery 8 its `photo` the same way (`{ url, updatedAt }`: load `url` with the customer's token; null: none, or not under way), and (25 November, C174) its `plate` and `vehicle { key: car · van · motorbike · bicycle, name }` (as its company set them; null: not given, or not under way). C172 and C173 (25 November): `destination { lat, lng }` (the delivery point: the address's pin; null without one), `branch { name, lat, lng }` (the shop's branch it comes from, with its pin; null: none) and `etaOriginal { min, max }` (the arrival it was given at checkout, as times: a delivery now's range from when it was placed, or its window; it doesn't move, so \"Originally …\" by `live.eta`; null with a visit). " +
          "Mart step 4: `stage` (new · accepted · ready · driver_assigned · picked_up · on_the_way · arrived · with_team · delivered · failed · rejected · cancelled) and `stageLabel` in words, `stages` (the timeline by stage: use it instead of `steps`), " +
          "`failed { at, reason, reasonText }` (the last failed delivery: the shop contacts the customer, then sends it again or cancels it; null: none), `live` (where its driver is now while it's under way: `{ position { lat, lng, heading, speedKmh, at }, km, etaMin, eta }`, null otherwise; live updates: GET /shop/live). `cancel { by: you · cleany, reason, at }` on a cancelled order (Cleany's reason is written for the customer). `tracking.late`: the delivery time has ended and it isn't delivered (on its way: a new `eta` / `etaMin`, 15 minutes ahead, each time it's read). `times.pickedUp`: when the driver picked it up. `summary { items: [{ productId, name, qty }] (the first three), more }`: " +
          "what's in it, for the row. `payment { method, status, amount, paidAt, refundedAt, payBy, url, refundedToCard, cardBrand, cardLast4, txn, receiptNo }`: method cash · card_on_delivery · online; " +
          "status pending (Mart delivery 8: paid online, waiting for its card payment until `payBy`, 15 minutes after it was placed: `can.pay`, open `url`; not paid in time, it's cancelled) · due · collected (paid on delivery) · paid (online) · refunded · void (cancelled before paying). " +
          "Paid by card: `txn` (the payment's reference) and `refundedToCard` (given back to the card so far: a cancelled order's whole amount, a return's refund, a payment that came after the order was cancelled); `cardBrand` and `cardLast4` come with the card gateway. `mapUrl`: the " +
          "delivery address on a map (null without a pin).",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "tab", in: "query", schema: { type: "string", enum: ["active", "past"] } }, { name: "active", in: "query", schema: { type: "boolean" } }, { name: "status", in: "query", schema: {type: "string",enum: ["placed","confirmed","packed","out_for_delivery","delivered","cancelled"]} }, { name: "page", in: "query", schema: { type: "integer" } }, { name: "pageSize", in: "query", schema: { type: "integer" } }],
        responses: { 200: ok("A page of orders", { type: "object" }, { items: [{ id: "…", ref: "CS-2026-0141", store: { id: "cleany", name: "Cleany Shop", logo: null }, status: "out_for_delivery", ...SHOP_STAGE_FIELDS, delivery: { type: "window", day: "2026-11-21", slot: "w14", label: "Sat 21 Nov, 2 PM–6 PM", eta: null, distanceKm: 3.4, window: { from: "14:00", to: "18:00" }, visit: null }, address: { street: "Al Sadd St", area: { key: "al_sadd", name: "Al Sadd" } }, itemCount: 2, subtotal: 36, fee: 10, total: 46, payment: { method: "cash", status: "due" }, driver: { name: "Ana Reyes", phone: null, plate: null, vehicle: null, photo: null }, tracking: { phase: "driving", progress: 0.5, eta: "…", etaMin: 30, leaves: null, at: null, late: false }, etaOriginal: { min: "2026-11-21T11:00:00.000Z", max: "2026-11-21T15:00:00.000Z" }, times: { placed: "…", accepted: "…", packed: "…", pickedUp: "…", out: "…", delivered: null, cancelled: null }, steps: SHOP_STEPS_EXAMPLE, can: { cancel: false, buyAgain: false, receipt: false, return: false }, returns: SHOP_RETURNS_EXAMPLE }], total: 1, page: 1, pageSize: 20, pages: 1, counts: { active: 1, past: 4 } }) },
      },
      post: {
        tags: ["Cleany Shop"],
        summary: "Place the order from the cart (prices and stock checked again; the stock is kept for it)",
        description: "Header `Idempotency-Key`: the same key returns the first order. `delivery`: { type: now } (Cleany Mart step 3: as soon as possible, from the shop's open branch nearest the address, for a shop that delivers now: GET /shop/delivery `now`; NOW_UNAVAILABLE otherwise) · { type: window, day, slot } · { type: standard } · { type: visit, bookingId }. `addressId` for now, window and standard; its pin (or its area's middle) picks the branch and the fee by distance. `payMethod`: cash · online (Mart delivery 8: paid by card at checkout, with the card gateway; on test servers a stand-in, `values.shopPaymentMethods` says when it's available) · card_on_delivery (not yet). Online: the order is placed with `payment.status` pending, its stock and delivery time held, and `payment.url`, the payment page (open it in the browser; `returnUrl`, the app's link, is where it sends the customer back), until `payment.payBy` (15 minutes). Paid: the order goes to the shop (the customer's \"Order placed\" and the shop's new order come then). Failed or left: `can.pay` and POST /shop/orders/{id}/pay for a new page. Not paid in time: cancelled, its stock back, the customer told why (\"shop_cancelled\"); the shop never sees it. `expectTotal`: the total the app showed. `store` (optional): the cart's shop (another one: 409 CART_OTHER_STORE). The order is the cart's shop's: its delivery times and fee, its minimum (BELOW_MIN_ORDER with `details { minOrder, subtotal }`) and its hours (STORE_CLOSED with `details.opensAt`). The order goes out from the shop's branch that delivers to the address (its areas, and its radius around its pin), is open, is nearest and has everything in stock (`branch { name }`; null: a shop without branches; none delivers there: NOT_DELIVERED_HERE); delivered now, it keeps the arrival time it was given (`delivery.eta`). The new order is `placed`: it waits for the shop's company to accept it (the customer is told: `shop_accepted`), and the customer can cancel it until it's packed. A visit can bring it only when the shop's own company does the visit.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object", required: ["delivery", "payMethod"] }, { delivery: { type: "window", day: "2026-11-21", slot: "w14" }, addressId: "…", payMethod: "online", expectTotal: 46, store: "cleany", returnUrl: "cleany://shop/orders" }),
        responses: {
          201: ok("The order", { type: "object" }, { id: "…", ref: "CS-2026-0141", store: { id: "cleany", name: "Cleany Shop", logo: null }, status: "out_for_delivery", ...SHOP_STAGE_FIELDS, delivery: { type: "window", day: "2026-11-21", slot: "w14", label: "Sat 21 Nov, 2 PM–6 PM", eta: null, distanceKm: 3.4, window: { from: "14:00", to: "18:00" }, visit: null }, address: { street: "Al Sadd St", area: { key: "al_sadd", name: "Al Sadd" } }, itemCount: 2, subtotal: 36, fee: 10, total: 46, payment: { method: "cash", status: "due" }, driver: { name: "Ana Reyes", phone: null, plate: null, vehicle: null, photo: null }, tracking: { phase: "driving", progress: 0.5, eta: "…", etaMin: 30, leaves: null, at: null, late: false }, etaOriginal: { min: "2026-11-21T11:00:00.000Z", max: "2026-11-21T15:00:00.000Z" }, times: { placed: "…", accepted: "…", packed: "…", pickedUp: "…", out: "…", delivered: null, cancelled: null }, steps: SHOP_STEPS_EXAMPLE, can: { cancel: false, buyAgain: false, receipt: false, return: false }, returns: SHOP_RETURNS_EXAMPLE }),
          400: errors(400, [["CARD_PAYMENT_OFF", "card_on_delivery: cash only until the card gateway (values.shopPaymentMethods)"], ["CART_EMPTY", "Nothing in the cart"], ["OUT_OF_STOCK", "data: { items: [{ id, left }] }"], ["MAX_QTY", "data: { items: [{ id, max }] }: over a product's limit per order (lowered since it was put in the basket)"], ["WINDOW_CLOSED", "That time isn't open"], ["NO_DELIVERY_TIME", "Nothing free in two weeks"], ["VISIT_UNAVAILABLE", "Not a visit that can bring it"], ["ADDRESS_REQUIRED", "No addressId"], ["AREA_NOT_FOUND", "An area Cleany doesn't serve"], ["PRICE_CHANGED", "data: { total, subtotal, fee }"], ["ONLINE_PAYMENT_OFF", "Online payment isn't available (no card gateway; values.shopPaymentMethods)"], ["SHOP_CLOSED", "The Shop is off"], ["STORE_CLOSED", "The shop is outside its hours or off: details.opensAt"], ["NOT_DELIVERED_HERE", "None of the shop's branches delivers to the address (GET /shop/stores?addressId=…: deliversHere)"], ["NOW_UNAVAILABLE", "Delivered now: the shop doesn't, or its branch that delivers there is closed (choose a delivery time)"], ["STORE_NOT_FOUND", "The shop isn't in the app any more (suspended or closed)"], ["BELOW_MIN_ORDER", "Under the shop's minimum: details { minOrder, subtotal }"], ["STORE_NOT_FOUND", "The cart's shop was removed"]]),
          409: errors(409, [["CART_OTHER_STORE", "`store` isn't the cart's shop: details.store"]]),
        },
      },
    },
    "/api/v1/shop/orders/{id}": {
      get: {
        tags: ["Cleany Shop"],
        summary: "One order with its items (name, size, price at the time and the product's shop `category`) and the photos taken when it was delivered (`deliveryPhotos`: load each `url` with the customer's token)",
        description:
          "The list's fields, with `items` and `history[] { kind, status, at, by }`: kind status (the new `status`) · payment (collected) · picked_up · moved (its visit was cancelled, so it " +
          "goes out in a delivery window) · driver (given to a driver) · return (a return's step in `status`, in words in `label`); by you · cleany · driver · system. " +
          "Delivery 7: each item's `returnable` (how many can still be returned), and `returns.list` (its returns). Part 5: each item's `free` (units free with its Buy X get Y: \"1 free\"; 0: none) and `offer` (its words; null: none); a return gives back what the units cost (the line's total shared among its units). SHOP_ORDER_NOT_FOUND: not this customer's.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { 200: ok("The order", { type: "object" }, { ...{ id: "…", ref: "CS-2026-0141", status: "out_for_delivery", ...SHOP_STAGE_FIELDS, delivery: { type: "window", day: "2026-11-21", slot: "w14", label: "Sat 21 Nov, 2 PM–6 PM", eta: null, distanceKm: 3.4, window: { from: "14:00", to: "18:00" }, visit: null }, address: { street: "Al Sadd St", area: { key: "al_sadd", name: "Al Sadd" } }, itemCount: 2, subtotal: 36, fee: 10, total: 46, payment: { method: "cash", status: "due" }, driver: { name: "Ana Reyes", phone: null, plate: null, vehicle: null, photo: null }, tracking: { phase: "driving", progress: 0.5, eta: "…", etaMin: 30, leaves: null, at: null, late: false }, etaOriginal: { min: "2026-11-21T11:00:00.000Z", max: "2026-11-21T15:00:00.000Z" }, times: { placed: "…", accepted: "…", packed: "…", pickedUp: "…", out: "…", delivered: null, cancelled: null }, steps: SHOP_STEPS_EXAMPLE, can: { cancel: false, buyAgain: false, receipt: false, return: false }, returns: SHOP_RETURNS_EXAMPLE }, items: [{ productId: "…", name: "All-Purpose Degreaser", size: "750 ml", price: 18, qty: 2, total: 36, photo: null, returnable: 0 }], deliveryPhotos: [] }) },
      },
    },
    "/api/v1/shop/orders/{id}/track": {
      get: {
        tags: ["Cleany Shop"],
        summary: "Where the order is: waiting (`leaves`) · driving (`eta`, `etaMin`, `progress`, the driver) · visit · delivered (`at`) · cancelled; ask again every few seconds while driving (when not connected to the live service)",
        description:
          "Mart step 4: `stage`, `stageLabel`, `stages`, `failed`, and `live`: where its driver is now (from their phone, while it's under way: `{ position { lat, lng, heading, speedKmh, at }, km, etaMin, eta }`; null when it isn't, or no position came in the last 10 minutes: then `tracking`'s estimate). " +
          "`driver.phone`: the driver's number, only while it's under way; `driver.photo` (after delivery 8), `driver.plate` and `driver.vehicle { key, name }` (25 November) the same way. `mapUrl`: the delivery address on a map (null without a pin). " +
          "25 November (C172, C173): `destination { lat, lng }` (the address's pin; null without one), `branch { name, lat, lng }` (the branch it comes from; null: none) and `etaOriginal { min, max }` (the arrival it was given at checkout, as times; null with a visit). Live updates without asking: GET /shop/live.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { 200: ok("The tracking", { type: "object" }, { status: "out_for_delivery", stage: "on_the_way", stageLabel: "On the way", tracking: { phase: "driving", progress: 0.5, eta: "…", etaMin: 30, leaves: null, at: null, late: false }, live: SHOP_LIVE_EXAMPLE, driver: { name: "Ana Reyes", phone: "+974 5500 0201", plate: "234567", vehicle: { key: "car", name: "Car" }, photo: { url: "/api/v1/shop/orders/…/driver-photo?v=…", updatedAt: "…" } }, steps: SHOP_STEPS_EXAMPLE, stages: SHOP_STAGES_EXAMPLE, failed: null, mapUrl: "https://www.google.com/maps?q=25.2854,51.531", destination: { lat: 25.2854, lng: 51.531 }, branch: { name: "Al Sadd", lat: 25.2849, lng: 51.4925 }, etaOriginal: { min: "2026-11-25T13:35:00.000Z", max: "2026-11-25T13:50:00.000Z" } }) },
      },
    },
    "/api/v1/shop/live": {
      get: {
        tags: ["Cleany Shop"],
        summary: "A ticket for the live service (Socket.IO, Cleany Mart step 4): hear the customer's orders change and, while one is under way, where its driver is",
        description:
          "Connect within 2 minutes (socket.io-client 4): `io(url, { path, auth: { ticket } })`; each reconnection needs a new ticket (pass `auth` as a function that asks for one). Events: " +
          "`order { id, ref, status, at }` (a step of one of the customer's orders: ask GET /shop/orders/{id} again) and `position { lat, lng, heading, speedKmh, at, orders: [{ id, km, etaMin, eta }] }` (where the driver of their delivery under way is). " +
          "LIVE_OFF: the live service isn't set up: ask GET /shop/orders/{id}/track every few seconds instead.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok("The ticket", { type: "object" }, { url: "https://app-api.cleany.qa", path: "/socket.io", ticket: "eyJ…", expiresIn: 120, rooms: ["member:…"], events: ["order", "position"] }),
        },
      },
    },
    "/api/v1/shop/orders/{id}/receipt": {
      get: {
        tags: ["Cleany Shop"],
        summary: "The order's receipt once it's delivered or paid online (`can.receipt`); ?format=html: the printable page in English and Arabic",
        description:
          "Both languages in the JSON (`nameEn` / `nameAr`). `seller`: the company that runs the order's `store`. `paid` and `due`: what was paid (online, or collected on delivery) and what is still owed. Each item's `free` (units free with a Buy X get Y) and `offer` (`{ en, ar }`; null: none). `htmlUrl`: the printable page " +
          "as a signed link (7 days, no token needed: open it in a browser or share it).",
        security: [{ bearerAuth: [] }, {}],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "format", in: "query", schema: { type: "string", enum: ["html"] } }],
        responses: {
          200: ok("The receipt", { type: "object" }, {
            number: "CS-2026-0141",
            issuedAt: "…",
            store: { id: "cleany", nameEn: "Cleany Shop", nameAr: "متجر كليني" },
            seller: { nameEn: "Cleany", nameAr: "كليني", crNumber: null },
            customer: { name: "Aisha", phone: "+974 5555 0101" },
            address: { street: "Al Sadd St", area: { key: "al_sadd", nameEn: "Al Sadd", nameAr: "السد" } },
            delivery: { type: "window", day: "2026-11-21", label: { en: "Sat 21 Nov, 2 PM–6 PM", ar: "…" }, deliveredAt: "…" },
            items: [{ nameEn: "All-Purpose Degreaser", nameAr: "منظف متعدد الاستخدامات", sizeEn: "750 ml", sizeAr: "750 مل", price: 18, qty: 2, total: 36 }],
            money: { subtotal: 36, fee: 10, total: 46, currency: "QAR" },
            payment: { method: "cash", status: "collected" },
            paid: 46,
            due: 0,
            htmlUrl: "/api/v1/shop/orders/…/receipt?format=html&exp=1795000000&sig=…",
          }),
          400: errors(400, [["SHOP_RECEIPT_NOT_READY", "Not delivered or paid yet"], ["SHOP_ORDER_NOT_FOUND", "Not this customer's"]]),
        },
      },
    },
    "/api/v1/shop/orders/{id}/files/{fileId}": {
      get: {
        tags: ["Cleany Shop"],
        summary: "A photo taken when the order was delivered (image/webp, private: load it with the customer's token)",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "fileId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { 200: { description: "The photo", content: { "image/webp": { schema: { type: "string", format: "binary" } } } }, 400: errors(400, [["SHOP_ORDER_NOT_FOUND", "Not this customer's"], ["FILE_NOT_FOUND", "Not this order's"]]) },
      },
    },
    "/api/v1/shop/orders/{id}/driver-photo": {
      get: {
        tags: ["Cleany Shop"],
        summary: "Its driver's photo (after delivery 8), while the delivery is under way: picked up until delivered (image/webp, private: load it with the customer's token)",
        description:
          "The address is the order's `driver.photo.url` (its `v` changes with each photo, so a cached copy refreshes); a square picture, 512 × 512. Not for an order coming with a visit, " +
          "nor before it's picked up or after it's delivered (FILE_NOT_FOUND).",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "v", in: "query", required: false, schema: { type: "string" } }],
        responses: { 200: { description: "The photo", content: { "image/webp": { schema: { type: "string", format: "binary" } } } }, 400: errors(400, [["SHOP_ORDER_NOT_FOUND", "Not this customer's"], ["FILE_NOT_FOUND", "No photo, or not under way now"]]) },
      },
    },
    "/api/v1/shop/orders/{id}/cancel": {
      post: {
        tags: ["Cleany Shop"],
        summary: "Cancel the order until it's packed (the stock back; an online payment refunded to the card)",
        description: "`reason` is optional (up to 500 characters). Paid by card (Mart delivery 8): the whole amount goes back to the card at once (`payment.status` refunded, `payment.refundedToCard`). Waiting for its card payment: cancelled, nothing to refund (`payment.status` void).",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: jsonBody({ type: "object" }, { reason: "Changed my mind" }),
        responses: { 200: ok("The order", { type: "object" }, { status: "cancelled", payment: { method: "cash", status: "void" } }), 400: errors(400, [["TOO_LATE", "Packed already"], ["ALREADY_CANCELLED", "Cancelled already (by you, Cleany or the company)"], ["SHOP_ORDER_NOT_FOUND", "Not this customer's"]]) },
      },
    },
    "/api/v1/shop/orders/{id}/pay": {
      post: {
        tags: ["Cleany Shop"],
        summary: "Pay again (Mart delivery 8): a new payment page for an order waiting for its card payment (`can.pay`: the first failed or was left); the earlier pages stop counting",
        description:
          "Open `url` in the browser; `returnUrl` (optional) is the app's link the page sends the customer back to. `payBy`: the order's deadline (15 minutes after it was placed; it doesn't move). Paid: the order goes to the shop. " +
          "A page paid after another one was (an older page still open): that payment goes straight back to the card. The body is optional.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: jsonBody({ type: "object" }, { returnUrl: "cleany://shop/orders" }),
        responses: {
          200: ok("The payment page", { type: "object" }, { url: "https://app-api.cleany.qa/api/v1/shop/payments/test/…?back=cleany%3A%2F%2Fshop%2Forders&exp=1795000000&sig=…", payBy: "…", amount: 46 }),
          400: errors(400, [["ONLINE_PAYMENT_OFF", "No card gateway"], ["SHOP_ORDER_NOT_FOUND", "Not this customer's"], ["NOT_PENDING", "Paid already, or not paid online"], ["PAY_EXPIRED", "Its 15 minutes have passed: it was cancelled"]]),
        },
      },
    },
    "/api/v1/shop/payments/test/{id}": {
      get: {
        tags: ["Cleany Shop"],
        summary: "The stand-in payment page (test servers only: PAYMENTS=test): Pay, Fail, or let the 15 minutes pass; no money is taken",
        description:
          "The page of an order's `payment.url` until the card gateway is connected (a signed link, 30 minutes; then the gateway's own page takes its place). An HTML page in English and Arabic, marked TEST PAYMENT. " +
          "Its buttons post `outcome` paid · failed · expire (expire: the order's 15 minutes are over now; the job \"shop-unpaid-orders\" cancels it at its next run, every minute). Not a test server, or a changed link: 404.",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "back", in: "query", schema: { type: "string" } }, { name: "exp", in: "query", required: true, schema: { type: "integer" } }, { name: "sig", in: "query", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "The page", content: { "text/html": { schema: { type: "string" } } } }, 404: { description: "Not a valid link", content: { "text/html": { schema: { type: "string" } } } } },
      },
      post: {
        tags: ["Cleany Shop"],
        summary: "The stand-in page's buttons (test servers only): the payment's result as the gateway would send it",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "exp", in: "query", required: true, schema: { type: "integer" } }, { name: "sig", in: "query", required: true, schema: { type: "string" } }],
        requestBody: { content: { "application/x-www-form-urlencoded": { schema: { type: "object", required: ["outcome"], properties: { outcome: { type: "string", enum: ["paid", "failed", "expire"] } } } } } },
        responses: { 200: { description: "What happened, with the way back to the app", content: { "text/html": { schema: { type: "string" } } } }, 400: { description: "No outcome", content: { "text/html": { schema: { type: "string" } } } }, 404: { description: "Not a valid link", content: { "text/html": { schema: { type: "string" } } } } },
      },
    },
    "/api/v1/shop/payments/notify/{provider}": {
      post: {
        tags: ["Cleany Shop"],
        summary: "The card gateway's notices (its server, not the app): a payment's result, checked by the gateway's connector",
        description: "Paid: the order is paid and goes to its shop; paid after the order was cancelled (its time passed) or paid twice: that payment goes straight back to the card. Failed: the order keeps waiting. The same notice twice changes nothing.",
        parameters: [{ name: "provider", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: ok("Received", { type: "object" }, { received: true }), 400: errors(400, [["PAYMENT_PROVIDER_UNKNOWN", "Not the gateway in use"], ["NOTICE_INVALID", "This notice can't be read"], ["PAYMENT_NOT_FOUND", "Not one of Cleany's payments"]]) },
      },
    },
    "/api/v1/shop/orders/{id}/buy-again": {
      post: {
        tags: ["Cleany Shop"],
        summary: "Buy again: the order's products back in the cart (what's in stock, up to the per-product limit); the basket holding another shop's: 409 CART_OTHER_STORE, or `{ replace: true }` to empty it first",
        description: "`added` and `skipped` are product ids; skipped: out of stock or no longer sold. SHOP_ORDER_NOT_FOUND: not this customer's. The body is optional.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: jsonBody({ type: "object" }, { replace: true }),
        responses: { 200: ok("Added and skipped, and the cart", { type: "object" }, { added: ["…"], skipped: [], cart: { lines: [{ ...{ id: "…", category: "kitchen_care", name: "All-Purpose Degreaser", size: "750 ml", price: 18, wasPrice: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, stock: { state: "low", left: 3, count: 3 }, bestSeller: true, usedByTeam: false, photo: { small: "…", medium: "…", large: "…" }, subcategory: null, brand: "Cleany", unit: { key: "bottle", name: "Bottle" }, sizes: 2, priceFrom: 18, maxPerOrder: 10 }, qty: 2, total: 36, short: false }], count: 2, subtotal: 36, subtotalBefore: 40, discount: 4, fee: 10, feeBefore: 10, total: 46, freeOver: 150, freeAll: false, toFree: 114, minOrder: null, store: { id: "cleany", name: "Cleany Shop", logo: null }, deliversHere: null, branch: null, distanceKm: null, eta: null, largeOrder: null } }) },
      },
    },
    // Cleany Mart delivery 7: returns and refunds
    "/api/v1/shop/orders/{id}/returns": {
      post: {
        tags: ["Cleany Shop"],
        summary: "Ask to return some or all of a delivered order's items for a problem (within the shop's return days): the shop accepts or rejects it",
        description:
          "multipart/form-data: `reason` (damaged · wrong_item · missing · expired), `note` (optional, up to 500 characters), `items` (JSON: `[{ productId, qty }]`, " +
          "up to each item's `returnable` on the order) and `photos` (1–4 pictures of the problem, 10 MB each; none for a missing item: JSON is fine then). " +
          "The order shows when it can be asked (`returns.canAsk`, `returns.until`, or `returns.why` not, in words: `returns.whyText`). The money back: the items' price, " +
          "and the delivery fee when the whole order comes back; given in cash when the shop's driver collects the items (`refund.method` cash; card and Cleany credit later). " +
          "One return of an order at a time. The shop is told; the customer's notices: `shop_return_accepted`, `shop_return_rejected`, `shop_return_decided` (Cleany's decision), " +
          "`shop_return_failed` (the pickup failed), `shop_return_refunded` (`data`: shopReturnId, shopOrderId, ref (the return's RT-…), order).",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["reason", "items"],
                properties: {
                  reason: { type: "string", enum: ["damaged", "wrong_item", "missing", "expired"] },
                  note: { type: "string", maxLength: 500 },
                  items: { type: "string", description: "JSON: [{ productId, qty }]", example: '[{"productId":"…","qty":1}]' },
                  photos: { type: "array", maxItems: 4, items: { type: "string", format: "binary" } },
                },
              },
            },
            "application/json": { schema: { type: "object" }, example: { reason: "missing", items: [{ productId: "…", qty: 1 }] } },
          },
        },
        responses: {
          201: ok("The return", { type: "object" }, { id: "…", ref: "RT-2026-0001", status: "requested", statusLabel: "Return requested", order: { id: "…", ref: "CS-2026-0141" }, reason: "damaged", reasonLabel: "Damaged or leaking", refund: { items: 22, deliveryFee: 0, total: 22, method: "cash" }, can: { cancel: true, escalate: false } }),
          400: errors(400, [
            ["RETURN_NOT_DELIVERED", "Not delivered yet"],
            ["RETURN_NOT_PAID", "Delivered without the payment: contact us"],
            ["RETURNS_OFF", "The shop takes no returns in the app"],
            ["RETURN_TOO_LATE", "Its return days have passed (details.until)"],
            ["RETURN_OPEN", "A return of this order is under way"],
            ["RETURN_NOTHING_LEFT", "Everything in it was returned"],
            ["RETURN_ITEMS", "An item not in the order, or more than can be returned (details.productId, details.left)"],
            ["RETURN_PHOTO_REQUIRED", "A photo is needed (but for a missing item)"],
            ["TOO_MANY_PHOTOS", "Up to 4"],
            ["FILE_TOO_LARGE", "A photo up to 10 MB"],
            ["FILE_NOT_ALLOWED", "JPG, PNG or WebP"],
            ["SHOP_ORDER_NOT_FOUND", "Not this customer's"],
          ]),
        },
      },
    },
    "/api/v1/shop/returns/reasons": {
      get: {
        tags: ["Cleany Shop"],
        summary: "The return form's choices, in the request's language: the reasons (and whether each needs a photo) and the most photos",
        security: [{ bearerAuth: [] }],
        responses: { 200: ok("The reasons", { type: "object" }, { reasons: [{ key: "damaged", label: "Damaged or leaking", photoRequired: true }, { key: "missing", label: "Missing from the order", photoRequired: false }], photosMax: 4 }) },
      },
    },
    "/api/v1/shop/returns": {
      get: {
        tags: ["Cleany Shop"],
        summary: "The customer's returns, newest first",
        description: "`tab`: open (requested, accepted, with Cleany) · done (rejected, refunded, cancelled); none: all. `orderId`: one order's.",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "tab", in: "query", schema: { type: "string", enum: ["open", "done"] } },
          { name: "orderId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", default: 20, maximum: 50 } },
        ],
        responses: { 200: ok("A page of returns", { type: "object" }, { items: [{ id: "…", ref: "RT-2026-0001", status: "accepted", statusLabel: "Return accepted", order: { id: "…", ref: "CS-2026-0141" }, store: { id: "sidra-mart", name: "Sidra Mart", logo: null }, reason: "damaged", reasonLabel: "Damaged or leaking", itemCount: 1, refund: { items: 11, deliveryFee: 0, total: 11, method: "cash" }, driver: { name: "Joy Mendoza", phone: "+974 5512 1002" }, can: { cancel: false, escalate: false }, createdAt: "…" }], total: 1, page: 1, pageSize: 20, pages: 1 }) },
      },
    },
    "/api/v1/shop/returns/{id}": {
      get: {
        tags: ["Cleany Shop"],
        summary: "A return: its items, your photos (`url`), the money back, the shop's and Cleany's decisions, the driver collecting it, and its timeline (`history`)",
        description:
          "`status`: requested · accepted (the shop's driver collects it and gives the money back in cash; `driver` with their phone) · rejected (`shopDecision.reason`; " +
          "`can.escalate` until `escalateUntil`, 3 days) · escalated (with Cleany) · refunded (`refundedAt`) · cancelled. `cleany`: taken to Cleany and its decision (final). " +
          "`failed`: the last pickup that failed (the shop will contact you). `can.cancel`: until a driver is collecting it.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok("The return", { type: "object" }, { id: "…", ref: "RT-2026-0001", status: "rejected", shopDecision: { accepted: false, reason: "The seal isn't broken.", at: "…" }, cleany: null, escalateUntil: "…", items: [{ productId: "…", name: "Dishwashing Liquid, Lemon", size: "1.5 L", price: 11, qty: 1, total: 11, photo: null }], photos: [{ id: "…", name: "problem-1.webp", mimeType: "image/webp", width: 800, height: 600, url: "/api/v1/shop/returns/…/files/…" }], history: [{ step: "requested", label: "Return requested", at: "…" }, { step: "rejected", label: "Not accepted by the shop", at: "…" }], can: { cancel: false, escalate: true } }),
          400: errors(400, [["RETURN_NOT_FOUND", "Not this customer's"]]),
        },
      },
    },
    "/api/v1/shop/returns/{id}/escalate": {
      post: {
        tags: ["Cleany Shop"],
        summary: "Take the shop's rejection to Cleany (within 3 days): Cleany's team reviews it and decides (final)",
        description: "`note`: optional, up to 500 characters. The shop is told.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: jsonBody({ type: "object" }, { note: "It leaked in the bag, see the photo" }),
        responses: {
          200: ok("The return", { type: "object" }, { status: "escalated", cleany: { escalatedAt: "…", note: "It leaked in the bag, see the photo", decision: null } }),
          400: errors(400, [["RETURN_STEP", "Not rejected by the shop, or Cleany decided already"], ["ESCALATE_TOO_LATE", "3 days after the shop's decision"], ["RETURN_OPEN", "Another return of the order is under way"], ["RETURN_ITEMS", "Returned since"], ["RETURN_NOT_FOUND", "Not this customer's"]]),
        },
      },
    },
    "/api/v1/shop/returns/{id}/cancel": {
      post: {
        tags: ["Cleany Shop"],
        summary: "Cancel the return: until it's decided, while it's with Cleany, or accepted before a driver is collecting it",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { 200: ok("The return", { type: "object" }, { status: "cancelled", can: { cancel: false, escalate: false } }), 400: errors(400, [["RETURN_STEP", "A driver is collecting it, or it's decided"], ["RETURN_NOT_FOUND", "Not this customer's"]]) },
      },
    },
    "/api/v1/shop/returns/{id}/files/{fileId}": {
      get: {
        tags: ["Cleany Shop"],
        summary: "One of your photos of the problem (image/webp, private: load it with the customer's token)",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "fileId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { 200: { description: "The photo", content: { "image/webp": { schema: { type: "string", format: "binary" } } } }, 400: errors(400, [["RETURN_NOT_FOUND", "Not this customer's"], ["FILE_NOT_FOUND", "Not this return's"]]) },
      },
    },
    "/api/v1/addresses": {
      get: {
        tags: ["Addresses"],
        summary: "The customer's saved addresses (the default first)",
        security: [{ bearerAuth: [] }],
        responses: { 200: ok("The addresses", { type: "object" }, { items: [{ id: "…", ...{ label: "Home", area: "al_sadd", zone: "38", street: "Al Sadd St", building: "12", buildingName: "Tower B", unit: "Flat 1204", mapUrl: "https://maps.app.goo.gl/abc", lat: 25.2854, lng: 51.531, accessNotes: "Gate code 2580", isDefault: true }, area: { key: "al_sadd", name: "Al Sadd" } }] }) },
      },
      post: {
        tags: ["Addresses"],
        summary: "Save an address (the first one becomes the default; up to 20)",
        security: [{ bearerAuth: [] }],
        description: "`kind` (home · work · other) is the icon beside the free-text `label`; `propertyType` the booking kit's (apartment · villa · office · commercial · other); the pin is `lat`/`lng`. Answers the whole address. `isDefault: true` makes it the default (the earlier one stops being it).",
        requestBody: jsonBody(fromZod(addressBody), { label: "Home", kind: "home", propertyType: "apartment", area: "al_sadd", zone: "38", street: "Al Sadd St", building: "12", buildingName: "Tower B", unit: "Flat 1204", floor: "12", lat: 25.2854, lng: 51.531, accessNotes: "Gate code 2580", isDefault: true }),
        responses: { 201: ok("The address", { type: "object" }, { id: "…", label: "Home", kind: "home", propertyType: "apartment", area: { key: "al_sadd", name: "Al Sadd" }, zone: "38", street: "Al Sadd St", building: "12", buildingName: "Tower B", unit: "Flat 1204", floor: "12", mapUrl: null, lat: 25.2854, lng: 51.531, accessNotes: "Gate code 2580", isDefault: true, createdAt: "…" }), 400: errors(400, [["AREA_NOT_SERVED", "An area Cleany doesn't serve"], ["TOO_MANY_ADDRESSES", "Already 20"], VALIDATION]) },
      },
    },
    "/api/v1/addresses/{id}": {
      patch: {
        tags: ["Addresses"],
        summary: "Change an address (any of the fields); isDefault: true makes it the default",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(fromZod(addressPatch), { label: "Office", kind: "work", floor: "22", isDefault: true }),
        responses: { 200: ok("The whole address", { type: "object" }, { id: "…", label: "Office", kind: "work", propertyType: "office", area: { key: "al_sadd", name: "Al Sadd" }, zone: "38", street: "Al Sadd St", building: "12", buildingName: "Tower B", unit: "Office 2204", floor: "22", mapUrl: null, lat: 25.2854, lng: 51.531, accessNotes: "", isDefault: true, createdAt: "…" }), 400: errors(400, [["ADDRESS_NOT_FOUND", "Not this customer's"], VALIDATION]) },
      },
      delete: {
        tags: ["Addresses"],
        summary: "Delete an address (the newest other one becomes the default)",
        security: [{ bearerAuth: [] }],
        responses: { 200: ok("Done", { type: "object" }, { ok: true }), 400: errors(400, [["ADDRESS_NOT_FOUND", "Not this customer's"]]) },
      },
    },
    "/api/v1/bookings/{id}/review": {
      post: {
        tags: ["Bookings"],
        summary: "Rate a completed visit (1–5, tags, a comment): once, within 30 days",
        description:
          "Signed in, or the private link's `X-Booking-Token`. `tags`: **the tags' keys** (punctual, thorough, friendly, respectful, value, " +
          "missed, late: GET /app/config → values.reviewTags; anything else answers VALIDATION_ERROR), up to 6; `comment` up to 1000 characters. A comment with a link waits " +
          "for Cleany's moderation; the others are published at once. The booking answers with `review { id, rating, tags, comment, " +
          "status (published · pending_moderation · hidden), reply, createdAt }`; `can.review` and `reviewUntil` (30 days after the " +
          "visit) say when rating is open.",
        requestBody: jsonBody({ type: "object", required: ["rating"] }, { rating: 5, tags: ["punctual", "thorough"], comment: "Great team, very careful." }),
        responses: {
          200: ok("The booking", { type: "object" }, { review: { id: "…", rating: 5, tags: ["punctual", "thorough"], comment: "Great team", status: "published", reply: null, createdAt: "…" }, can: { review: false } }),
          400: errors(400, [["ALREADY_REVIEWED", "Rated already"], ["CANNOT_REVIEW", "Not completed, or more than 30 days ago"]]),
        },
      },
    },
    "/api/v1/bookings/{id}/receipt": {
      get: {
        tags: ["Bookings"],
        summary: "The booking's receipt (a completed visit, or anything paid); ?format=html: the printable page in English and Arabic",
        description:
          "Signed in, or the private link's `X-Booking-Token` (or `?token=`). `htmlUrl`: the printable page as a signed link (7 days, no token: open it in a browser or share it). " +
          "`company.address`, `phone` (and `vatNumber`: none while Qatar has no VAT); `visit.end`; each payment's `collectedBy` (the team member, else \"company\"), `card` and `txn` " +
          "(with the card gateway); `refunds[]`.",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["html"] } }],
        security: [{ bearerAuth: [] }, {}],
        responses: {
          200: ok("The receipt", { type: "object" }, {
            number: "CLN-40012",
            issuedAt: "2026-11-15T11:02:00.000Z",
            company: { nameEn: "Sidra Cleaning", nameAr: "سدرة", crNumber: "123456", address: "Al Sadd St, Doha", phone: "+974 4400 1234", vatNumber: null },
            customer: { name: "Aisha", phone: "+97455550101", business: null, vatNumber: null },
            lines: [{ nameEn: "Regular cleaning", nameAr: "تنظيف دوري", hours: 3, amount: 135 }],
            money: { subtotal: 135, discount: 0, vat: 0, total: 135, currency: "QAR" },
            visit: { start: "…", end: "…", completedAt: "…" },
            payments: [{ id: "…", kind: "charge", method: "cash", amount: 135, at: "…", collectedBy: "Ana Reyes", card: null, txn: null }],
            refunds: [],
            paid: 135,
            due: 0,
            htmlUrl: "/api/v1/bookings/…/receipt?format=html&exp=1795000000&sig=…",
          }),
          400: errors(400, [["NO_RECEIPT_YET", "Not completed or paid yet"], ["BOOKING_NOT_FOUND", "Not this customer's"]]),
        },
      },
    },
    "/api/v1/payments": {
      get: {
        tags: ["Bookings"],
        summary: "The customer's payments, newest first: the bookings' and the Cleany Shop orders' (each with what it was for, and its receipt)",
        description:
          "`source`: booking · shop. `kind`: charge · refund · cancellation_fee. `status`: pending · succeeded · failed · cancelled. `booking.paymentStatus`: due · collected · outstanding · " +
          "paid · refund_pending · refunded · partially_refunded · void. `collectedBy`: the team member who took it (else \"company\", or \"driver\" for a shop order). `hasReceipt` / " +
          "`receiptNo`: open it with GET /bookings/{id}/receipt or /shop/orders/{id}/receipt. `txn`: the payment's reference (Mart delivery 8: a shop order paid by card online has its card payment's, and `paidAt` is when it was paid); `card` comes with the card gateway.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } }, { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } }],
        responses: { 200: ok("A page of payments", { type: "object" }, { items: [{ id: "…", source: "booking", bookingId: "…", shopOrderId: null, ref: "CLN-40012", kind: "charge", method: "cash", amount: 135, status: "succeeded", createdAt: "…", paidAt: "…", collectedAt: "…", collectedBy: "Ana Reyes", card: null, txn: null, hasReceipt: true, receiptNo: "CLN-40012", booking: { status: "completed", paymentStatus: "collected", startAt: "…", company: { id: "…", kind: "partner", name: "Sidra Cleaning Services" }, services: ["Regular home cleaning"] }, shopOrder: null }], total: 1, page: 1, pageSize: 20, pages: 1 }) },
      },
    },
    "/api/v1/companies/{id}/reviews": {
      get: {
        tags: ["Services"],
        summary: "A company's published reviews with its average rating and how the stars spread (no sign-in); `total` counts the filtered ones",
        description: "`tags` are the review tags' keys (punctual, thorough…; their names: GET /app/config → values.reviewTags). Cleany's own company works too.",
        parameters: [{ name: "sort", in: "query", schema: {type: "string",enum: ["newest","highest","lowest"],default: "newest"} }, { name: "rating", in: "query", schema: {type: "integer",minimum: 1,maximum: 5} }, { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } }, { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } }],
        responses: { 200: ok("A page of reviews", { type: "object" }, { average: 4.8, count: 37, spread: { 5: 31, 4: 5, 3: 1, 2: 0, 1: 0 }, items: [{ id: "…", rating: 5, tags: ["punctual", "thorough"], comment: "Great team", reply: null, name: "Aisha", createdAt: "…" }], total: 37, page: 1, pageSize: 20, pages: 2 }) },
      },
    },
    "/api/v1/support-requests": {
      get: {
        tags: ["Help & Support"],
        summary: "The customer's support requests, latest activity first (hasReply: Cleany replied since they last wrote)",
        description:
          "Each row: `type`, `status` (open · in_review · resolved), `resolution` ({ key, name }, null until set), `booking` " +
          "({ id, ref, startAt: the confirmed time or null, preferredDate, serviceName }), `shopOrder` (Cleany Mart, after delivery 8: { id, ref, status, store { id, name } }; null: none), `lastMessage` ({ from: you · cleany, " +
          "body, createdAt }), `createdAt`, `updatedAt` (the latest message or status). The names of the types, statuses and " +
          "resolutions: GET /support.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "status", in: "query", schema: { type: "string", enum: ["open", "in_review", "resolved"] } }, { name: "page", in: "query", schema: { type: "integer", default: 1 } }, { name: "pageSize", in: "query", schema: { type: "integer", default: 20, maximum: 50 } }],
        responses: { 200: ok("A page of requests", { type: "object" }, { items: [supportRequestExample], total: 1, page: 1, pageSize: 20, pages: 1 }) },
      },
      post: {
        tags: ["Help & Support"],
        summary: "Send a support request: type, what happened, optionally a booking of theirs, a phone to call back (the account's by default) and up to 4 photos",
        description:
          "multipart/form-data with the fields and `photos` (up to 4 files, 10 MB each; cleaned of metadata, resized, kept private), " +
          "or JSON without photos. Types: booking · team · late · quality · damage · payment · shop_order · app · account · other (names and " +
          "icons: GET /support → requestTypes). `description` 5 to 2000 characters. Cleany Mart, after delivery 8: `shopOrderId`, one of the customer's shop orders " +
          "(needed with shop_order; not with a booking): the company that runs its shop is told and reads the request on the order, with its photos and the " +
          "conversation (never Cleany's internal notes); Cleany's team answers it as any request.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": { schema: { type: "object", required: ["type", "description"], properties: { type: { type: "string" }, description: { type: "string" }, bookingId: { type: "string", format: "uuid" }, shopOrderId: { type: "string", format: "uuid" }, contactPhone: { type: "string" }, photos: { type: "array", items: { type: "string", format: "binary" } } } } },
            "application/json": { schema: { type: "object" }, example: { type: "booking", description: "The team arrived late.", bookingId: "…" } },
          },
        },
        responses: { 201: ok("The request", { type: "object" }, { ...supportRequestExample, status: "open", resolution: null, photos: [supportPhotoExample], messages: [] }), 400: errors(400, [["BOOKING_NOT_FOUND", "Not this customer's booking"], ["SHOP_ORDER_NOT_FOUND", "Not this customer's shop order"], ["TOO_MANY_PHOTOS", "More than 4"], ["FILE_TOO_LARGE", "Over 10 MB"], ["FILE_NOT_ALLOWED", "Not a photo"], VALIDATION]) },
      },
    },
    "/api/v1/support-requests/{id}": {
      get: {
        tags: ["Help & Support"],
        summary: "One request: its photos and the conversation with Cleany (status changes included)",
        description:
          "The row's fields with `photos[] { id, url, thumbUrl, width, height }` and `messages[]`, oldest first: " +
          "`{ id, kind: message, from: you · cleany, agent (the team member's first name; null for you), body, photos, createdAt }` " +
          "or `{ kind: status, from, status (the new one), body: null, photos: [] }`. The photo links are signed: they open " +
          "without the token for a day (fetch the request again for fresh ones); `thumbUrl` is a 400 px copy.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok("The request", { type: "object" }, {
            ...supportRequestExample,
            photos: [supportPhotoExample],
            messages: [
              { id: "41", kind: "message", from: "you", agent: null, body: "Here's the bathroom.", status: null, photos: [supportPhotoExample], createdAt: "…" },
              { id: "42", kind: "message", from: "cleany", agent: "Sara", body: "We'll send the team again on Sunday.", status: null, photos: [], createdAt: "…" },
              { id: "43", kind: "status", from: "cleany", agent: "Sara", body: null, status: "resolved", photos: [], createdAt: "…" },
            ],
          }),
          400: errors(400, [["REQUEST_NOT_FOUND", "Not this customer's"]]),
        },
      },
    },
    "/api/v1/support-requests/{id}/messages": {
      post: {
        tags: ["Help & Support"],
        summary: "Add to a request, with photos (a resolved one opens again)",
        description:
          "JSON `{ body }` or multipart/form-data with `body` and `photos` (up to 4 files, 10 MB each; up to 20 photos on one " +
          "request). Words (up to 2000 characters) or at least one photo. Answers the request as GET does.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { type: "object", properties: { body: { type: "string", maxLength: 2000 } } }, example: { body: "It is about 10 cm long." } },
            "multipart/form-data": { schema: { type: "object", properties: { body: { type: "string" }, photos: { type: "array", items: { type: "string", format: "binary" } } } } },
          },
        },
        responses: {
          200: ok("The request", { type: "object" }, { ...supportRequestExample, status: "open" }),
          400: errors(400, [["REQUEST_NOT_FOUND", "Not this customer's"], ["TOO_MANY_PHOTOS", "More than 4 on a reply, or 20 on the request"], ["FILE_TOO_LARGE", "Over 10 MB"], ["FILE_NOT_ALLOWED", "Not a photo"], VALIDATION]),
        },
      },
    },
    "/api/v1/support-requests/{id}/photos/{photoId}": {
      get: {
        tags: ["Help & Support"],
        summary: "A photo of the customer's request (WebP)",
        description: "Open the signed `url` / `thumbUrl` from the request as it is (no token), or this path with the token. `?size=small`: the 400 px copy.",
        parameters: [{ name: "size", in: "query", schema: { type: "string", enum: ["small"] } }],
        security: [{ bearerAuth: [] }, {}],
        responses: { 200: { description: "The photo", content: { "image/webp": {} } }, 400: errors(400, [["FILE_NOT_FOUND", "No such photo"]]) },
      },
    },
    "/api/v1/app/config": {
      get: {
        tags: ["App"],
        summary: "What the app reads at start: the Home's categories in order (visible or not), the next free times pop-up's rules, the Shop switches, a new visitor's defaults and every list of values with its names",
        description:
          "No sign-in. `texts`: Home's `brandLine` and the welcome screen's `welcomeTitle` and `welcomeText`, in the request's language (set in the dashboard: Customer app → Home & pop-up). `nextAvailable.when`: open (when the app opens) · browse (back on Home after looking at a service); `who`: all · no_upcoming; at most once every `everyDays`; free times looked for `aheadDays` ahead (GET /api/v1/availability); `max`: how many times to show. " +
          "`options`: the allowed values of those settings. `defaults`: a new visitor's category (the first shown on Home) and its first service type. `values`: every list the app shows, each item `{ key, name }` in the request's language (`Accept-Language`) with its extras: " +
          "`families` (+ `pricing`: estimate · quote), `windows` (the times of day, + `from`, `to` as set in the dashboard), `propertyTypes`, `customerTypes`, `frequencies`, `addressKinds`, `paymentMethods` (+ `available`: only cash for now, card payments wait for the card gateway), `shopPaymentMethods` (a Cleany Mart order's: cash, card_on_delivery, online, + `available`: cash; online with the card gateway, on test servers its stand-in; card_on_delivery not yet), " +
          "`cancelReasons` (a cancellation request's `reason`), `declineReasons` (a quotation decline's `reasonKey`), `reviewTags` (+ `positive`; a review's `tags` are these keys).",
        responses: {
          200: ok("The config", { type: "object" }, {
            categories: [{ key: "residential_cleaning", visible: true }],
            nextAvailable: { enabled: true, when: "open", who: "no_upcoming", everyDays: 1, aheadDays: 3, max: 4 },
            shop: { enabled: true, homeBanner: true },
            defaults: { category: "residential_cleaning", type: "res_regular" },
            options: { when: ["open", "browse"], who: ["all", "no_upcoming"], everyDays: [1, 3, 7], aheadDays: [3, 7, 14], max: [2, 3, 4, 6] },
            values: {
              families: [{ key: "cleaning", pricing: "estimate", name: "Cleaning" }],
              windows: [{ key: "morning", from: "08:00", to: "12:00", name: "Morning" }],
              propertyTypes: [{ key: "apartment", name: "Apartment" }],
              customerTypes: [{ key: "individual", name: "Individual" }],
              frequencies: [{ key: "once", name: "One-time" }],
              addressKinds: [{ key: "home", name: "Home" }],
              paymentMethods: [{ key: "cash", available: true, name: "Cash" }],
              shopPaymentMethods: [{ key: "cash", available: true, name: "Cash on delivery" }, { key: "card_on_delivery", available: false, name: "Card on delivery" }, { key: "online", available: true, name: "Online" }],
              cancelReasons: [{ key: "plans", name: "My plans changed" }],
              declineReasons: [{ key: "price", name: "Too expensive" }],
              reviewTags: [{ key: "punctual", positive: true, name: "On time" }],
            },
          }),
        },
      },
    },
    "/api/v1/updates": {
      get: {
        tags: ["App"],
        summary: "Offers & news (behind the bell): what shows now, pinned first, in the app's language; signed in: `unseen` and each item's `isNew`",
        description:
          "No sign-in needed (a guest gets `unseen: null`). `link`: category (open its page: the key) · book (\"Book now\": book that " +
          "category, the key) · company (its page: the id) · url (a web page). `button`: the button's words (null: the app's own). " +
          "`companyId`: the company the offer is from (a category or book link: with that company). `pinned`: shown first.",
        parameters: [{ name: "kind", in: "query", schema: { type: "string", enum: ["offer", "news", "tip"] } }, { name: "page", in: "query", schema: { type: "integer", default: 1 } }, { name: "pageSize", in: "query", schema: { type: "integer", default: 20, maximum: 50 } }],
        responses: { 200: ok("A page of items", { type: "object" }, { unseen: 2, items: [{ id: "…", kind: "offer", title: "10% off deep cleaning", body: "This week only.", photo: { small: "…", medium: "…", large: "…" }, link: { kind: "book", value: "residential_cleaning" }, button: "Book now", companyId: "…", pinned: true, startsAt: "…", endsAt: "…", isNew: true }], total: 1, page: 1, pageSize: 20, pages: 1 }) },
      },
    },
    "/api/v1/updates/seen": {
      post: {
        tags: ["App"],
        summary: "The customer opened Offers & news: the unseen count goes back to 0",
        security: [{ bearerAuth: [] }],
        responses: { 200: ok("Done", { type: "object" }, { unseen: 0 }) },
      },
    },
    "/api/v1/estimate": {
      post: {
        tags: ["Services"],
        summary: "The price of a visit with one company",
        description:
          "Always calculated here (the dashboard's preview uses the same calculator). Cleany's prices when `companyId` is left out. " +
          "With `area` or `addressId` (signed in), a company that doesn't work there answers AREA_NOT_SERVED. " +
          "`pricing: quote` when the visit is priced by quotation instead, with `quote` saying why: family (not cleaning), type (a service " +
          "priced by quotation), mixed (some of each), big (longer than the longest visit), or the customer asked (`wantsQuote`). One " +
          "discount, the largest: the first booking (signed-in customers with no booking yet), the morning time of day on its days " +
          "(Scheduled visits only: send `date` and `window`; never Immediate, so send neither for Immediate). " +
          "`workers: auto` never picks a bigger team than the company can send for these services (its members trained for every one): " +
          "`maxWorkers` is that most (1–5), the workers picker's limit. " +
          "Sign-in optional: send the token to get the first-booking discount (a bad or old token answers 401).",
        requestBody: jsonBody(fromZod(estimateInput), {
          companyId: "5a1d0000-0000-4000-8000-000000000001",
          category: "residential_cleaning",
          types: ["res_regular"],
          rooms: 3,
          bathrooms: 2,
          size: 0,
          workers: "auto",
          hours: {},
          materials: "company",
          date: "2026-11-15",
          window: "morning",
          wantsQuote: false,
        }),
        responses: {
          200: ok("The price", { type: "object" }, {
            company: { id: "…", kind: "partner", name: "Sidra Cleaning Services" },
            pricing: "estimate",
            quote: null,
            lines: [{ k: "res_regular", name: "Regular home cleaning", h: 2.5, n: 2, rate: 37, fixed: null, auto: true, min: 2, amount: 185 }],
            workers: 2,
            hours: 2.5,
            services: 185,
            materials: 60,
            discount: { kind: "morning", pct: 10, amount: 18.5 },
            vat: 0,
            total: 226.5,
            firstBooking: false,
            maxWorkers: 2,
          }),
          400: errors(400, [
            VALIDATION,
            BAD_JSON,
            TOO_MANY,
            ["COMPANY_NOT_FOUND", "No such company"],
            ["SERVICE_NOT_OFFERED", "The company doesn't offer one of these services in this category now"],
            ["TOO_MANY_SERVICES", "More services than one visit takes (booking.maxTypes)"],
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/support": {
      get: {
        tags: ["Help & Support"],
        summary: "Help & Support and Contact Support",
        description:
          "Everything on the Help & Support screen, managed in the dashboard, in the app's language (`Accept-Language`). " +
          "`faqs`: the questions in order with their `category`; tap one to show its `answer`; `faqCategories`: the tabs (only " +
          "those with questions). `contact`: the Contact Support screen: `title`, `text`, the `email` for \"Write an Email\" " +
          "(mailto:) and \"Copy address\", `phone`, `whatsapp`, `address` and `hours` (null: not offered) and the \"For a " +
          "faster reply\" `tips`. For a support request: `requestTypes` ({ key, name, icon, aboutBooking: offer to choose the " +
          "booking, aboutShopOrder: choose the shop order (Cleany Mart, after delivery 8: the type shop_order, it's needed) }), `statuses`, `resolutions` and `limits` (characters of a description, a reply and feedback; photos per " +
          "request and per reply; MB per photo). No sign-in needed.",
        responses: {
          200: ok(
            "Help & Support",
            {
              type: "object",
              properties: {
                faqs: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string", format: "uuid" },
                      category: { type: "string", enum: ["bookings", "payments", "account", "shop", "partners", "general"] },
                      question: { type: "string" },
                      answer: { type: "string" },
                    },
                  },
                },
                faqCategories: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" }, icon: { type: "string" } } } },
                contact: {
                  type: "object",
                  nullable: true,
                  properties: {
                    title: { type: "string" },
                    text: { type: "string" },
                    email: { type: "string" },
                    phone: { type: "string", nullable: true },
                    whatsapp: { type: "string", nullable: true },
                    address: { type: "string", nullable: true },
                    hours: { type: "string", nullable: true },
                    tips: { type: "array", items: { type: "string" } },
                  },
                },
                requestTypes: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" }, icon: { type: "string" }, aboutBooking: { type: "boolean" }, aboutShopOrder: { type: "boolean" } } } },
                statuses: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" } } } },
                resolutions: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" } } } },
                limits: { type: "object" },
              },
            },
            {
              faqs: [
                {
                  id: "0b6f3c5e-1d2a-4f7b-9c8e-2a1b3c4d5e6f",
                  category: "account",
                  question: "How do I change my password?",
                  answer: "Open Profile → Security → Change password.",
                },
              ],
              faqCategories: [{ key: "account", name: "Account", icon: "user" }],
              contact: {
                title: "We're here to help",
                text: "Questions about the app or your account? Write to us and we'll get back to you by email.",
                email: "support@cleany.qa",
                phone: "+974 4000 0000",
                whatsapp: "+974 5000 0000",
                address: "West Bay, Doha",
                hours: "Saturday to Thursday, 8 am to 8 pm",
                tips: [
                  "Write from the email on your account.",
                  "Tell us what happened and on which screen.",
                ],
              },
              requestTypes: [{ key: "late", name: "Late arrival", icon: "clock", aboutBooking: true, aboutShopOrder: false }, { key: "shop_order", name: "A shop order", icon: "bag", aboutBooking: false, aboutShopOrder: true }],
              statuses: [{ key: "open", name: "Open" }, { key: "in_review", name: "In review" }, { key: "resolved", name: "Resolved" }],
              resolutions: [{ key: "reclean", name: "Free re-clean" }],
              limits: { description: { min: 5, max: 2000 }, reply: { min: 1, max: 2000 }, feedback: { min: 10, max: 1000 }, photos: 4, replyPhotos: 4, photoMb: 10 },
            },
          ),
        },
      },
    },
    "/api/v1/notifications/settings": {
      get: {
        tags: ["Notifications"],
        summary: "Notification settings (the switches)",
        description:
          "Every type the super admin has on, in the member's language, with its group and icon. Bookings, Cleany Shop orders, " +
          "Support and Account are always on (`locked`: no switch); the others (Announcements…) have one: `enabled` is the member's " +
          "choice, else the type's default. `channels`: push, and email for the types that send an email copy (`email` null: not " +
          "emailed). The bell always has them all. SMS isn't used for notices.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok("The switches", SWITCHES, switchesExample),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      patch: {
        tags: ["Notifications"],
        summary: "Turn a notification type on or off, or choose its channels",
        description:
          "Saves the member's switches for one type (`enabled`, `channels.push`, `channels.email`; send any of them); answers the " +
          "whole list. An always-on type can't be turned off (NOTIFICATION_TYPE_LOCKED); its channels can be chosen.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["key"],
            properties: {
              key: { type: "string" },
              enabled: { type: "boolean" },
              channels: { type: "object", properties: { push: { type: "boolean" }, email: { type: "boolean" } } },
            },
          },
          { key: "announcements", channels: { push: false } },
        ),
        responses: {
          200: ok("The switches", SWITCHES, switchesExample),
          400: errors(400, [
            ["NOTIFICATION_TYPE_NOT_FOUND", "Not a type members have (unknown, or switched off by the super admin)"],
            ["NOTIFICATION_TYPE_LOCKED", "Always on: can't be turned off"],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/feedback": {
      post: {
        tags: ["Feedback"],
        summary: "Send feedback (no reply)",
        description:
          "One-way: report an issue, suggest an improvement or general feedback. Nothing comes back but `received`: show a thank-you. " +
          "The platform, app version, device and language come from the usual headers (X-Platform, X-App-Version, X-Device-Id, " +
          "Accept-Language). Up to 5 an hour.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["type", "message"],
            properties: {
              type: {
                type: "string",
                enum: ["issue", "improvement", "general"],
                description:
                  "Report an issue / Suggest an improvement / General feedback",
              },
              message: { type: "string", minLength: 10, maxLength: 1000 },
            },
          },
          {
            type: "improvement",
            message: "It would be great to have a dark mode in the app.",
          },
        ),
        responses: {
          200: ok(
            "Received",
            {
              type: "object",
              properties: {
                id: { type: "string", format: "uuid" },
                received: { type: "boolean", example: true },
              },
            },
            { id: "3f0c1a9e-6b8d-4f57-9a43-1d2e5c7b8a90", received: true },
          ),
          400: errors(400, [
            [
              "VALIDATION_ERROR",
              "Missing type, or the message is under 10 or over 1000 characters",
            ],
            TOO_MANY,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/app/activity": {
      post: {
        tags: ["App"],
        summary: "Report what the member did",
        description:
          'Call when the member opens a screen of the app (`{ type: "screen", screen: "profile" }` — short names: letters, numbers, ' +
          '`_ . -`), or for an event the project tracks (`{ type: "event", name: "class_booked", targetId, detail }`). Shown on ' +
          "the member's page in the dashboard. Server time is used. The same one again within 10 seconds isn't counted twice " +
          "(`recorded: false`). Up to 120 reports a minute per member.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["type"],
            properties: {
              type: { type: "string", enum: ["screen", "event"] },
              screen: {
                type: "string",
                example: "profile",
                description: "When type is screen",
              },
              name: {
                type: "string",
                example: "class_booked",
                description:
                  "When type is event: letters, numbers and _ (2-40)",
              },
              targetId: {
                type: "string",
                format: "uuid",
                description: "Event: what it was about, when there's one",
              },
              detail: {
                type: "string",
                maxLength: 200,
                description: "Event: a short note",
              },
            },
          },
          { type: "screen", screen: "profile" },
        ),
        responses: {
          200: ok(
            "Saved",
            { type: "object", properties: { recorded: { type: "boolean" } } },
            { recorded: true },
          ),
          400: errors(400, [VALIDATION, TOO_MANY]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/app/usage": {
      post: {
        tags: ["App"],
        summary: "Report time spent in the app",
        description:
          "One session = the app in the foreground until it goes to the background. Create a `sessionId` when the app comes to the " +
          "foreground, then send the running `durationSeconds` about every minute and once more on `AppLifecycleState.paused`. " +
          "Repeats and out-of-order reports are safe: a session only ever grows, and only the growth is added to the member's total " +
          "(shown in the dashboard's Members list). Failed reports can be retried later with the same values.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["sessionId", "durationSeconds"],
            properties: {
              sessionId: { type: "string", minLength: 8, maxLength: 100 },
              startedAt: {
                type: "string",
                format: "date-time",
                description:
                  "Optional and ignored: the server records when the session started (the phone's clock is never used)",
              },
              durationSeconds: { type: "integer", minimum: 0, maximum: 86400 },
            },
          },
          {
            sessionId: "6f1d8c2e-3b4a-4f5e-9d7c-1a2b3c4d5e6f",
            startedAt: "2026-09-26T09:15:00.000Z",
            durationSeconds: 245,
          },
        ),
        responses: {
          200: ok(
            "Saved",
            {
              type: "object",
              properties: {
                sessionId: { type: "string" },
                durationSeconds: { type: "integer" },
                totalSeconds: {
                  type: "integer",
                  description: "The member's total time in the app",
                },
              },
            },
            {
              sessionId: "6f1d8c2e-3b4a-4f5e-9d7c-1a2b3c4d5e6f",
              durationSeconds: 245,
              totalSeconds: 5410,
            },
          ),
          400: errors(400, [VALIDATION, BAD_JSON]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/sessions": {
      get: {
        tags: ["Profile"],
        summary: "The member's signed-in devices: each sign-in still on, this one first",
        description:
          "`id`: the sign-in (stays the same across token refreshes). `deviceName`: the name sent at sign-in; `platform`, `appVersion` and `model` (send `X-Device-Model`, e.g. \"iPhone 15\", " +
          "with the other headers) from its requests; `signedInAt`, `lastSeenAt` (at most a minute behind); `current`: this device.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok("The devices", { type: "object" }, { items: [{ id: "…", deviceName: "Mariam's iPhone", platform: "ios", model: "iPhone 15", appVersion: "1.4.0", signedInAt: "…", lastSeenAt: "…", current: true }] }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/sessions/{id}": {
      delete: {
        tags: ["Profile"],
        summary: "Sign one device out: its tokens stop at once (SESSION_ENDED there) and so do its push notifications; this device's own id signs this one out",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok("The devices still signed in", { type: "object" }, { items: [{ id: "…", deviceName: "Mariam's iPhone", platform: "ios", model: "iPhone 15", appVersion: "1.4.0", signedInAt: "…", lastSeenAt: "…", current: true }] }),
          400: errors(400, [["SESSION_NOT_FOUND", "Not one of the member's signed-in devices"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/sessions/sign-out-others": {
      post: {
        tags: ["Profile"],
        summary: "Sign out every other device (this one stays signed in)",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok("This device, and how many were signed out", { type: "object" }, { items: [{ id: "…", deviceName: "Mariam's iPhone", platform: "ios", model: "iPhone 15", appVersion: "1.4.0", signedInAt: "…", lastSeenAt: "…", current: true }], signedOut: 2 }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/photo": {
      get: {
        tags: ["Profile"],
        summary: "The member's profile photo (image/webp, 512 × 512; private: load it with the token). The profile's `photo.url` adds `?v=` so a new photo isn't cached",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "The photo", content: { "image/webp": { schema: { type: "string", format: "binary" } } } }, 401: errors(401, TOKEN_ERRORS) },
      },
      post: {
        tags: ["Profile"],
        summary: "Add or replace the profile photo: turned the right way up, cropped square to its middle, kept as WebP",
        description: "multipart/form-data, field `photo`: a JPG, PNG or WebP up to 10 MB (send iPhone HEIC photos as JPEG). Answers the profile, with `photo { url, updatedAt }`.",
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", required: ["photo"], properties: { photo: { type: "string", format: "binary" } } } } } },
        responses: {
          200: ok("The profile", { type: "object" }, { id: "…", name: "Mariam Al Thani", photo: { url: "/api/v1/profile/photo?v=…", updatedAt: "…" } }),
          400: errors(400, [["FILE_REQUIRED", "No `photo`"], ["FILE_TOO_LARGE", "Over 10 MB"], ["FILE_NOT_ALLOWED", "Not a picture we can read"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      delete: {
        tags: ["Profile"],
        summary: "Remove the profile photo (answers the profile, `photo: null`)",
        security: [{ bearerAuth: [] }],
        responses: { 200: ok("The profile", { type: "object" }, { id: "…", name: "Mariam Al Thani", photo: null }), 401: errors(401, TOKEN_ERRORS) },
      },
    },
    "/api/v1/areas": {
      get: {
        tags: ["Catalog"],
        summary: "The areas Cleany serves, for the map: names, the Qatar zones each covers, its outline (GeoJSON) with its box and middle",
        description:
          "No sign-in. `boundary`: a GeoJSON Polygon or MultiPolygon in [longitude, latitude], or null while Cleany's team hasn't set it (dashboard → Areas & hours); `bounds` " +
          "`{ south, west, north, east }` and `center { lat, lng }` from it. `zones`: Qatar's zone numbers in the area (an address's `zone`).",
        responses: {
          200: ok("The areas", { type: "object" }, {
            items: [
              {
                key: "al_sadd",
                name: "Al Sadd",
                nameEn: "Al Sadd",
                nameAr: "السد",
                zones: [38, 39],
                boundary: { type: "Polygon", coordinates: [[[51.48, 25.27], [51.51, 25.27], [51.51, 25.3], [51.48, 25.3], [51.48, 25.27]]] },
                bounds: { south: 25.27, west: 51.48, north: 25.3, east: 51.51 },
                center: { lat: 25.285, lng: 51.495 },
              },
            ],
          }),
        },
      },
    },
    "/api/v1/areas/lookup": {
      get: {
        tags: ["Catalog"],
        summary: "Which area a pin is in: the area whose outline holds it, or null (outside them all, or no outlines set yet)",
        parameters: [{ name: "lat", in: "query", required: true, schema: { type: "number" } }, { name: "lng", in: "query", required: true, schema: { type: "number" } }],
        responses: { 200: ok("The area", { type: "object" }, { area: { key: "al_sadd", name: "Al Sadd", nameEn: "Al Sadd", nameAr: "السد" } }) },
      },
    },
    "/api/v1/devices": {
      get: {
        tags: ["Devices"],
        summary: "List my devices",
        description:
          "The member's devices that can currently receive notifications, most recently seen first. The FCM token is never returned.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "Devices",
            { type: "array", items: { $ref: "#/components/schemas/Device" } },
            [deviceExample],
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/notifications": {
      get: {
        tags: ["Notifications"],
        summary: "The member's inbox",
        description:
          "Newest first, in the request's language. Every push notification is also saved here, so the app can show it later even if " +
          "the push was missed. `unreadCount` is for the badge, `unreadByGroup` for the filters' dots. `group`: bookings · offers " +
          "(Cleany's messages; `messages` works too) · support · shop.",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "page",
            in: "query",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "pageSize",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 50, default: 20 },
          },
          {
            name: "unreadOnly",
            in: "query",
            schema: { type: "boolean", default: false },
          },
          { name: "group", in: "query", description: "The bell's filter (`messages` is the same as offers)", schema: { type: "string", enum: ["bookings", "offers", "support", "shop", "messages"] } },
        ],
        responses: {
          200: ok(
            "Inbox page",
            {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: { $ref: "#/components/schemas/InboxItem" },
                },
                total: { type: "integer" },
                unreadCount: { type: "integer" },
                unreadByGroup: { type: "object", properties: { bookings: { type: "integer" }, offers: { type: "integer" }, support: { type: "integer" }, shop: { type: "integer" } } },
                page: { type: "integer" },
                pageSize: { type: "integer" },
                pages: { type: "integer" },
              },
            },
            {
              items: [inboxExample],
              total: 1,
              unreadCount: 1,
              unreadByGroup: { bookings: 1, offers: 0, support: 0, shop: 0 },
              page: 1,
              pageSize: 20,
              pages: 1,
            },
          ),
          400: errors(400, [VALIDATION]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/notifications/{id}/read": {
      post: {
        tags: ["Notifications"],
        summary: "Mark one notification read",
        description:
          "For example when the member opens it, or taps the push (its `data.notificationId`).",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          200: ok(
            "The notification, now read",
            { $ref: "#/components/schemas/InboxItem" },
            { ...inboxExample, read: true },
          ),
          400: errors(400, [
            ["NOTIFICATION_NOT_FOUND", "No such notification for this member"],
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/notifications/read-all": {
      post: {
        tags: ["Notifications"],
        summary: "Mark all notifications read",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "How many were marked",
            { type: "object", properties: { markedRead: { type: "integer" } } },
            { markedRead: 3 },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/phone": {
      post: {
        tags: ["Profile"],
        summary: "Add or change my mobile number: send a code",
        description:
          "Sends a 6-digit code (valid 3 minutes) to the NEW number by SMS. Nothing changes until it's confirmed " +
          "with `POST /profile/phone/verify`. A Qatar mobile (+974 and 8 digits starting with 3, 5, 6 or 7: `NOT_QATAR_MOBILE`); " +
          "it must not belong to another member, nor be the current one (`CONTACT_UNCHANGED`).",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["phone"],
            properties: { phone: { type: "string" } },
          },
          { phone: "+974 5512 3456" },
        ),
        responses: {
          200: ok("Code sent", CODE_SENT, {
            ...codeSentExample,
            channel: "sms",
          }),
          400: errors(400, [
            ["NOT_QATAR_MOBILE", "Not a Qatar mobile number (+974 and 8 digits starting with 3, 5, 6 or 7)"],
            ["PHONE_ALREADY_EXISTS", "Another member has it"],
            ["CONTACT_UNCHANGED", "It's already on the account"],
            VALIDATION,
            TOO_MANY,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/phone/verify": {
      post: {
        tags: ["Profile"],
        summary: "Confirm the new mobile number with its code",
        description:
          "The code sent to it; when right, it's saved on the account (verified) and the profile is returned.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["phone", "code"],
            properties: {
              phone: { type: "string" },
              code: { type: "string", pattern: "^\\d{6}$" },
            },
          },
          { phone: "+1 555 123 4567", code: "482913" },
        ),
        responses: {
          200: ok(
            "The updated profile",
            { $ref: "#/components/schemas/Profile" },
            profileExample,
          ),
          400: errors(400, [
            ["OTP_INVALID", "Wrong code (5 wrong tries erase it)"],
            ["OTP_EXPIRED", "The code's minute is up: request a new one"],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/email": {
      post: {
        tags: ["Profile"],
        summary: "Add or change my email: send a code",
        description:
          "Sends a 6-digit code (valid 3 minutes) to the NEW email. Nothing changes until it's confirmed " +
          "with `POST /profile/email/verify`. It must not belong to another member, nor be the current one (`CONTACT_UNCHANGED`).",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["email"],
            properties: { email: { type: "string" } },
          },
          { email: "mona.new@example.com" },
        ),
        responses: {
          200: ok("Code sent", CODE_SENT, {
            ...codeSentExample,
            channel: "email",
          }),
          400: errors(400, [
            ["EMAIL_ALREADY_EXISTS", "Another member has it"],
            ["CONTACT_UNCHANGED", "It's already on the account"],
            VALIDATION,
            TOO_MANY,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/email/verify": {
      post: {
        tags: ["Profile"],
        summary: "Confirm an email with its code: a new one (email + code), or the one given at sign-up (the code only)",
        description:
          "`{ email, code }`: the code sent to a NEW email (POST /profile/email, valid 3 minutes); when right, it's saved on the account (verified). " +
          "`{ code }`: the code in the confirmation email sent after signing up with a mobile number and an email (valid 24 hours; the email's " +
          "button does the same). Answers the profile (`emailVerified: true`).",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["code"],
            properties: {
              email: { type: "string" },
              code: { type: "string", pattern: "^\\d{6}$" },
            },
          },
          { email: "mona.new@example.com", code: "482913" },
        ),
        responses: {
          200: ok(
            "The updated profile",
            { $ref: "#/components/schemas/Profile" },
            profileExample,
          ),
          400: errors(400, [
            ["OTP_INVALID", "Wrong code (5 wrong tries erase it)"],
            ["OTP_EXPIRED", "The code's minute is up: request a new one"],
            ["NO_EMAIL", "`{ code }` only: there's no email on the account"],
            ["EMAIL_ALREADY_CONFIRMED", "`{ code }` only: it's confirmed already"],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/email/resend": {
      post: {
        tags: ["Profile"],
        summary: "Send the email confirmation again (Profile → Send email again)",
        description:
          "For the account's email that isn't confirmed yet (signed up with a mobile number and an email): a new email with the button and a " +
          "new code (24 hours; the earlier ones stop working). Asked again within a minute, nothing is sent and `resendAfterSeconds` says how long to wait.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok("Sent", { type: "object" }, { emailSent: true, destination: "mo***@example.com", expiresInSeconds: 86400, resendAfterSeconds: 60 }),
          400: errors(400, [["NO_EMAIL", "There's no email on the account: add one with POST /profile/email"], ["EMAIL_ALREADY_CONFIRMED", "It's confirmed already"], ["OTP_DELIVERY_FAILED", "The email couldn't be sent: try again"], TOO_MANY]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/auth/confirm-email": {
      get: {
        tags: ["Auth"],
        summary: "The confirmation email's button: confirms the email and shows a page (HTML, English and Arabic)",
        description: "Opened in a browser, not called by the app. 200: confirmed (a second click says so too); 400: expired (send it again from the app) or not valid.",
        parameters: [{ name: "token", in: "query", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "An HTML page: the email is confirmed", content: { "text/html": { schema: { type: "string" } } } }, 400: { description: "An HTML page: the link expired or isn't valid", content: { "text/html": { schema: { type: "string" } } } } },
      },
    },
    "/api/v1/profile": {
      patch: {
        tags: ["Profile"],
        summary: "Update the name",
        description:
          "Changes the name right away. A new or changed **mobile number** (e.g. Google sign-ups adding theirs) or **email** is " +
          "confirmed with a code first: `POST /profile/phone` → `POST /profile/phone/verify` (or `/profile/email` → `/profile/email/verify`). " +
          "Sending a different `phone` here answers `PHONE_CHANGE_NEEDS_CODE`.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            properties: {
              name: { type: "string", minLength: 2, maxLength: 100 },
              phone: {
                type: "string",
                description:
                  "7–15 digits; spaces, dashes, brackets and a leading + are fine",
              },
            },
          },
          { name: "Mona Saeed", phone: "+1 555 123 4567" },
        ),
        responses: {
          200: ok(
            "The updated profile",
            { $ref: "#/components/schemas/Profile" },
            profileExample,
          ),
          400: errors(400, [
            [
              "PHONE_CHANGE_NEEDS_CODE",
              "A new number is confirmed with a code: POST /profile/phone",
            ],
            VALIDATION,
            BAD_JSON,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      delete: {
        tags: ["Profile"],
        summary: "Delete my account",
        description:
          "Deletes the member's account (for the app's \"Delete account\" option). The status becomes `deleted`; nothing is erased: the " +
          "member can no longer sign in, every device is signed out and stops getting notifications, and the email / mobile " +
          "number can be used for a new account. Send `confirm: true`; accounts with a password must also send it (Google-only " +
          "accounts don't have one). Afterwards the app should delete its stored tokens and go to the sign-in screen.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["confirm"],
            properties: {
              confirm: { type: "boolean", enum: [true] },
              password: {
                type: "string",
                format: "password",
                description:
                  "Required when the profile has `hasPassword: true`",
              },
              reason: {
                type: "string",
                maxLength: 500,
                description: "Optional: why they're leaving",
              },
            },
          },
          {
            confirm: true,
            password: "Secret123!",
            reason: "I don't use it any more",
          },
        ),
        responses: {
          200: ok(
            "Account deleted",
            {
              type: "object",
              properties: { deleted: { type: "boolean", example: true } },
            },
            { deleted: true },
          ),
          400: errors(400, [
            ["PASSWORD_REQUIRED", "The account has a password: send it"],
            ["CURRENT_PASSWORD_INCORRECT", "Wrong password"],
            VALIDATION,
            BAD_JSON,
            TOO_MANY,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      get: {
        tags: ["Profile"],
        summary: "Get the signed-in member's profile",
        description:
          "The member's details and account flags, and `legalPending`: Terms / Privacy versions to accept before anything else.",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/AcceptLanguage" }],
        responses: {
          200: ok(
            "The member",
            { $ref: "#/components/schemas/Profile" },
            { ...profileExample, legalPending: [] },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/website/content": {
      get: {
        tags: ["Website"],
        summary: "The website's published content (cleany.qa)",
        description:
          "What the team published in the dashboard (Website -> Website content), only what differs from the approved design: " +
          "`texts` (en, ar: key -> text), `services` (service key -> en/ar title, text), and `contact`, `social`, `partners` (null: the design's). " +
          "The website lays it over its own content. No sign-in needed; works in maintenance mode too. Nothing published yet: empty changes, `publishedAt` null. `profiles`: true for a language whose company profile PDF can be downloaded (POST /website/leads, kind profile).",
        responses: {
          200: ok("The published changes", { type: "object" }, {
            changes: { texts: { en: { hero_l1: "Cleaner homes" }, ar: {} }, services: { c1: { en: { title: "Deep cleaning" } } }, contact: { phone: "+974 3133 3973", whatsapp: "97431333973", email: "info@cleany.qa" }, social: null, partners: null },
            publishedAt: "2026-11-14T10:00:00.000Z",
            profiles: { en: true, ar: false },
          }),
        },
      },
    },
    "/api/v1/website/leads": {
      post: {
        tags: ["Website"],
        summary: "A message from the website's contact form, or a company profile download",
        description:
          "Saved for the team (dashboard: Website -> Inquiries & leads), who get an email. `kind` inquiry needs a `message` (10 characters or more); `kind` profile answers the PDF's address in `downloadUrl` (the `lang` one, else the other). An email or a phone number is needed. `utm`, `referrer` and `page`: where the visitor came from. `website` is a hidden field: a bot fills it in. 5 in 10 minutes from one address.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["kind", "name"], properties: { kind: { type: "string", enum: ["inquiry", "profile"] }, name: { type: "string", maxLength: 100 }, email: { type: "string" }, phone: { type: "string" }, company: { type: "string" }, message: { type: "string", maxLength: 3000 }, lang: { type: "string", enum: ["en", "ar"] }, utm: { type: "object", properties: { source: { type: "string" }, medium: { type: "string" }, campaign: { type: "string" } } }, referrer: { type: "string" }, page: { type: "string" }, website: { type: "string" } } },
              example: { kind: "inquiry", name: "Aisha", email: "aisha@example.com", message: "A quote for our office, please.", lang: "en", utm: { source: "instagram", campaign: "summer" }, page: "/en/contact" },
            },
          },
        },
        responses: {
          200: ok("Saved", { type: "object" }, { id: "…", downloadUrl: null }),
          400: errors(400, [["VALIDATION_ERROR", "A field is missing or wrong"], ["PROFILE_NOT_AVAILABLE", "No company profile to download"], ["TOO_MANY_ATTEMPTS", "Too many from this address"]]),
        },
      },
    },
    "/api/v1/website/visits": {
      post: {
        tags: ["Website"],
        summary: "A page view on the website (counted without cookies)",
        description:
          "Sent by the website once per page (navigator.sendBeacon: the JSON body may come as text/plain). The visitor is a hash of the address, the browser and the day, so nothing kept identifies a person. Not counted: crawlers, the office's own connections, more than 120 a minute from one address (`counted` false).",
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["path"], properties: { path: { type: "string" }, lang: { type: "string", enum: ["en", "ar"] }, referrer: { type: "string" }, utm: { type: "object", properties: { source: { type: "string" }, campaign: { type: "string" } } } } }, example: { path: "/en/book", lang: "en", referrer: "https://www.instagram.com/", utm: { source: "instagram", campaign: "summer" } } } } },
        responses: { 200: ok("Counted or not", { type: "object" }, { counted: true }) },
      },
    },
    "/api/v1/legal/{kind}": {
      get: {
        tags: ["Legal"],
        summary: "The Terms of use or the Privacy policy",
        description:
          "The latest version, in the app's language, with `changes` (what changed in it; null when not written) and `url` " +
          "(the same page on the website: use it as the stores' privacy policy link). No sign-in needed; works in maintenance mode too.",
        parameters: [
          {
            name: "kind",
            in: "path",
            required: true,
            schema: { type: "string", enum: ["terms", "privacy"] },
          },
        ],
        responses: {
          200: ok(
            "The document (`data` is null on failure)",
            { $ref: "#/components/schemas/LegalDocument" },
            legalExample,
          ),
          400: errors(400, [
            [
              "LEGAL_NOT_FOUND",
              "Not terms / privacy, or nothing published yet",
            ],
          ]),
        },
      },
    },
    "/api/v1/legal/status": {
      get: {
        tags: ["Legal"],
        summary: "What the member still has to accept",
        description:
          "The same as the profile's `legalPending`. Empty: nothing to do. Otherwise show each one's `title` and `changes` (what " +
          "changed; null when not written), open the document (GET /legal/{kind} or `url`) and accept it.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "To accept",
            {
              type: "object",
              properties: {
                pending: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      kind: { type: "string" },
                      version: { type: "integer" },
                      title: { type: "string" },
                      changes: { type: "string", nullable: true },
                      url: { type: "string" },
                    },
                  },
                },
              },
            },
            { pending: [{ kind: "terms", version: 3, title: "Terms of use", changes: "We now explain how long we keep booking photos.", url: "https://cleany.qa/en/terms" }] },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/legal/accept": {
      post: {
        tags: ["Legal"],
        summary: "Accept a Terms of use / Privacy policy version",
        description:
          "Send the `version` that was shown. Recorded with the platform, app version and time (the dashboard shows it on the " +
          "member's page). Answers what's still pending.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["kind", "version"],
            properties: {
              kind: { type: "string", enum: ["terms", "privacy"] },
              version: { type: "integer", minimum: 1 },
            },
          },
          { kind: "terms", version: 3 },
        ),
        responses: {
          200: ok(
            "Accepted",
            {
              type: "object",
              properties: {
                pending: { type: "array", items: { type: "object" } },
              },
            },
            { pending: [] },
          ),
          400: errors(400, [
            [
              "LEGAL_VERSION_OUTDATED",
              "A newer version was published: load it again and accept that one",
            ],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
  },
};

// Every endpoint accepts the device headers (the app's interceptor sends them on all requests), and
// every endpoint except the app ones can answer APP_UPDATE_REQUIRED.
const DEVICE_HEADERS = ["XAppVersion", "XPlatform", "XDeviceId"].map(
  (name) => ({ $ref: `#/components/parameters/${name}` }),
);
const ACCEPT_LANGUAGE = { $ref: "#/components/parameters/AcceptLanguage" };
const UPDATE_REQUIRED: [string, string] = [
  "APP_UPDATE_REQUIRED",
  "This app version is below the minimum: show the update screen",
];
const MAINTENANCE: [string, string] = [
  "MAINTENANCE",
  "Maintenance mode is on: show `message` (the team's, in the app's language) and try again later",
];
const NO_MAINTENANCE = new Set([
  "/api/v1/app/version",
  "/api/v1/app/errors",
  "/api/v1/legal/{kind}",
]);

type Response = {
  description: string;
  content?: {
    "application/json": {
      examples?: Record<string, { value: { code: string; message: string } }>;
    };
  };
};
type Operation = { parameters?: object[]; responses: Record<string, Response> };

/** The [code, message] pairs an errors() response lists. */
const codesOf = (response?: Response): [string, string][] =>
  Object.values(response?.content?.["application/json"]?.examples ?? {}).map(
    ({ value }) => [value.code, value.message],
  );

// The booking routes take the signed-in customer's token or the website's private link (X-Booking-Token)
for (const [path, operations] of Object.entries(openApiSpec.paths)) {
  if (!path.startsWith("/api/v1/bookings/{id}")) continue;
  for (const operation of Object.values(operations) as { security?: object[] }[]) operation.security = [{ bearerAuth: [] }, { bookingToken: [] }];
}

// Every {name} in a path is declared as a path parameter (the ones an entry doesn't list itself)
for (const [path, operations] of Object.entries(openApiSpec.paths)) {
  const names = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  for (const operation of Object.values(operations) as { parameters?: { name?: string; in?: string }[] }[]) {
    const have = new Set((operation.parameters ?? []).filter((p) => p.in === "path").map((p) => p.name));
    const missing = names.filter((n) => !have.has(n)).map((name) => ({ name, in: "path", required: true, schema: { type: "string" } }));
    if (missing.length) operation.parameters = [...missing, ...(operation.parameters ?? [])];
  }
}

// Bodies and answers described by an example only get their fields' types from it (the request bodies checked with
// zod have their full schema above)
type Content = { schema?: { properties?: { data?: unknown } } & Record<string, unknown>; example?: unknown };
for (const operations of Object.values(openApiSpec.paths)) {
  for (const operation of Object.values(operations) as { requestBody?: { content?: Record<string, Content> }; responses?: Record<string, { content?: Record<string, Content> }> }[]) {
    const body = operation.requestBody?.content?.["application/json"];
    if (body?.schema && isBareObject(body.schema) && body.example && typeof body.example === "object") {
      const required = (body.schema as { required?: string[] }).required;
      body.schema = { ...fromExample(body.example), ...(required ? { required } : {}) };
    }
    for (const code of ["200", "201"]) {
      const content = operation.responses?.[code]?.content?.["application/json"];
      const data = content?.schema?.properties?.data;
      const example = (content?.example as { data?: unknown } | undefined)?.data;
      if (content?.schema?.properties && isBareObject(data) && example !== undefined) content.schema.properties.data = fromExample(example);
    }
  }
}

/** Opened in a browser (an email's button), not called by the app: no app headers, no version check, an HTML page */
const IN_BROWSER = new Set(["/api/v1/auth/confirm-email"]);

for (const [path, operations] of Object.entries(openApiSpec.paths)) {
  if (IN_BROWSER.has(path)) continue;
  for (const [method, operation] of Object.entries(operations) as [
    string,
    Operation,
  ][]) {
    const own = (operation.parameters ?? []).filter(
      (p) => (p as { $ref?: string }).$ref !== ACCEPT_LANGUAGE.$ref,
    );
    operation.parameters = [...own, ...DEVICE_HEADERS, ACCEPT_LANGUAGE];
    const codes = [
      ...codesOf(operation.responses[400]),
      ...(path.startsWith("/api/v1/app/") || path.startsWith("/api/v1/legal/{")
        ? []
        : [UPDATE_REQUIRED]),
      ...(NO_MAINTENANCE.has(path) ? [] : [MAINTENANCE]),
    ];
    if (!codes.length) continue;
    if (method === "get") {
      // GET failures come back as HTTP 200 with success: false (documented on the 200 response)
      delete operation.responses[400];
      operation.responses[200].description +=
        `\n\n**On failure:** HTTP 200 with \`{ "success": false, "data": <empty>, "message", "code" }\`. Codes:\n\n` +
        codes.map(([code, message]) => `- \`${code}\` — ${message}`).join("\n");
    } else {
      operation.responses[400] = errors(400, codes);
    }
  }
}
