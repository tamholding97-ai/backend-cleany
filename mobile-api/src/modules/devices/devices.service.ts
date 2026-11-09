import { withTransaction } from "@/lib/db";
import { requireDevice, type ClientInfo } from "@/lib/client-info";
import { toIso } from "@/utils/validation";
import type { AuthMember } from "@/modules/auth/auth.types";
import { listActiveDevices, upsertDevice } from "./devices.repository";
import type { Device, DeviceRow } from "./devices.types";
import type { RegisterDeviceBody } from "./devices.validation";

const present = (row: DeviceRow, client: ClientInfo): Device => ({
  id: row.id,
  deviceId: row.device_id,
  platform: row.platform,
  locale: row.locale,
  appVersion: row.app_version,
  pushEnabled: row.has_fcm_token,
  current: row.device_id === client.deviceId,
  lastSeenAt: toIso(row.last_seen_at),
  registeredAt: toIso(row.created_at),
});

/**
 * Registers (or updates) this device's FCM token for the signed-in member. The member comes from
 * the access token; device id, platform and versions from the X-* headers.
 */
export async function registerDevice(member: AuthMember, client: ClientInfo, body: RegisterDeviceBody) {
  const { deviceId, platform } = requireDevice(client);
  const row = await withTransaction((tx) =>
    upsertDevice(
      { memberId: member.id, deviceId, platform, locale: client.locale, appVersion: client.appVersion, fcmToken: body.fcmToken },
      tx,
    ),
  );
  return { device: present(row, client), created: Boolean(row.inserted) };
}

export async function listMyDevices(member: AuthMember, client: ClientInfo) {
  return (await listActiveDevices(member.id)).map((row) => present(row, client));
}
