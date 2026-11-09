import { z } from "zod";
import { audit } from "@/lib/audit";
import { CSV_MAX_ROWS, csvResponse } from "@/lib/csv";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { isUuid, likePattern, optionalQuery, queryWithDefault } from "@/utils/validation";

// Feedback (dashboard, Feedback & Support -> Feedback): one-way feedback members send from the app (an
// issue report, an improvement idea, general feedback). No reply: the team reads it and marks it
// reviewed. With where it came from (platform, app version, phone, language). Support tickets, which
// get answers, are modules/support/tickets.

const permission = "feedback.manage";
export const TYPES = ["issue", "improvement", "general"] as const;

const listQuery = z.object({
  // new: not reviewed yet | reviewed | all
  view: queryWithDefault(z.enum(["new", "reviewed", "all"]), "new"),
  type: optionalQuery(z.enum(TYPES)),
  platform: optionalQuery(z.enum(["android", "ios"])),
  search: optionalQuery(z.string().trim().max(100)),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(100), 20),
  format: optionalQuery(z.enum(["json", "csv"])),
});
const reviewBody = z.object({ reviewed: z.boolean() });
const reviewManyBody = z.object({ ids: z.array(z.string().uuid()).min(1).max(100), reviewed: z.boolean().default(true) });

interface Row {
  id: string;
  type: string;
  message: string;
  member_id: string;
  member_name: string;
  member_email: string | null;
  platform: string | null;
  app_version: string | null;
  device_model: string | null;
  locale: string | null;
  reviewed_at: Date | null;
  reviewer_name: string | null;
  created_at: Date;
}

const SELECT = `
  SELECT f.id, f.type, f.message, f.member_id, m.name AS member_name, m.email AS member_email, f.platform, f.app_version,
         f.device_model, f.locale, f.reviewed_at, u.name AS reviewer_name, f.created_at
  FROM app_feedback f JOIN members m ON m.id = f.member_id LEFT JOIN users u ON u.id = f.reviewed_by`;

const present = (r: Row) => ({
  id: r.id,
  type: r.type,
  message: r.message,
  member: { id: r.member_id, name: r.member_name, email: r.member_email },
  platform: r.platform,
  appVersion: r.app_version,
  deviceModel: r.device_model,
  locale: r.locale,
  reviewed: !!r.reviewed_at,
  reviewedAt: r.reviewed_at?.toISOString() ?? null,
  reviewedBy: r.reviewer_name,
  createdAt: r.created_at.toISOString(),
});

/** The same filters as the list, every row (up to CSV_MAX_ROWS), as a CSV download */
async function exportCsv(q: z.infer<typeof listQuery>) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (q.type) where.push(`f.type = $${values.push(q.type)}`);
  if (q.platform) where.push(`f.platform = $${values.push(q.platform)}`);
  if (q.search) {
    const i = values.push(likePattern(q.search));
    where.push(`(f.message ILIKE $${i} OR m.name ILIKE $${i} OR m.email ILIKE $${i} OR m.phone ILIKE $${i})`);
  }
  if (q.view === "new") where.push("f.reviewed_at IS NULL");
  if (q.view === "reviewed") where.push("f.reviewed_at IS NOT NULL");
  const rows = await queryRows<Row>(`${SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY f.created_at DESC LIMIT ${CSV_MAX_ROWS}`, values);
  return csvResponse(`feedback-${new Date().toISOString().slice(0, 10)}`, ["Received", "Kind", "Message", "Member", "Email", "Platform", "App version", "Phone", "Language", "Reviewed by", "Reviewed"], rows.map((r) => [
    r.created_at,
    r.type,
    r.message,
    r.member_name,
    r.member_email,
    r.platform,
    r.app_version,
    r.device_model,
    r.locale,
    r.reviewer_name,
    r.reviewed_at,
  ]));
}

async function list(q: z.infer<typeof listQuery>) {
  const values: unknown[] = [];
  const where: string[] = [];
  const add = (sql: string, v: unknown) => {
    values.push(v);
    where.push(sql.replaceAll("?", `$${values.length}`));
  };
  if (q.type) add("f.type = ?", q.type);
  if (q.platform) add("f.platform = ?", q.platform);
  if (q.search) add("(f.message ILIKE ? OR m.name ILIKE ? OR m.email ILIKE ? OR m.phone ILIKE ?)", likePattern(q.search));
  // The counts follow the filters, not the view (so each view's tab shows its number)
  const filtered = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const view = q.view === "new" ? "f.reviewed_at IS NULL" : q.view === "reviewed" ? "f.reviewed_at IS NOT NULL" : "";
  const whereSql = view ? (filtered ? `${filtered} AND ${view}` : `WHERE ${view}`) : filtered;
  const [rows, counts] = await Promise.all([
    queryRows<Row>(`${SELECT} ${whereSql} ORDER BY f.created_at DESC, f.id LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`, values),
    queryOne<{ all: number; new: number; reviewed: number; issue: number; improvement: number; general: number }>(
      `SELECT count(*)::int AS all, count(*) FILTER (WHERE f.reviewed_at IS NULL)::int AS new, count(*) FILTER (WHERE f.reviewed_at IS NOT NULL)::int AS reviewed,
              count(*) FILTER (WHERE f.type = 'issue')::int AS issue, count(*) FILTER (WHERE f.type = 'improvement')::int AS improvement,
              count(*) FILTER (WHERE f.type = 'general')::int AS general
       FROM app_feedback f JOIN members m ON m.id = f.member_id ${filtered}`,
      values,
    ),
  ]);
  const c = counts ?? { all: 0, new: 0, reviewed: 0, issue: 0, improvement: 0, general: 0 };
  const total = q.view === "new" ? c.new : q.view === "reviewed" ? c.reviewed : c.all;
  return {
    items: rows.map(present),
    total,
    page: q.page,
    pageSize: q.pageSize,
    counts: { all: c.all, new: c.new, reviewed: c.reviewed, byType: { issue: c.issue, improvement: c.improvement, general: c.general } },
  };
}

const setReviewed = (ids: string[], reviewed: boolean, adminId: string) =>
  queryRows<{ id: string }>(
    reviewed
      ? `UPDATE app_feedback SET reviewed_at = now(), reviewed_by = $2 WHERE id = ANY($1::uuid[]) AND reviewed_at IS NULL RETURNING id`
      : `UPDATE app_feedback SET reviewed_at = NULL, reviewed_by = NULL WHERE id = ANY($1::uuid[]) RETURNING id`,
    reviewed ? [ids, adminId] : [ids],
  );

// GET /api/v1/feedback?view=new|reviewed|all&type=issue|improvement|general&platform=android|ios&search&page&pageSize
//   -> { items, total, page, pageSize, counts: { all, new, reviewed, byType } }   newest first
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    return q.format === "csv" ? exportCsv(q) : ok(await list(q));
  },
  { permission },
);

// PATCH /api/v1/feedback/:id { reviewed } -> the feedback
export const reviewRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, reviewBody);
    const exists = isUuid(params.id) ? await queryOne(`SELECT 1 FROM app_feedback WHERE id = $1`, [params.id]) : null;
    if (!exists) throw new AppError("FEEDBACK_NOT_FOUND", "This feedback wasn't found");
    await setReviewed([params.id], body.reviewed, user.id);
    await audit(req, user.id, { action: body.reviewed ? "feedback.review" : "feedback.unreview", entityType: "feedback", entityId: params.id });
    return ok(present((await queryOne<Row>(`${SELECT} WHERE f.id = $1`, [params.id]))!));
  },
  { permission },
);

// POST /api/v1/feedback/review { ids, reviewed? (default true) } -> { updated }   (mark several at once)
export const reviewManyRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, reviewManyBody);
    const updated = (await setReviewed(body.ids, body.reviewed, user.id)).length;
    await audit(req, user.id, { action: body.reviewed ? "feedback.review" : "feedback.unreview", entityType: "feedback", summary: `${updated} at once` });
    return ok({ updated });
  },
  { permission },
);
