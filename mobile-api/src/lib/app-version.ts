import type { Locale } from "@/config/constants";
import { env } from "@/config/env";
import type { ClientInfo } from "./client-info";
import { queryRows } from "./db";
import { AppError } from "./errors";

// App versions: X-App-Version from the app, compared with the minimum and latest per platform.
// Below the minimum, the API answers APP_UPDATE_REQUIRED so an old app shows "please update"
// instead of breaking on a changed API. The super admin sets them in the dashboard (app_versions, app 'customer');
// a platform never saved there uses the server settings (MIN_APP_VERSION_*, LATEST_APP_VERSION_*,
// STORE_URL_*). Read once every 30 seconds (every request checks the version), so a change in the
// dashboard reaches the apps within half a minute.

type Platform = "android" | "ios";
interface Policy {
  min: string | null;
  latest: string | null;
  storeUrl: string | null;
  message: Record<Locale, string | null>;
}
interface Row {
  platform: Platform;
  min_version: string | null;
  latest_version: string | null;
  store_url: string | null;
  message_en: string | null;
  message_ar: string | null;
  updated_at: Date | null;
}

const CACHE_MS = 30_000;
let cache: { at: number; policies: Record<Platform, Policy> } | null = null;

function fromSettings(platform: Platform): Policy {
  const e = env();
  const message = { en: null, ar: null };
  return platform === "ios"
    ? { min: e.MIN_APP_VERSION_IOS ?? null, latest: e.LATEST_APP_VERSION_IOS ?? null, storeUrl: e.STORE_URL_IOS ?? null, message }
    : { min: e.MIN_APP_VERSION_ANDROID ?? null, latest: e.LATEST_APP_VERSION_ANDROID ?? null, storeUrl: e.STORE_URL_ANDROID ?? null, message };
}

async function policies(): Promise<Record<Platform, Policy>> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.policies;
  const result = { android: fromSettings("android"), ios: fromSettings("ios") };
  try {
    const rows = await queryRows<Row>(`SELECT platform, min_version, latest_version, store_url, message_en, message_ar, updated_at FROM app_versions WHERE app = 'customer'`);
    for (const r of rows) {
      if (!r.updated_at) continue;
      result[r.platform] = { min: r.min_version, latest: r.latest_version, storeUrl: r.store_url, message: { en: r.message_en, ar: r.message_ar } };
    }
  } catch (error) {
    // The database unreachable: the server settings, and try again on the next request
    console.error("[app-version] couldn't read app_versions:", (error as Error).message);
    return result;
  }
  cache = { at: Date.now(), policies: result };
  return result;
}

/** "2.4.1", "2.4.1+45", "2.4.1-beta" -> [2, 4, 1] */
function parts(version: string) {
  return version.split(/[+-]/)[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
}

/** -1 / 0 / 1 like a sort comparator. */
export function compareVersions(a: string, b: string) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export async function versionPolicy(platform: Platform) {
  return (await policies())[platform];
}

/** What the app should do about its version (GET /app/version). */
export async function versionStatus(platform: Platform, version: string | null, locale: Locale = "en") {
  const policy = await versionPolicy(platform);
  return {
    platform,
    version,
    apiVersion: "v1",
    minVersion: policy.min,
    latestVersion: policy.latest,
    updateRequired: Boolean(version && policy.min && compareVersions(version, policy.min) < 0),
    updateAvailable: Boolean(version && policy.latest && compareVersions(version, policy.latest) < 0),
    storeUrl: policy.storeUrl,
    /** The super admin's note with the update, in the app's language (null: none) */
    message: policy.message[locale] ?? policy.message.en ?? null,
  };
}

/** Throws APP_UPDATE_REQUIRED when the app (X-App-Version + X-Platform) is older than the minimum. */
export async function assertSupportedApp(client: ClientInfo) {
  if (!client.appVersion || !client.platform) return;
  const status = await versionStatus(client.platform, client.appVersion);
  if (status.updateRequired) {
    throw new AppError("APP_UPDATE_REQUIRED", "A new version of the app is required. Please update to continue.", 400, {
      storeUrl: status.storeUrl,
      minVersion: status.minVersion,
      latestVersion: status.latestVersion,
    });
  }
}
