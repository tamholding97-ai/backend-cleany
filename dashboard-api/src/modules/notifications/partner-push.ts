import { WALLET_NOTICE_KINDS } from "@cleany/rules/partners";
import { db, queryRows } from "@/lib/db";
import { isPushConfigured, sendPush } from "@/lib/fcm";

// Push for the Team app (B1, 16 November 2026): each new company notice goes to the installs of the company's active
// logins (company_user_devices), each employee's notice to their own installs (staff_devices), in the install's
// language, with `noticeId` and `kind` in the data so a tapped push opens (and marks read) that notice. The wallet's
// notices stay in the dashboard (the Team app doesn't show them: P27). Run every minute by the job "partner-push";
// a failed one is tried again (3 times, within 6 hours). Never throws for one notice.

type Source = "company" | "staff";

interface NoticeRow {
  id: string;
  owner: string;
  kind: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  data: Record<string, unknown> | null;
}

interface DeviceRow {
  id: string;
  owner: string;
  fcm_token: string;
  locale: string | null;
}

const TABLES: Record<Source, { notices: string; owner: string; devices: string; unread: string }> = {
  company: {
    notices: "company_notices",
    owner: "company_id",
    // Every active login of the company, with a push token
    devices: `SELECT d.id, u.company_id AS owner, d.fcm_token, d.locale FROM company_user_devices d JOIN company_users u ON u.id = d.company_user_id
               WHERE u.company_id = ANY($1::uuid[]) AND u.status = 'active' AND d.is_active AND d.fcm_token IS NOT NULL`,
    unread: `SELECT company_id AS owner, count(*)::int AS n FROM company_notices WHERE company_id = ANY($1::uuid[]) AND read_at IS NULL AND NOT (kind = ANY($2::text[])) GROUP BY company_id`,
  },
  staff: {
    notices: "staff_notices",
    owner: "staff_id",
    // The employee's own installs, while their Team app sign-in is on
    devices: `SELECT d.id, d.staff_id AS owner, d.fcm_token, d.locale FROM staff_devices d JOIN company_staff s ON s.id = d.staff_id
               WHERE d.staff_id = ANY($1::uuid[]) AND s.status = 'active' AND s.login_enabled AND d.is_active AND d.fcm_token IS NOT NULL`,
    unread: `SELECT staff_id AS owner, count(*)::int AS n FROM staff_notices WHERE staff_id = ANY($1::uuid[]) AND read_at IS NULL AND $2::text[] IS NOT NULL GROUP BY staff_id`,
  },
};

/** The push's data (strings only): the notice's own keys, its id and kind */
function pushData(n: NoticeRow): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(n.data ?? {})) if (v !== null && v !== undefined && typeof v !== "object") out[k] = String(v);
  return { ...out, noticeId: n.id, kind: n.kind, source: "team_app" };
}

async function pushFrom(source: Source) {
  const t = TABLES[source];
  // The wallet's notices aren't for the Team app: marked skipped, never sent
  if (source === "company") await db.query(`UPDATE company_notices SET push_status = 'skipped' WHERE push_status IS NULL AND kind = ANY($1::text[])`, [WALLET_NOTICE_KINDS]);
  const notices = await queryRows<NoticeRow>(
    `SELECT id, ${t.owner} AS owner, kind, title_en, title_ar, body_en, body_ar, data FROM ${t.notices}
      WHERE created_at > now() - interval '6 hours' AND push_attempts < 3 AND (push_status IS NULL OR push_status = 'failed')
      ORDER BY created_at LIMIT 300`,
  );
  const summary = { notices: notices.length, sent: 0, failed: 0, noDevice: 0 };
  if (!notices.length) return summary;
  const owners = [...new Set(notices.map((n) => n.owner))];
  const configured = isPushConfigured();
  const [devices, unread] = await Promise.all([queryRows<DeviceRow>(t.devices, [owners]), queryRows<{ owner: string; n: number }>(t.unread, [owners, WALLET_NOTICE_KINDS])]);
  const badge = new Map(unread.map((u) => [u.owner, u.n]));
  for (const n of notices) {
    const mine = devices.filter((d) => d.owner === n.owner);
    let status: string;
    if (!mine.length) status = "no_device";
    else if (!configured) status = "not_configured";
    else {
      let sent = 0;
      let failed = 0;
      await Promise.all(
        mine.map(async (d) => {
          const ar = d.locale === "ar";
          const r = await sendPush(d.fcm_token, { title: ar ? n.title_ar : n.title_en, body: ar ? n.body_ar : n.body_en, data: pushData(n), badge: badge.get(n.owner) });
          if (r.outcome === "sent") return void sent++;
          failed++;
          // A dead token stops there (the app registers a new one)
          if (r.outcome === "invalid_token") await db.query(`UPDATE ${source === "company" ? "company_user_devices" : "staff_devices"} SET is_active = false WHERE id = $1`, [d.id]);
          else console.warn(`[push] ${source} notice ${n.id} to device ${d.id}: ${r.error}`);
        }),
      );
      status = sent === 0 ? "failed" : failed > 0 ? "partial" : "sent";
    }
    if (status === "sent" || status === "partial") summary.sent++;
    else if (status === "failed") summary.failed++;
    else summary.noDevice++;
    await db.query(`UPDATE ${t.notices} SET push_status = $2, push_attempts = push_attempts + 1 WHERE id = $1`, [n.id, status]);
  }
  return summary;
}

/** The job "partner-push": the new company and employee notices to their installs */
export async function pushTeamAppNotices() {
  return { company: await pushFrom("company"), staff: await pushFrom("staff") };
}
