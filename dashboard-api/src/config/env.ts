import { z } from "zod";
import { APP_NAME } from "./brand";

// `KEY=` in a .env file means "use the default"
const blankToUndefined = (v: unknown) => (v === "" ? undefined : v);

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_SSL: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  // Cleany Mart step 4: the live service (realtime/, Socket.IO). LIVE_SECRET is the same in the three APIs and the
  // service (none: no live updates, the apps ask every few seconds); LIVE_URL is where the apps connect (this API's
  // public address when nginx sends /socket.io/ to the service; none: http://localhost:4330)
  LIVE_SECRET: z.preprocess(blankToUndefined, z.string().min(32, "LIVE_SECRET must be at least 32 characters").optional()),
  LIVE_URL: z.preprocess(blankToUndefined, z.string().url().optional()),
  JWT_EXPIRES_MINUTES: z.coerce.number().int().min(5).max(7 * 24 * 60).default(480),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3030")
    .transform((v) =>
      v
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  // Outgoing email (invites, password resets, notification copies). Leave SMTP_HOST empty to skip sending.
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
  // Background jobs (modules/jobs), run inside this API process. "off" on every instance but one
  // if you run several (they also take turns through a database lock, so "on" everywhere is safe)
  JOBS: z.preprocess(
    blankToUndefined,
    z
      .enum(["on", "off"])
      .default("on")
      .transform((v) => v === "on"),
  ),
  // Swagger UI at /api/docs and the spec at /api/openapi.json: on outside production unless set
  API_DOCS: z.preprocess(
    blankToUndefined,
    z
      .enum(["on", "off"])
      .default(process.env.NODE_ENV === "production" ? "off" : "on")
      .transform((v) => v === "on"),
  ),
  // Two-step verification secrets are encrypted with this key (32 bytes, Base64 or 64 hex characters).
  // Required in production; losing it turns off every admin's two-step verification.
  TWO_FACTOR_ENCRYPTION_KEY: z.preprocess(blankToUndefined, z.string().optional()),
  // Delete what members opened in the app and their app sessions after this many days (0 = keep all)
  ACTIVITY_RETENTION_DAYS: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(3650).default(0)),
  // Delete error logs after this many days (0 = keep all)
  ERROR_LOG_RETENTION_DAYS: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(3650).default(90)),
  // Database connections this API keeps open at most (PostgreSQL's limit is shared by both APIs and the jobs)
  DB_POOL_MAX: z.preprocess(blankToUndefined, z.coerce.number().int().min(2).max(100).default(10)),
  // A request slower than this is recorded in Error logs (category slow_request); 0 = off
  SLOW_REQUEST_MS: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(60_000).default(1000)),
  // Cleany Mart's card payments (delivery 8): off (the default: "Pay online" is refused) · test (the stand-in payment
  // page with Pay and Fail buttons, for test servers only: on a production build it also needs PAYMENTS_TEST_SERVER=yes,
  // so the live server can't take fake payments). The gateway Cleany chooses comes as its own value.
  PAYMENTS: z.preprocess(blankToUndefined, z.enum(["off", "test"]).default("off")),
  PAYMENTS_TEST_SERVER: z.preprocess(blankToUndefined, z.enum(["yes", "no"]).default("no")),
  // Push notifications (Firebase Cloud Messaging): the service-account key, as a file path or its JSON
  FIREBASE_SERVICE_ACCOUNT_FILE: z.preprocess(blankToUndefined, z.string().optional()),
  FIREBASE_SERVICE_ACCOUNT_JSON: z.preprocess(blankToUndefined, z.string().optional()),
  FCM_API_BASE: z.preprocess(blankToUndefined, z.string().url().default("https://fcm.googleapis.com")),
  // Optional: the Android notification channel the app creates for its notifications (its own sound /
  // importance). Empty = Firebase's default channel.
  FCM_ANDROID_CHANNEL_ID: z.preprocess(blankToUndefined, z.string().trim().max(100).optional()),
  // The dashboard's address, for links in emails (password reset). Defaults to the first CORS origin.
  DASHBOARD_URL: z.preprocess(blankToUndefined, z.string().trim().url().optional()),
  // The website's address (e.g. https://cleany.qa): before Cleany approves a company it has no login, so the
  // emails about its application open its partner page there (/{lang}/partner)
  WEBSITE_URL: z.preprocess(blankToUndefined, z.string().trim().url().default("http://localhost:3031")),
  // Optional link to the mobile app, included in welcome emails
  MEMBER_APP_URL: z.string().trim().url().optional().or(z.literal("")),
  // Uploaded files (pictures). "local" = the server's disk, in
  // UPLOADS_DIR (outside the code folder; default: uploads/ at the repo root). MEDIA_BASE_URL is the
  // public address of that folder (nginx serves /media/ in production; this API serves it too).
  STORAGE_DRIVER: z.preprocess(blankToUndefined, z.enum(["local"]).default("local")),
  UPLOADS_DIR: z.preprocess(blankToUndefined, z.string().trim().optional()),
  MEDIA_BASE_URL: z.preprocess(blankToUndefined, z.string().trim().url().default("http://localhost:4030/media")),
  // Companies' private files (documents, signatures, transfer slips): outside the public folder, read only through
  // the APIs (default: uploads-private/ at the repo root). The Companies API needs the same folder.
  PRIVATE_UPLOADS_DIR: z.preprocess(blankToUndefined, z.string().trim().optional()),
  // The browser that prints PDFs (signed agreements): Chrome, Chromium or Edge. Empty = found in the usual places
  // (on the server: apt install chromium).
  PDF_BROWSER: z.preprocess(blankToUndefined, z.string().trim().optional()),
  // Development and tests only: every email is also posted here as JSON ({ to, subject, text })
  MAIL_CATCHER_URL: z.preprocess(blankToUndefined, z.string().url().optional()),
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
