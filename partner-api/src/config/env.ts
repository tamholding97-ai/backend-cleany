import { z } from "zod";
import { APP_NAME } from "./brand";

// Every setting of the Companies API, checked on the first request (see .env.example).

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
const trueFalse = z.preprocess(
  blankToUndefined,
  z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
);

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_SSL: trueFalse,
  // Database connections this API keeps open at most (PostgreSQL's limit is shared by the three APIs)
  DB_POOL_MAX: z.preprocess(blankToUndefined, z.coerce.number().int().min(2).max(100).default(10)),
  // Signs company logins' tokens: 32+ random characters, NOT the other APIs' secrets
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_MINUTES: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(24 * 60).default(15)),
  REFRESH_TOKEN_DAYS: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(365).default(30)),
  // Outgoing email: the sign-up codes, password links and invitations
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(65535).default(587)),
  SMTP_SECURE: trueFalse,
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().trim().default(`${APP_NAME.en} <noreply@example.com>`),
  // Development and tests only: every email is also posted here as JSON ({ to, subject, text })
  MAIL_CATCHER_URL: z.preprocess(blankToUndefined, z.string().url().optional()),
  // The companies' dashboard's address, for the links in emails (password reset, invitations)
  PARTNER_DASHBOARD_URL: z.preprocess(blankToUndefined, z.string().trim().url().default("http://localhost:3032/partner")),
  // Browser origins allowed to call this API: the companies' dashboard (e.g. https://cleany.qa)
  CORS_ORIGINS: z.string().optional(),
  // Public address of uploaded pictures (the same value as the Dashboard API's MEDIA_BASE_URL)
  MEDIA_BASE_URL: z.preprocess(blankToUndefined, z.string().trim().url().default("http://localhost:4030/media")),
  // Swagger UI / OpenAPI spec
  API_DOCS: onOff(process.env.NODE_ENV === "production" ? "off" : "on"),
  // How long answers that are the same for every company are kept in memory (0: off, for the tests)
  CACHE_SECONDS: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(3600).default(30)),
  // A request slower than this is recorded in Error logs (category slow_request); 0 = off
  SLOW_REQUEST_MS: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(60_000).default(1000)),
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
