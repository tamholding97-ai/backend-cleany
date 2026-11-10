import { z } from "zod";
import { SERVICE_WAITING, type ServiceText } from "@cleany/rules/catalog";
import { audit } from "@/lib/audit";
import { queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { presentAttachment } from "@/modules/attachments/attachments.service";
import type { AttachmentRow } from "@/modules/attachments/attachments.repository";
import { SERVICE_COLUMNS, photosOf, presentService, type CompanyServiceRow } from "./company-services";

// Partners -> Services to review: a partner's new service, or a new name, description or photo on a live one,
// waits here for the team. Prices and switching a service on or off never wait (they go live at once). Each
// decision tells the company (its bell, company_notices). A new photo waits as an attachment (company_service /
// photo_pending); approving puts it in the place of the current one.

interface ReviewRow extends CompanyServiceRow {
  company_ref: string;
  company_name_en: string;
  company_name_ar: string;
  category_name_en: string;
  category_name_ar: string;
  type_name_en: string;
  type_name_ar: string;
  type_description_en: string;
  type_description_ar: string;
  category_balance: string | null;
}

const REVIEW_SELECT = `
  SELECT ${SERVICE_COLUMNS},
         co.ref AS company_ref, co.name_en AS company_name_en, co.name_ar AS company_name_ar,
         c.name_en AS category_name_en, c.name_ar AS category_name_ar,
         t.name_en AS type_name_en, t.name_ar AS type_name_ar, t.description_en AS type_description_en, t.description_ar AS type_description_ar,
         w.balance AS category_balance
  FROM company_services s
  JOIN companies co ON co.id = s.company_id
  JOIN service_categories c ON c.key = s.category_key
  JOIN service_types t ON t.key = s.type_key
  LEFT JOIN company_wallets w ON w.company_id = s.company_id AND w.category_key = s.category_key`;

/** Waiting: a new service not decided yet, or a live one's new text or photo */
const WAITING = `s.deleted_at IS NULL AND co.deleted_at IS NULL AND co.kind = 'partner' AND ${SERVICE_WAITING}`;

/** New photos waiting for the team, by service */
async function pendingPhotosOf(ids: string[], q?: Queryable) {
  if (!ids.length) return new Map<string, ReturnType<typeof presentAttachment>>();
  const rows = await queryRows<AttachmentRow>(
    `SELECT id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants, sort_order, status, created_at
       FROM attachments WHERE owner_type = 'company_service' AND purpose = 'photo_pending' AND status = 'active' AND owner_id = ANY($1::uuid[])`,
    [ids],
    q,
  );
  return new Map(rows.map((r) => [r.owner_id, presentAttachment(r)]));
}

const kindOf = (r: CompanyServiceRow) => (r.review_status === "pending" ? "new" : "changes");

function presentReview(r: ReviewRow, photo: ReturnType<typeof presentService>["photo"], pendingPhoto: ReturnType<typeof presentAttachment> | null) {
  return {
    id: r.id,
    /** new: the whole service waits · changes: a live service's new name, description or photo waits */
    kind: kindOf(r),
    /** A new photo waiting (customers see `service.photo` until it is approved) */
    pendingPhoto,
    submittedAt: r.submitted_at?.toISOString() ?? null,
    company: { id: r.company_id, ref: r.company_ref, nameEn: r.company_name_en, nameAr: r.company_name_ar },
    category: { key: r.category_key, nameEn: r.category_name_en, nameAr: r.category_name_ar },
    /** The catalogue service it is offered as */
    type: { key: r.type_key, nameEn: r.type_name_en, nameAr: r.type_name_ar, descriptionEn: r.type_description_en, descriptionAr: r.type_description_ar },
    service: presentService(r, photo),
    /** Whether the company's wallet for the category holds money (its services show only then) */
    categoryOpen: Number(r.category_balance ?? 0) > 0,
  };
}

async function counts(q?: Queryable) {
  const row = await queryOne<{ new: number; changes: number }>(
    `SELECT count(*) FILTER (WHERE s.review_status = 'pending')::int AS new,
            count(*) FILTER (WHERE s.review_status <> 'pending')::int AS changes
     FROM company_services s JOIN companies co ON co.id = s.company_id WHERE ${WAITING}`,
    [],
    q,
  );
  return { waiting: (row?.new ?? 0) + (row?.changes ?? 0), new: row?.new ?? 0, changes: row?.changes ?? 0 };
}

// GET /api/v1/service-reviews -> { reviews: [...] (oldest first), counts: { waiting, new, changes } }
export const listRoute = route(
  async () => {
    const rows = await queryRows<ReviewRow>(`${REVIEW_SELECT} WHERE ${WAITING} ORDER BY s.submitted_at NULLS FIRST, s.created_at`);
    const photo = await photosOf(rows.map((r) => r.id));
    const pending = await pendingPhotosOf(rows.map((r) => r.id));
    return ok({ reviews: rows.map((r) => presentReview(r, photo(r.id), pending.get(r.id) ?? null)), counts: await counts() });
  },
  { permission: "companies.view" },
);

const decisionBody = z.object({
  /** The submittedAt the reviewer saw: if the company changed the service since, REVIEW_CHANGED */
  submittedAt: z.string().datetime({ offset: true }).nullable().optional(),
});
const rejectBody = decisionBody.extend({ note: z.string().trim().min(1, "Tell the company why").max(500) });

type Decision = "approve" | "reject";

/** What the company reads in its bell */
function notice(decision: Decision, kind: "new" | "changes", r: ReviewRow, note: string | null, text: ServiceText) {
  const name = { en: text.nameEn, ar: text.nameAr || text.nameEn };
  const category = { en: r.category_name_en, ar: r.category_name_ar || r.category_name_en };
  if (decision === "approve" && kind === "new") {
    return {
      kind: "service_approved",
      title_en: "Service approved",
      title_ar: "تمت الموافقة على الخدمة",
      body_en: `${name.en} · ${category.en}. Customers can book it while the category's wallet has money.`,
      body_ar: `${name.ar} · ${category.ar}. يمكن للعملاء حجزها ما دام في محفظة الفئة رصيد.`,
    };
  }
  if (decision === "approve") {
    return {
      kind: "service_change_approved",
      title_en: "Service changes approved",
      title_ar: "تمت الموافقة على تعديلات الخدمة",
      body_en: `${name.en} · ${category.en}: customers now see your changes.`,
      body_ar: `${name.ar} · ${category.ar}: يرى العملاء الآن تعديلاتك.`,
    };
  }
  if (kind === "new") {
    return {
      kind: "service_rejected",
      title_en: "Service not approved",
      title_ar: "لم تتم الموافقة على الخدمة",
      body_en: `${name.en} · ${category.en}: ${note}`,
      body_ar: `${name.ar} · ${category.ar}: ${note}`,
    };
  }
  return {
    kind: "service_change_rejected",
    title_en: "Service changes not approved",
    title_ar: "لم تتم الموافقة على تعديلات الخدمة",
    body_en: `${name.en} · ${category.en}: ${note} Customers still see the current version.`,
    body_ar: `${name.ar} · ${category.ar}: ${note} تبقى النسخة الحالية ظاهرة للعملاء.`,
  };
}

async function decide(id: string, decision: Decision, input: { submittedAt?: string | null; note?: string }, userId: string) {
  if (!z.string().uuid().safeParse(id).success) throw new AppError("SERVICE_NOT_FOUND", "This service doesn't exist");
  return withTransaction(async (tx) => {
    const r = await queryOne<ReviewRow>(`${REVIEW_SELECT} WHERE s.id = $1 FOR UPDATE OF s`, [id], tx);
    if (!r) throw new AppError("SERVICE_NOT_FOUND", "This service doesn't exist");
    const pendingPhoto = (await pendingPhotosOf([r.id], tx)).get(r.id) ?? null;
    if (!(r.review_status === "pending" || r.pending_changes || pendingPhoto)) throw new AppError("NOTHING_TO_REVIEW", "This service has nothing waiting: someone may have decided it already");
    if (input.submittedAt !== undefined && input.submittedAt !== null && r.submitted_at && new Date(input.submittedAt).getTime() !== r.submitted_at.getTime()) {
      throw new AppError("REVIEW_CHANGED", "The company changed this service since you opened it: look at it again");
    }
    const kind = kindOf(r);
    const note = input.note ?? null;
    let row: CompanyServiceRow | null;
    if (kind === "new") {
      row = await queryOne<CompanyServiceRow>(
        `UPDATE company_services s SET review_status = $2, review_note = $3, pending_changes = NULL, reviewed_by = $4, reviewed_at = now()
         WHERE s.id = $1 RETURNING ${SERVICE_COLUMNS}`,
        [id, decision === "approve" ? "approved" : "rejected", note, userId],
        tx,
      );
    } else if (decision === "approve") {
      const c = r.pending_changes ?? {};
      row = await queryOne<CompanyServiceRow>(
        `UPDATE company_services s
            SET name_en = COALESCE($2, name_en), name_ar = COALESCE($3, name_ar),
                description_en = COALESCE($4, description_en), description_ar = COALESCE($5, description_ar),
                pending_changes = NULL, review_note = NULL, reviewed_by = $6, reviewed_at = now()
          WHERE s.id = $1 RETURNING ${SERVICE_COLUMNS}`,
        [id, c.nameEn ?? null, c.nameAr ?? null, c.descriptionEn ?? null, c.descriptionAr ?? null, userId],
        tx,
      );
    } else {
      row = await queryOne<CompanyServiceRow>(
        `UPDATE company_services s SET pending_changes = NULL, review_note = $2, reviewed_by = $3, reviewed_at = now()
         WHERE s.id = $1 RETURNING ${SERVICE_COLUMNS}`,
        [id, note, userId],
        tx,
      );
    }
    // The new photo: approved, it takes the current one's place; a live service's turned-down photo is dropped
    if (pendingPhoto && decision === "approve") {
      await tx.query(`UPDATE attachments SET status = 'removed', removed_at = now(), removed_by = $2 WHERE owner_type = 'company_service' AND owner_id = $1 AND purpose = 'photo' AND status = 'active'`, [id, userId]);
      await tx.query(`UPDATE attachments SET purpose = 'photo' WHERE id = $1`, [pendingPhoto.id]);
    } else if (pendingPhoto && kind === "changes") {
      await tx.query(`UPDATE attachments SET status = 'removed', removed_at = now(), removed_by = $2 WHERE id = $1`, [pendingPhoto.id, userId]);
    }
    const text = { nameEn: row!.name_en, nameAr: row!.name_ar, descriptionEn: row!.description_en, descriptionAr: row!.description_ar };
    const n = notice(decision, kind, r, note, text);
    await tx.query(
      `INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [r.company_id, n.kind, n.title_en, n.title_ar, n.body_en, n.body_ar, JSON.stringify({ serviceId: id, categoryKey: r.category_key, typeKey: r.type_key })],
    );
    return { review: r, kind, row: row!, counts: await counts(tx) };
  });
}

const decided = async (out: Awaited<ReturnType<typeof decide>>) => ({
  service: presentService(out.row, (await photosOf([out.row.id]))(out.row.id)),
  counts: out.counts,
});

// POST /api/v1/service-reviews/:id/approve { submittedAt? } -> { service, counts }: a new service goes live (while
// its category's wallet has money); new text replaces the live text
export const approveRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const input = await parseBody(req, decisionBody);
    const out = await decide(params.id, "approve", input, user.id);
    await audit(req, user.id, {
      action: out.kind === "new" ? "service_review.approve" : "service_review.approve_changes",
      entityType: "company_service",
      entityId: params.id,
      summary: `${out.review.company_name_en}: ${out.row.name_en}`,
      changes: out.kind === "changes" ? Object.fromEntries(Object.entries(out.review.pending_changes ?? {}).map(([k, v]) => [k, [(presentService(out.review, null) as Record<string, unknown>)[k], v]])) : null,
    });
    return ok(await decided(out));
  },
  { permission: "companies.manage" },
);

// POST /api/v1/service-reviews/:id/reject { note, submittedAt? } -> { service, counts }: a new service is turned
// down (the company can change it and send it again); new text is dropped and the live text stays
export const rejectRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const input = await parseBody(req, rejectBody);
    const out = await decide(params.id, "reject", input, user.id);
    await audit(req, user.id, {
      action: out.kind === "new" ? "service_review.reject" : "service_review.reject_changes",
      entityType: "company_service",
      entityId: params.id,
      summary: `${out.review.company_name_en}: ${out.row.name_en} (${input.note})`,
    });
    return ok(await decided(out));
  },
  { permission: "companies.manage" },
);
