import { z } from "zod";
import { FAIL_REASON_TEXT, FAIL_REASONS } from "@cleany/rules/shop";
import { bookingFileFor, fileResponse } from "@cleany/server/booking-files";
import { failReturnPickup, presentReturn, refundReturn, RETURN_SELECT, returnDetail, type ReturnRow } from "@cleany/server/returns";
import { runRefunds } from "@cleany/server/payments";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { payments } from "@/lib/payments";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { getPrivate } from "@/lib/storage";
import type { StaffUser } from "@/middleware/auth.middleware";
import { staffRoute } from "@/middleware/route";
import { photosOf, productPhotos } from "@/modules/shop/orders";

// The Team app's return pickups (Cleany Mart delivery 7, part 1): the shop gives an accepted return to one of its team
// members, who goes to the customer, collects the items (none for a missing item) and gives the money back in cash,
// then marks it done (refunded: the customer is told), or marks the pickup failed with a reason (it goes back to the
// shop, which gives it again). They bring the items back to the shop's branch. The shared steps: @cleany/server/returns.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;
const notMine = () => new AppError("RETURN_NOT_FOUND", "This return pickup isn't yours");

/** Theirs: to collect now, or refunded by them */
const MINE = `(r.staff_id = $2 AND r.status = 'accepted') OR (r.refunded_by_type = 'staff' AND r.refunded_by = $2)`;

/** Why a pickup can fail, for the app's choice (`other` needs a note) */
const FAIL_CHOICES = FAIL_REASONS.map((key) => ({ key, name: FAIL_REASON_TEXT[key], noteRequired: key === "other" }));

/** A pickup as the member sees it: whom and where, what to collect, the money to give back, the shop to bring it to */
function brief(r: ReturnRow, logos: Map<string, { small: string | null; medium: string | null; large: string | null }>) {
  const p = presentReturn(r);
  return {
    id: p.id,
    ref: p.ref,
    /** accepted (to collect) · refunded (done) */
    status: p.status,
    order: { id: p.order.id, ref: p.order.ref },
    /** The shop and branch the items go back to */
    store: { id: p.store.key, nameEn: p.store.nameEn, nameAr: p.store.nameAr, logo: logos.get(p.store.uuid) ?? null },
    branch: p.branch,
    // The number to call: the one the customer gave for the order, or their own
    customer: { name: p.customer.name, phone: p.customer.phone },
    address: p.address,
    reason: p.reason,
    reasonText: p.reasonText,
    itemCount: p.itemCount,
    /** The money to give back, in cash */
    refund: { total: p.refund.total, method: p.refund.method },
    assignedAt: p.driver?.assignedAt ?? null,
    refundedAt: p.times.refunded,
  };
}

const listQuery = z.object({
  /** active (to collect) · past (refunded by them, the last 30 days) */
  tab: z.preprocess(blank, z.enum(["active", "past"]).default("active")),
});

// GET /api/v1/staff/returns?tab=active|past -> { returns, counts: { active, past } } (to collect: the oldest given first)
export const listRoute = staffRoute(async ({ req, staff }) => {
  const parsed = listQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) throw parsed.error;
  const past = parsed.data.tab === "past";
  const where = past
    ? `r.refunded_by_type = 'staff' AND r.refunded_by = $1 AND r.refunded_at > now() - interval '30 days'`
    : `r.staff_id = $1 AND r.status = 'accepted'`;
  const [rows, counts] = await Promise.all([
    queryRows<ReturnRow>(`${RETURN_SELECT} WHERE ${where} ORDER BY ${past ? "r.refunded_at DESC" : "r.assigned_at"} LIMIT 100`, [staff.id]),
    queryOne<{ active: number; past: number }>(
      `SELECT count(*) FILTER (WHERE staff_id = $1 AND status = 'accepted')::int AS active,
              count(*) FILTER (WHERE refunded_by_type = 'staff' AND refunded_by = $1 AND refunded_at > now() - interval '30 days')::int AS past
         FROM shop_returns`,
      [staff.id],
    ),
  ]);
  const logos = await photosOf("shop_store", "logo", [...new Set(rows.map((r) => r.store_id))]);
  return ok({ returns: rows.map((r) => brief(r, logos)), counts: { active: counts?.active ?? 0, past: counts?.past ?? 0 } });
});

/** The pickup with its items (and their photos), the customer's photos and what can be done now */
async function pickup(staff: StaffUser, id: string) {
  const r = UUID.test(id) ? await queryOne<ReturnRow>(`${RETURN_SELECT} WHERE r.id = $1 AND (${MINE})`, [id, staff.id]) : null;
  if (!r) throw notMine();
  const [d, logos] = await Promise.all([returnDetail(db, r, (fileId) => `/api/v1/staff/returns/${r.id}/files/${fileId}`), photosOf("shop_store", "logo", [r.store_id])]);
  const photos = await productPhotos(d.items.map((i) => i.productId));
  const active = d.status === "accepted" && d.driver?.id === staff.id;
  return {
    ...brief(r, logos),
    note: d.note,
    /** What to collect (nothing to collect for a missing item: just the money) */
    items: d.items.map((i) => ({ productId: i.productId, nameEn: i.nameEn, nameAr: i.nameAr, sizeEn: i.sizeEn, sizeAr: i.sizeAr, qty: i.qty, photo: photos.get(i.productId) ?? null })),
    collectItems: d.reason !== "missing",
    /** The customer's photos of the problem */
    photos: d.photos,
    can: { done: active, fail: active },
    /** Why it can fail (POST …/failed { reason, note }) */
    failReasons: FAIL_CHOICES,
  };
}

// GET /api/v1/staff/returns/:id -> the pickup (RETURN_NOT_FOUND when it isn't the member's)
export const detailRoute = staffRoute<{ id: string }>(async ({ params, staff }) => ok(await pickup(staff, params.id)));

// POST /api/v1/staff/returns/:id/done -> the pickup (refunded: collected and the money given back; the customer is told,
// the shop's chosen items go back in stock) · RETURN_STEP
export const doneRoute = staffRoute<{ id: string }>(async ({ params, staff }) => {
  const done = await withTransaction((tx) => refundReturn(tx, params.id, { type: "staff", id: staff.id }));
  // Mart delivery 8: paid by card, the money goes back to the card now (the driver gives no cash)
  await runRefunds(db, payments(), [done.refundId]);
  return ok(await pickup(staff, params.id));
});

export const failedBody = z
  .object({
    reason: z.enum(FAIL_REASONS),
    /** The driver's words for the shop (needed with `other`) */
    note: z.preprocess(blank, z.string().trim().max(500).optional()),
  })
  .refine((b) => b.reason !== "other" || Boolean(b.note), { message: "Write what happened", path: ["note"] });

// POST /api/v1/staff/returns/:id/failed { reason: no_answer|wrong_address|refused|no_access|other, note? } -> { id, ref,
// status } (back with the shop, which gives it again; the customer and the shop are told; it leaves the member's list)
export const failedRoute = staffRoute<{ id: string }>(async ({ req, params, staff }) => {
  const text = await req.text();
  let raw: unknown = {};
  try {
    raw = text.trim() ? JSON.parse(text) : {};
  } catch {
    throw new AppError("INVALID_REQUEST", "Send JSON");
  }
  const parsed = failedBody.safeParse(raw ?? {});
  if (!parsed.success) throw parsed.error;
  const r = await withTransaction((tx) => failReturnPickup(tx, params.id, staff.id, { reason: parsed.data.reason, note: parsed.data.note ?? null }));
  return ok({ id: r.id, ref: r.ref, status: "accepted" });
});

// GET /api/v1/staff/returns/:id/files/:fileId -> one of the customer's photos of the problem
export const fileRoute = staffRoute<{ id: string; fileId: string }>(async ({ params, staff }) => {
  const own = UUID.test(params.id) ? await queryOne(`SELECT 1 FROM shop_returns r WHERE r.id = $1 AND (${MINE})`, [params.id, staff.id]) : null;
  if (!own) throw notMine();
  const file = await bookingFileFor(db, params.id, params.fileId, "shop_return");
  const body = await getPrivate(file.storage_key);
  if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return fileResponse(file, body);
});
