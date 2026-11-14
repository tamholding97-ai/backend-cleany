import { versionStatus } from "@/lib/app-version";
import { maintenance } from "@/lib/request-checks";
import { logError } from "@/lib/error-log";
import { Errors } from "@/lib/errors";
import { hitRateLimit } from "@/lib/rate-limit";
import { created, ok } from "@/lib/response";
import { authenticate } from "@/middleware/auth.middleware";
import { parseBody, publicRoute, route } from "@/middleware/route";
import { reportActivity, reportUsage } from "./app.service";
import { reportActivityBody, reportErrorBody, reportUsageBody } from "./app.validation";

// GET /api/v1/app/version  (public) - call at app start with X-Platform + X-App-Version:
// { updateRequired, updateAvailable, minVersion, latestVersion, storeUrl, message, apiVersion, maintenance: { on, message, until } }
// (set by the super admin in the dashboard: Super Admin -> App versions, and Settings -> maintenance). It answers during
// maintenance too, so the app can show its maintenance screen at start.
export const version = publicRoute(
  async ({ client, locale }) => {
    const [status, m] = await Promise.all([versionStatus(client.platform ?? "android", client.appVersion, locale), maintenance()]);
    return ok({ ...status, maintenance: { on: m.enabled, message: m.enabled ? (m.message[locale] ?? m.message.en ?? null) : null, until: m.enabled && m.until ? m.until.toISOString() : null } });
  },
  { skipVersionCheck: true, skipMaintenance: true, empty: null },
);

// POST /api/v1/app/errors  (public; the member is attached when a valid access token is sent)
// The app reports a crash or error; it's stored in api_error_logs with the device and app version.
export const reportError = publicRoute(
  async ({ req, client, ip }) => {
    if (hitRateLimit(`app-errors:${client.deviceId ?? ip}`, 60, 10 * 60_000)) throw Errors.tooManyAttempts();
    const body = await parseBody(req, reportErrorBody);
    const memberId = await authenticate(req).then((m) => m.id).catch(() => null);
    await logError({
      source: "mobile_app",
      category: body.level === "crash" ? "client_crash" : "client_error",
      severity: body.level === "crash" ? "critical" : "error",
      code: body.code,
      message: body.message,
      stack: body.stack,
      req,
      memberId,
      client,
      ip,
      context: { ...(body.context ?? {}), ...(body.screen ? { screen: body.screen } : {}) },
    });
    return created({ received: true });
  },
  { skipVersionCheck: true, skipMaintenance: true },
);

// POST /api/v1/app/usage  (signed in) { sessionId, startedAt, durationSeconds }
// Time spent in the app, shown in the dashboard's Members list. Send while the app is open (every
// minute or so) and when it goes to the background; the same sessionId only ever grows.
export const usage = route(
  async ({ req, member, client }) => ok(await reportUsage(member, await parseBody(req, reportUsageBody), client)),
  { skipVersionCheck: true },
);

// POST /api/v1/app/activity  (signed in)  { type: "screen", screen } | { type: "event", name, targetId?, detail? }
// -> { recorded }. Call when the member opens a category or a screen.
export const activity = route(async ({ req, member, client }) => ok(await reportActivity(member, await parseBody(req, reportActivityBody), client)));
