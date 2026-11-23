import { z } from "zod";
import { APP_NAME, SMS_SENDER } from "./brand";

// `KEY=` in a .env file means "use the default"
const blankToUndefined = (v: unknown) => (v === "" ? undefined : v);
const onOff = (fallback: "on" | "off") =>
  z.preprocess(
    blankToUndefined,
    z
      .enum(["on", "off"])
      .default(fallback)
      .transform((v) => v === "on"),
  );

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_SSL: z.preprocess(
    blankToUndefined,
    z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
  ),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  // Cleany Mart step 4: the live service (realtime/, Socket.IO). LIVE_SECRET is the same in the three APIs and the
  // service (none: no live updates, the apps ask every few seconds); LIVE_URL is where the apps connect (this API's
  // public address when nginx sends /socket.io/ to the service; none: http://localhost:4330)
  LIVE_SECRET: z.preprocess(blankToUndefined, z.string().min(32, "LIVE_SECRET must be at least 32 characters").optional()),
  LIVE_URL: z.preprocess(blankToUndefined, z.string().url().optional()),
  ACCESS_TOKEN_MINUTES: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(24 * 60).default(15)),
  REFRESH_TOKEN_DAYS: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(365).default(7)),
  // Google sign-in
  GOOGLE_CLIENT_IDS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  GOOGLE_JWKS_URL: z.preprocess(blankToUndefined, z.string().url().default("https://www.googleapis.com/oauth2/v3/certs")),
  // Sign in with Apple: the iOS app's bundle ID, and the Services ID for web / Android, comma-separated
  APPLE_CLIENT_IDS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  APPLE_JWKS_URL: z.preprocess(blankToUndefined, z.string().url().default("https://appleid.apple.com/auth/keys")),
  // Outgoing email
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(65535).default(587)),
  SMTP_SECURE: z.preprocess(
    blankToUndefined,
    z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
  ),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().trim().default(`${APP_NAME.en} <noreply@cleany.qa>`),
  // One-time codes by SMS: "twilio" sends through Twilio (TWILIO_*); "webhook" posts { to, message }
  // to SMS_WEBHOOK_URL; "log" (development only) writes them to the server log. Empty = log in
  // development, SMS unavailable in production.
  SMS_PROVIDER: z.preprocess(blankToUndefined, z.enum(["brevo", "twilio", "webhook", "log"]).optional()),
  // Until an SMS gateway is connected: every code by phone is this one (6 digits, e.g. 123456) and no SMS is sent.
  // Only while SMS_PROVIDER is empty; anyone who knows it can sign in with any number, so remove it at go-live.
  SMS_FIXED_CODE: z.preprocess(blankToUndefined, z.string().regex(/^\d{6}$/).optional()),
  // Brevo transactional SMS (SMS_PROVIDER=brevo): the API key (secret) and the sender name shown on
  // the phone (up to 11 letters / digits; it may need registering for Qatar). BREVO_API_URL only for tests.
  BREVO_API_KEY: z.preprocess(blankToUndefined, z.string().optional()),
  BREVO_SMS_SENDER: z.preprocess(blankToUndefined, z.string().trim().regex(/^[A-Za-z0-9 ]{1,11}$|^\+?\d{1,15}$/, "Up to 11 letters / digits").default(SMS_SENDER)),
  BREVO_API_URL: z.preprocess(blankToUndefined, z.string().url().default("https://api.brevo.com")),
  SMS_WEBHOOK_URL: z.preprocess(blankToUndefined, z.string().url().optional()),
  SMS_WEBHOOK_TOKEN: z.preprocess(blankToUndefined, z.string().optional()),
  // Twilio: Account SID + Auth Token (Console -> Account info), and who the SMS comes from: a
  // Messaging Service SID ("MG…", recommended) or a sender (Twilio number "+1…" or an approved
  // alphanumeric sender ID such as "ProjectBase").
  TWILIO_ACCOUNT_SID: z.preprocess(blankToUndefined, z.string().regex(/^AC[0-9a-fA-F]{32}$/, "Starts with AC").optional()),
  TWILIO_AUTH_TOKEN: z.preprocess(blankToUndefined, z.string().optional()),
  TWILIO_MESSAGING_SERVICE_SID: z.preprocess(blankToUndefined, z.string().regex(/^MG[0-9a-fA-F]{32}$/, "Starts with MG").optional()),
  TWILIO_FROM: z.preprocess(blankToUndefined, z.string().trim().optional()),
  // Only changed by the tests (a stand-in for Twilio)
  TWILIO_API_URL: z.preprocess(blankToUndefined, z.string().url().default("https://api.twilio.com")),
  // Two-factor authentication: key that encrypts members' authenticator secrets (AES-256-GCM),
  // 32 bytes as Base64 or 64 hex characters. Required in production for 2FA; keep it backed up.
  TWO_FACTOR_ENCRYPTION_KEY: z.preprocess(blankToUndefined, z.string().optional()),
  // Numbers saved without a country code ("55123344") are sent with this one
  SMS_DEFAULT_COUNTRY_CODE: z.preprocess(blankToUndefined, z.string().regex(/^\+\d{1,4}$/).default("+974")),
  // App versions per platform: below MIN the API answers APP_UPDATE_REQUIRED; below LATEST the
  // app is told an update is available (GET /api/v1/app/version). Empty = no check.
  MIN_APP_VERSION_ANDROID: z.preprocess(blankToUndefined, z.string().regex(/^\d+(\.\d+)*$/).optional()),
  MIN_APP_VERSION_IOS: z.preprocess(blankToUndefined, z.string().regex(/^\d+(\.\d+)*$/).optional()),
  LATEST_APP_VERSION_ANDROID: z.preprocess(blankToUndefined, z.string().regex(/^\d+(\.\d+)*$/).optional()),
  LATEST_APP_VERSION_IOS: z.preprocess(blankToUndefined, z.string().regex(/^\d+(\.\d+)*$/).optional()),
  STORE_URL_ANDROID: z.preprocess(blankToUndefined, z.string().url().optional()),
  STORE_URL_IOS: z.preprocess(blankToUndefined, z.string().url().optional()),
  // Public address of the uploaded pictures (the same value as the Dashboard API's MEDIA_BASE_URL)
  MEDIA_BASE_URL: z.preprocess(blankToUndefined, z.string().trim().url().default("http://localhost:4030/media")),
  // Where uploaded files are kept: the same folder as the Dashboard API's UPLOADS_DIR (members' photos are
  // saved there and served at MEDIA_BASE_URL). Default: uploads/ at the repo root.
  UPLOADS_DIR: z.preprocess(blankToUndefined, z.string().trim().optional()),
  // Private files (support requests' photos): the same folder as the Dashboard API's PRIVATE_UPLOADS_DIR, never served
  // publicly. Default: uploads-private/ at the repo root.
  PRIVATE_UPLOADS_DIR: z.preprocess(blankToUndefined, z.string().trim().optional()),
  // The API's public address (e.g. https://api.example.com), for links in emails. Empty: taken from the request.
  PUBLIC_API_URL: z.preprocess(blankToUndefined, z.string().trim().url().optional()),
  // The dashboard's address (the company's email about a new order links to it)
  DASHBOARD_URL: z.preprocess(blankToUndefined, z.string().trim().url().default("http://localhost:3030")),
  // Swagger UI / OpenAPI spec
  API_DOCS: onOff(process.env.NODE_ENV === "production" ? "off" : "on"),
  // How long answers shared by every member are kept in memory (lib/cache); dashboard changes show in
  // the app within it. 0: off (end-to-end tests).
  CACHE_SECONDS: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(3600).default(30)),
  // Database connections this API keeps open at most (PostgreSQL's limit is shared by both APIs)
  DB_POOL_MAX: z.preprocess(blankToUndefined, z.coerce.number().int().min(2).max(100).default(10)),
  // A request slower than this is recorded in Error logs (category slow_request); 0 = off
  SLOW_REQUEST_MS: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(60_000).default(1000)),
  // Cleany Mart's card payments (delivery 8): off (the default: "Pay online" is refused) · test (the stand-in payment
  // page with Pay and Fail buttons, for test servers only: on a production build it also needs PAYMENTS_TEST_SERVER=yes,
  // so the live server can't take fake payments). The gateway Cleany chooses comes as its own value.
  PAYMENTS: z.preprocess(blankToUndefined, z.enum(["off", "test"]).default("off")),
  PAYMENTS_TEST_SERVER: z.preprocess(blankToUndefined, z.enum(["yes", "no"]).default("no")),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

// Parsed lazily so `next build` works without secrets; the first request fails loudly if they're missing.
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${problems}`);
  }
  cached = parsed.data;
  return cached;
}
