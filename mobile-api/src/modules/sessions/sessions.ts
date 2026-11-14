import { queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { route } from "@/middleware/route";
import { revokeFamily, revokeMemberSessions } from "@/modules/auth/auth.repository";
import { deactivateMemberDevices } from "@/modules/devices/devices.repository";

// The member's signed-in devices (Profile → Security): each sign-in still on (a session family with a live refresh
// token), with the device's name, platform, model and app version, when it signed in and was last seen, and which one
// is this one. Signing one out (or all the others) stops it at once: its tokens and its push notifications.

interface Row {
  family_id: string;
  device_name: string | null;
  device_id: string | null;
  platform: string | null;
  app_version: string | null;
  device_model: string | null;
  last_seen_at: Date | null;
  signed_in_at: Date;
}

async function listSessions(memberId: string, current: string) {
  const rows = await queryRows<Row>(
    `SELECT DISTINCT ON (s.family_id) s.family_id, s.device_name, s.device_id, s.platform, s.app_version, s.device_model, s.last_seen_at,
            (SELECT min(x.created_at) FROM member_sessions x WHERE x.family_id = s.family_id) AS signed_in_at
       FROM member_sessions s
      WHERE s.member_id = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
      ORDER BY s.family_id, s.created_at DESC`,
    [memberId],
  );
  const items = rows.map((r) => ({
    id: r.family_id,
    deviceName: r.device_name,
    platform: r.platform,
    model: r.device_model,
    appVersion: r.app_version,
    signedInAt: r.signed_in_at.toISOString(),
    lastSeenAt: (r.last_seen_at ?? r.signed_in_at).toISOString(),
    current: r.family_id === current,
  }));
  // This device first, then the most recently seen
  return items.sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt.localeCompare(a.lastSeenAt));
}

// GET /api/v1/sessions (signed in) -> { items: [{ id, deviceName, platform, model, appVersion, signedInAt, lastSeenAt, current }] }
export const listRoute = route(async ({ member }) => ok({ items: await listSessions(member.id, member.sessionFamily) }), { empty: { items: [] } });

// DELETE /api/v1/sessions/:id (signed in) -> { items } (that device is signed out: its tokens stop and so do its push
// notifications; this device's own id signs this one out) · SESSION_NOT_FOUND
export const removeRoute = route<{ id: string }>(async ({ params, member }) => {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) throw new AppError("SESSION_NOT_FOUND", "This device isn't signed in");
  await withTransaction(async (tx) => {
    const { rows } = await tx.query<{ device_id: string | null }>(
      `SELECT device_id FROM member_sessions WHERE family_id = $1 AND member_id = $2 AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1`,
      [params.id, member.id],
    );
    if (!rows[0]) throw new AppError("SESSION_NOT_FOUND", "This device isn't signed in");
    await revokeFamily(params.id, "signed_out", tx);
    if (rows[0].device_id) await deactivateMemberDevices(member.id, "signed_out", tx, { deviceId: rows[0].device_id });
  });
  return ok({ items: params.id === member.sessionFamily ? [] : await listSessions(member.id, member.sessionFamily) });
});

// POST /api/v1/sessions/sign-out-others (signed in) -> { items: [this device], signedOut } (every other device signed out)
export const signOutOthersRoute = route(async ({ member }) => {
  const signedOut = await withTransaction(async (tx) => {
    const { rows } = await tx.query<{ family_id: string; device_id: string | null }>(
      `SELECT DISTINCT family_id, device_id FROM member_sessions
        WHERE member_id = $1 AND family_id <> $2 AND revoked_at IS NULL AND expires_at > now()`,
      [member.id, member.sessionFamily],
    );
    await revokeMemberSessions(member.id, "signed_out", tx, member.sessionFamily);
    const mine = (await tx.query<{ device_id: string | null }>(`SELECT device_id FROM member_sessions WHERE family_id = $1 AND device_id IS NOT NULL LIMIT 1`, [member.sessionFamily])).rows[0]
      ?.device_id;
    await deactivateMemberDevices(member.id, "signed_out", tx, { exceptDeviceId: mine ?? null });
    return new Set(rows.map((r) => r.family_id)).size;
  });
  return ok({ items: await listSessions(member.id, member.sessionFamily), signedOut });
});

