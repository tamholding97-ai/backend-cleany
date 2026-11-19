import { versionStatus } from "@/lib/app-version";
import { ok } from "@/lib/response";
import { publicRoute } from "@/middleware/route";

// GET /api/v1/app/version  (public) - the Team app calls it at start with X-Platform + X-App-Version:
// { platform, version, minVersion, latestVersion, updateRequired, updateAvailable, storeUrl, message, maintenance }
// Set by the super admin in the dashboard (Super Admin -> App versions -> Team app). Companies keep working
// through the customer app's maintenance, so `maintenance.on` is always false here.
export const versionRoute = publicRoute(
  async ({ client, locale }) => {
    const status = await versionStatus(client.platform ?? "android", client.appVersion, locale);
    return ok({ ...status, maintenance: { on: false, message: null, until: null } });
  },
  { skipVersionCheck: true, empty: null },
);
