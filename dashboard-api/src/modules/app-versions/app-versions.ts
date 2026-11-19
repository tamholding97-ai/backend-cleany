import { z } from "zod";
import { SUPER_ADMIN_ROLE } from "@/config/constants";
import { queryOne, queryRows, withTransaction } from "@/lib/db";
import { audit } from "@/lib/audit";
import { AppError, Errors } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";

// App versions (dashboard, Super Admin -> App versions): per app (the customer app, the Team app for partner
// companies) and platform, the minimum version (older apps
// must update), the latest version (older apps may update), the store link and an optional note. Set
// when a new version is out in the App Store / Play Store; the customer app reads them from the App API's
// GET /app/version, the Team app from the Companies API's (within 30 seconds). Super admin only: a wrong minimum locks everyone out. Each save
// is kept (app_version_changes). With it, which app versions members' phones run, so the super admin
// sees who a new minimum would stop (members' phones; for the Team app, the companies' logins).

const PLATFORMS = ["android", "ios"] as const;
type Platform = (typeof PLATFORMS)[number];
const APPS = ["customer", "partner"] as const;
type App = (typeof APPS)[number];

/** ?app=customer (default) | partner */
function appOf(req: Request): App {
  const app = new URL(req.url).searchParams.get("app") ?? "customer";
  if (!APPS.includes(app as App)) throw new AppError("VALIDATION_ERROR", "app: customer or partner");
  return app as App;
}

const superAdminOnly = (user: AuthUser) => {
  if (user.role_key !== SUPER_ADMIN_ROLE) throw Errors.permissionDenied();
};

const version = z
  .string()
  .trim()
  .regex(/^\d{1,4}(\.\d{1,4}){0,3}$/, "Use numbers and dots, like 2.4.1")
  .nullable();
const text = z.string().trim().max(300).nullable();
const saveBody = z
  .object({
    minVersion: version,
    latestVersion: version,
    storeUrl: z
      .string()
      .trim()
      .max(500)
      .url()
      .refine((u) => u.startsWith("https://"), "The store link starts with https://")
      .nullable(),
    messageEn: text,
    messageAr: text,
  })
  .transform((b) => ({
    ...b,
    minVersion: b.minVersion || null,
    latestVersion: b.latestVersion || null,
    storeUrl: b.storeUrl || null,
    messageEn: b.messageEn || null,
    messageAr: b.messageAr || null,
  }));

/** -1 / 0 / 1 like a sort comparator ("2.10" is after "2.9"). */
function compareVersions(a: string, b: string) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

interface SettingRow {
  platform: Platform;
  min_version: string | null;
  latest_version: string | null;
  store_url: string | null;
  message_en: string | null;
  message_ar: string | null;
  updated_at: Date | null;
  updated_by_name: string | null;
}

async function overview(app: App) {
  const [settings, usage, history] = await Promise.all([
    queryRows<SettingRow>(
      `SELECT v.platform, v.min_version, v.latest_version, v.store_url, v.message_en, v.message_ar, v.updated_at, u.name AS updated_by_name
       FROM app_versions v LEFT JOIN users u ON u.id = v.updated_by WHERE v.app = $1 ORDER BY v.platform`,
      [app],
    ),
    // Phones that used the app in the last 90 days, by app version (the Team app: `members` are logins)
    queryRows<{ platform: Platform; version: string | null; devices: number; members: number; last_seen: Date }>(
      app === "customer"
        ? `SELECT platform, app_version AS version, count(*)::int AS devices, count(DISTINCT member_id)::int AS members, max(last_seen_at) AS last_seen
           FROM member_devices WHERE last_seen_at > now() - interval '90 days'
           GROUP BY platform, app_version`
        : `SELECT platform, app_version AS version, count(*)::int AS devices, count(DISTINCT company_user_id)::int AS members, max(last_seen_at) AS last_seen
           FROM company_user_devices WHERE last_seen_at > now() - interval '90 days'
           GROUP BY platform, app_version`,
    ),
    queryRows<{ id: string; platform: Platform; min_version: string | null; latest_version: string | null; store_url: string | null; changed_at: Date; changed_by_name: string | null }>(
      `SELECT c.id, c.platform, c.min_version, c.latest_version, c.store_url, c.changed_at, u.name AS changed_by_name
       FROM app_version_changes c LEFT JOIN users u ON u.id = c.changed_by WHERE c.app = $1 ORDER BY c.changed_at DESC LIMIT 30`,
      [app],
    ),
  ]);
  const byVersion = (a: { version: string | null }, b: { version: string | null }) =>
    a.version && b.version ? compareVersions(b.version, a.version) : a.version ? -1 : b.version ? 1 : 0;
  return {
    app,
    platforms: PLATFORMS.map((platform) => {
      const s = settings.find((r) => r.platform === platform);
      return {
        platform,
        /** false: never saved here, so the App API's server settings apply (the Team app: no check) */
        saved: Boolean(s?.updated_at),
        minVersion: s?.min_version ?? null,
        latestVersion: s?.latest_version ?? null,
        storeUrl: s?.store_url ?? null,
        messageEn: s?.message_en ?? null,
        messageAr: s?.message_ar ?? null,
        updatedAt: s?.updated_at?.toISOString() ?? null,
        updatedBy: s?.updated_by_name ?? null,
        /** Newest version first; `version: null` = an app that didn't say */
        usage: usage
          .filter((u) => u.platform === platform)
          .sort(byVersion)
          .map((u) => ({ version: u.version, devices: u.devices, members: u.members, lastSeen: u.last_seen.toISOString() })),
      };
    }),
    history: history.map((h) => ({
      id: h.id,
      platform: h.platform,
      minVersion: h.min_version,
      latestVersion: h.latest_version,
      storeUrl: h.store_url,
      changedAt: h.changed_at.toISOString(),
      changedBy: h.changed_by_name,
    })),
  };
}

// GET /api/v1/app-versions?app=customer|partner -> { app, platforms: [{ platform, saved, minVersion, latestVersion, storeUrl, messageEn, messageAr, updatedAt, updatedBy, usage }], history }
export const overviewRoute = route(async ({ req, user }) => {
  superAdminOnly(user);
  return ok(await overview(appOf(req)));
});

// PUT /api/v1/app-versions/:platform?app=customer|partner { minVersion, latestVersion, storeUrl, messageEn, messageAr } -> the overview
export const saveRoute = route<{ platform: string }>(async ({ req, params, user }) => {
  superAdminOnly(user);
  if (!PLATFORMS.includes(params.platform as Platform)) throw new AppError("VALIDATION_ERROR", "Platform is android or ios");
  const app = appOf(req);
  const b = await parseBody(req, saveBody);
  if (b.minVersion && b.latestVersion && compareVersions(b.minVersion, b.latestVersion) > 0) {
    throw new AppError("VALIDATION_ERROR", "The minimum version can't be newer than the latest version");
  }
  await withTransaction(async (tx) => {
    const values = [params.platform, b.minVersion, b.latestVersion, b.storeUrl, b.messageEn, b.messageAr, user.id, app];
    await queryOne(
      `UPDATE app_versions SET min_version = $2, latest_version = $3, store_url = $4, message_en = $5, message_ar = $6, updated_by = $7, updated_at = now()
       WHERE platform = $1 AND app = $8`,
      values,
      tx,
    );
    await queryOne(
      `INSERT INTO app_version_changes (platform, min_version, latest_version, store_url, message_en, message_ar, changed_by, app) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      values,
      tx,
    );
  });
  await audit(req, user.id, {
    action: "appVersions.update",
    entityType: "app_versions",
    entityId: `${app}:${params.platform}`,
    summary: `${app === "partner" ? "Team app" : "Customer app"} ${params.platform}: latest ${b.latestVersion ?? "—"}, minimum ${b.minVersion ?? "—"}`,
  });
  return ok(await overview(app));
});
