import { z } from "zod";
import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { queryWithDefault } from "@/utils/validation";
import { getMember } from "./members.service";

// The member page in the dashboard: the member, how much of each section there is, and each section
// (tab) one page at a time, newest first. A project adds its own sections to SECTIONS (and a count).

const pick = (en: string | null, ar: string | null, locale: Locale) => (locale === "ar" ? ar || en : en) ?? null;
const d = (v: unknown) => (v instanceof Date ? v.toISOString() : ((v as string | null) ?? null));

// GET /api/v1/members/:id/profile -> { member, notificationsOff, legal, counts }
export const profile = route<{ id: string }>(
  async ({ params, locale }) => {
    const member = await getMember(params.id);
    const id = member.id;
    const [counts, off, legal] = await Promise.all([
      queryOne<Record<string, number>>(
        `SELECT
           (SELECT count(*)::int FROM member_sign_ins WHERE member_id = $1) AS "signIns",
           (SELECT count(*)::int FROM member_devices WHERE member_id = $1) AS "devices",
           (SELECT count(*)::int FROM member_app_sessions WHERE member_id = $1) AS "sessions",
           (SELECT count(*)::int FROM notifications WHERE member_id = $1) AS "notifications",
           (SELECT count(*)::int FROM notifications WHERE member_id = $1 AND read_at IS NULL) AS "unreadNotifications",
           (SELECT count(*)::int FROM app_feedback WHERE member_id = $1) AS "feedback",
           (SELECT count(*)::int FROM member_usage_events WHERE member_id = $1) AS "activity",
           (SELECT count(*)::int FROM legal_acceptances WHERE member_id = $1) AS "legal"`,
        [id],
      ),
      queryRows<{ type_key: string; name_en: string; name_ar: string }>(
        `SELECT s.type_key, t.name_en, t.name_ar FROM member_notification_settings s JOIN notification_types t ON t.key = s.type_key
         WHERE s.member_id = $1 AND NOT s.enabled ORDER BY t.sort_order`,
        [id],
      ),
      // The latest Terms / Privacy and whether the member accepted them
      queryRows<{ kind: string; version: number; accepted: number | null; accepted_at: Date | null }>(
        `SELECT d.kind, d.version, a.version AS accepted, a.accepted_at
         FROM (SELECT DISTINCT ON (kind) kind, version FROM legal_documents WHERE kind IN ('terms', 'privacy') ORDER BY kind, version DESC) d
         LEFT JOIN LATERAL (SELECT version, accepted_at FROM legal_acceptances x WHERE x.member_id = $1 AND x.kind = d.kind ORDER BY version DESC LIMIT 1) a ON true`,
        [id],
      ),
    ]);
    return ok({
      member,
      /** Notification types the member turned off in the app */
      notificationsOff: off.map((t) => ({ key: t.type_key, name: pick(t.name_en, t.name_ar, locale) })),
      /** Terms / Privacy: the latest version, the one they accepted (null: never) and when */
      legal: legal.map((l) => ({ kind: l.kind, latestVersion: l.version, acceptedVersion: l.accepted, acceptedAt: d(l.accepted_at), upToDate: l.accepted === l.version })),
      /** Rows in each section (tab) */
      counts: counts ?? {},
    });
  },
  { permission: "members.view" },
);

// ---------------------------------------------------------------- sections (tabs)

type Row = Record<string, unknown>;
interface Section {
  select: string;
  /** FROM … WHERE … ($1 = the member) */
  from: string;
  order: string;
  present: (row: Row, locale: Locale) => Record<string, unknown>;
}

const SECTIONS: Record<string, Section> = {
  signIns: {
    select: `id, method, success, failure_code, platform, device_model, os_version, app_version, ip, created_at`,
    from: `member_sign_ins WHERE member_id = $1`,
    order: `created_at DESC`,
    present: (r) => ({ id: r.id, method: r.method, success: r.success, failureCode: r.failure_code, platform: r.platform, device: r.device_model, osVersion: r.os_version, appVersion: r.app_version, ip: r.ip, at: d(r.created_at) }),
  },
  devices: {
    select: `id, platform, os_version, app_version, locale, fcm_token IS NOT NULL AS push, is_active, inactive_reason, last_seen_at, created_at`,
    from: `member_devices WHERE member_id = $1`,
    order: `last_seen_at DESC`,
    present: (r) => ({ id: r.id, platform: r.platform, osVersion: r.os_version, appVersion: r.app_version, locale: r.locale, push: r.push, isActive: r.is_active, inactiveReason: r.inactive_reason, lastSeenAt: d(r.last_seen_at), at: d(r.created_at) }),
  },
  sessions: {
    select: `id, platform, app_version, started_at, duration_seconds`,
    from: `member_app_sessions WHERE member_id = $1`,
    order: `started_at DESC`,
    present: (r) => ({ id: r.id, platform: r.platform, appVersion: r.app_version, startedAt: d(r.started_at), durationSeconds: r.duration_seconds }),
  },
  notifications: {
    select: `id, kind, title_en, title_ar, push_status, email_status, read_at, created_at`,
    from: `notifications WHERE member_id = $1`,
    order: `created_at DESC`,
    present: (r, locale) => ({ id: r.id, kind: r.kind, title: pick(r.title_en as string, r.title_ar as string, locale), push: r.push_status, email: r.email_status, readAt: d(r.read_at), at: d(r.created_at) }),
  },
  feedback: {
    select: `id, type, message, platform, app_version, reviewed_at, created_at`,
    from: `app_feedback WHERE member_id = $1`,
    order: `created_at DESC`,
    present: (r) => ({ id: r.id, type: r.type, message: r.message, platform: r.platform, appVersion: r.app_version, reviewed: Boolean(r.reviewed_at), at: d(r.created_at) }),
  },
  activity: {
    select: `id, kind, screen, detail, platform, app_version, occurred_at`,
    from: `member_usage_events WHERE member_id = $1`,
    order: `occurred_at DESC`,
    present: (r) => ({ id: String(r.id), kind: r.kind, screen: r.screen, detail: r.detail, platform: r.platform, appVersion: r.app_version, at: d(r.occurred_at) }),
  },
  legal: {
    select: `id, kind, version, platform, app_version, accepted_at`,
    from: `legal_acceptances WHERE member_id = $1`,
    order: `accepted_at DESC`,
    present: (r) => ({ id: r.id, kind: r.kind, version: r.version, platform: r.platform, appVersion: r.app_version, at: d(r.accepted_at) }),
  },
};
export const MEMBER_SECTIONS = Object.keys(SECTIONS);

const pageQuery = z.object({
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(100), 10),
});

// GET /api/v1/members/:id/history/:section?page&pageSize -> { section, items, total, page, pageSize, hasMore }
export const history = route<{ id: string; section: string }>(
  async ({ req, params, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const def = SECTIONS[params.section];
    if (!def) throw new AppError("SECTION_NOT_FOUND", `Unknown section. One of: ${MEMBER_SECTIONS.join(", ")}`);
    const member = await getMember(params.id);
    const [rows, total] = await Promise.all([
      queryRows<Row>(`SELECT ${def.select} FROM ${def.from} ORDER BY ${def.order} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, [member.id]),
      queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM ${def.from}`, [member.id]),
    ]);
    const n = total?.n ?? 0;
    return ok({ section: params.section, items: rows.map((r) => def.present(r, locale)), total: n, page, pageSize, hasMore: page * pageSize < n });
  },
  { permission: "members.view" },
);
