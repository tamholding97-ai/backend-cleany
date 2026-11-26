import { deliverySteps, NO_PHOTO_EXCEPTIONS, NO_PHOTO_REASON_TEXT, noPhotoStaffNotice, type NoPhotoReason } from "@cleany/rules/shop";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { actorType, noPhotoNow, noticeShopCompany, photoCount, type ShopActor } from "./shop";

// Cleany Mart, after delivery 8: a delivery without its photo (requirements 10B.2: when photography can't be completed,
// an exception with an authorised review and a logged decision; never delivered by itself). The driver asks, with why;
// the shop's company (its owner, a manager, a branch or orders login) or Cleany's team approves or refuses, with a note
// the driver reads. Approved, that driver may mark it delivered without the photo, for this attempt only (the
// delivered step in ./shop checks it); a photo taken, a failed delivery or a cancelled order withdraws a request still
// waiting. Each step is on the order's timeline (kind no_photo) and in the notices.
// P61 (26 November 2026): off. A delivery always needs its photo; asking and deciding answer PHOTO_ALWAYS_REQUIRED.

const photoAlwaysRequired = () => new AppError("PHOTO_ALWAYS_REQUIRED", "A delivery always needs its photo: take it, or mark the delivery failed");

/** The driver can't take the photo (inside a transaction; the caller checks it's their delivery): the shop is asked */
export async function askNoPhoto(tx: Queryable, staffId: string, orderId: string, v: { reason: NoPhotoReason; note: string | null }) {
  if (!NO_PHOTO_EXCEPTIONS) throw photoAlwaysRequired();
  const { rows } = await tx.query<{ id: string; ref: string; status: string; delivery_type: string; picked_up_at: Date | null; staff_id: string | null; fail_count: number }>(
    `SELECT id, ref, status, delivery_type, picked_up_at, staff_id, fail_count FROM shop_orders WHERE id = $1 FOR UPDATE`,
    [orderId],
  );
  const o = rows[0];
  if (!o || o.staff_id !== staffId) throw new AppError("SHOP_ORDER_NOT_FOUND", "This delivery isn't yours");
  const photos = await photoCount(tx, o.id);
  const now = await noPhotoNow(tx, o);
  // Sent twice, or approved already: as it is
  if (now === "pending" || now === "approved") return;
  const can = deliverySteps({ status: o.status, deliveryType: o.delivery_type, pickedUp: Boolean(o.picked_up_at), photos, noPhoto: now });
  if (!can.askNoPhoto) throw photos ? new AppError("PHOTO_TAKEN", "The delivery photo is up already: mark it delivered") : new AppError("WRONG_STEP", "This step isn't open now");
  await tx.query(`INSERT INTO shop_photo_exceptions (order_id, staff_id, attempt, reason, note) VALUES ($1, $2, $3, $4, $5)`, [o.id, staffId, o.fail_count, v.reason, v.note]);
  await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id) VALUES ($1, 'no_photo', 'asked', $2, 'staff', $3)`, [
    o.id,
    [v.reason, v.note].filter(Boolean).join(": "),
    staffId,
  ]);
  // The shop's company (its bell and the Team app): who, and why
  const { rows: who } = await tx.query<{ name: string; name_ar: string | null }>(`SELECT name, name_ar FROM company_staff WHERE id = $1`, [staffId]);
  const name = { en: who[0]?.name ?? "The driver", ar: who[0]?.name_ar || who[0]?.name || "السائق" };
  const why = NO_PHOTO_REASON_TEXT[v.reason];
  const note = v.note ? `: ${v.note}` : "";
  await noticeShopCompany(tx, "shop_no_photo", o, {
    en: `${name.en} can't take the delivery photo (${why.en.charAt(0).toLowerCase()}${why.en.slice(1)}${note})`,
    ar: `تعذّر على ${name.ar} التقاط صورة التوصيل (${why.ar}${note})`,
  });
}

/**
 * The shop's company or Cleany's team decides (inside a transaction; the caller checks the order is theirs): approved,
 * its driver may deliver it without the photo; refused (with why), they take the photo or mark the delivery failed. The
 * driver is told either way. NO_PHOTO_NOT_ASKED when nothing waits; the same decision sent twice: as it is.
 */
export async function decideNoPhoto(tx: Queryable, by: ShopActor, orderId: string, v: { decision: "approve" | "refuse"; note: string | null }) {
  if (!NO_PHOTO_EXCEPTIONS) throw photoAlwaysRequired();
  const { rows } = await tx.query<{ id: string; ref: string; staff_id: string | null; fail_count: number }>(`SELECT id, ref, staff_id, fail_count FROM shop_orders WHERE id = $1 FOR UPDATE`, [orderId]);
  const o = rows[0];
  if (!o) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  const status = v.decision === "approve" ? "approved" : "refused";
  const { rows: asked } = await tx.query<{ id: string; status: string; staff_id: string }>(
    `SELECT id, status, staff_id FROM shop_photo_exceptions WHERE order_id = $1 AND staff_id = $2 AND attempt = $3 ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
    [o.id, o.staff_id, o.fail_count],
  );
  const e = asked[0];
  if (e?.status === status) return;
  if (!e || e.status !== "pending") throw new AppError("NO_PHOTO_NOT_ASKED", "No request to deliver without the photo is waiting");
  await tx.query(`UPDATE shop_photo_exceptions SET status = $2, decided_at = now(), decided_by_type = $3, decided_by = $4, decision_note = $5, closed_at = now() WHERE id = $1`, [
    e.id,
    status,
    actorType(by),
    by.id,
    v.note,
  ]);
  await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id) VALUES ($1, 'no_photo', $2, $3, $4, $5)`, [o.id, status, v.note, actorType(by), by.id]);
  const n = noPhotoStaffNotice(status === "approved" ? "delivery_no_photo_approved" : "delivery_no_photo_refused", { ref: o.ref, note: v.note });
  await tx.query(
    `INSERT INTO staff_notices (staff_id, company_id, kind, title_en, title_ar, body_en, body_ar, data)
     SELECT s.id, s.company_id, $2, $3, $4, $5, $6, $7 FROM company_staff s WHERE s.id = $1`,
    [e.staff_id, n.kind, n.title.en, n.title.ar, n.body.en, n.body.ar, JSON.stringify({ shopOrderId: o.id, ref: o.ref })],
  );
}

/**
 * This delivery attempt's request to deliver without the photo, as the dashboards and the Team app show it (the latest;
 * null: none): its state, the driver's reason and note, and the decision with who made it (the shop or Cleany)
 */
export async function noPhotoRequest(q: Queryable, o: { id: string; staff_id: string | null; fail_count: number }) {
  if (!o.staff_id) return null;
  const { rows } = await q.query<{
    id: string;
    status: string;
    reason: NoPhotoReason;
    note: string | null;
    created_at: Date;
    decided_at: Date | null;
    decided_by_type: string | null;
    decided_name: string | null;
    decision_note: string | null;
    closed_at: Date | null;
    staff_id: string;
    staff_name: string;
    staff_name_ar: string | null;
  }>(
    `SELECT e.id, e.status, e.reason, e.note, e.created_at, e.decided_at, e.decided_by_type, COALESCE(u.name, cu.name) AS decided_name, e.decision_note,
            e.closed_at, s.id AS staff_id, s.name AS staff_name, s.name_ar AS staff_name_ar
       FROM shop_photo_exceptions e JOIN company_staff s ON s.id = e.staff_id
       LEFT JOIN users u ON e.decided_by_type = 'admin' AND u.id = e.decided_by
       LEFT JOIN company_users cu ON e.decided_by_type = 'company_user' AND cu.id = e.decided_by
      WHERE e.order_id = $1 AND e.staff_id = $2 AND e.attempt = $3
      ORDER BY e.created_at DESC LIMIT 1`,
    [o.id, o.staff_id, o.fail_count],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    /** pending (waiting for a decision) · approved · refused · withdrawn (the photo was taken) */
    status: r.status,
    reason: r.reason,
    reasonText: NO_PHOTO_REASON_TEXT[r.reason],
    /** The driver's words */
    note: r.note,
    askedAt: r.created_at.toISOString(),
    driver: { id: r.staff_id, name: r.staff_name, nameAr: r.staff_name_ar || null },
    decidedAt: r.decided_at?.toISOString() ?? null,
    /** shop (a login of the shop's company) · cleany (Cleany's team), with the person's name */
    decidedBy: r.decided_by_type ? { type: r.decided_by_type === "admin" ? "cleany" : "shop", name: r.decided_name } : null,
    /** The decision's note (why it was refused) */
    decisionNote: r.decision_note,
  };
}
