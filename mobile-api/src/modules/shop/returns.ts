import type { NextRequest } from "next/server";
import { z } from "zod";
import { customerCanCancelReturn, RETURN_PHOTOS_MAX, RETURN_REASON_TEXT, RETURN_REASONS, returnHistory, returnNeedsPhoto } from "@cleany/rules/returns";
import { bookingFileFor, fileResponse, readStepForm } from "@cleany/server/booking-files";
import { cancelReturn, createReturn, escalateReturn, presentReturn, RETURN_SELECT, returnItems, returnPhotos, type ReturnRow } from "@cleany/server/returns";
import type { Locale } from "@/config/constants";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { picturesFor } from "@/lib/media";
import { created, ok } from "@/lib/response";
import { getPrivate, putPrivate } from "@/lib/storage";
import { parseQuery, route } from "@/middleware/route";
import { paged, pageQuery } from "@/utils/paging";
import { briefStore, logoOf, storePictures } from "./shop";

// Cleany Mart's returns in the customer app (delivery 7, part 1): within its shop's return days after an order is
// delivered (the order's `returns.canAsk` and `until`), the customer asks to return some or all of its items for a
// problem (damaged, wrong item, missing, expired) with photos (none for a missing item). The shop accepts or rejects it;
// a rejected one can be taken to Cleany within 3 days (`canEscalate`, `escalateUntil`), and Cleany decides. An accepted
// one is collected by the shop's driver, who gives the money back in cash. The shared steps: @cleany/server/returns.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;
const pick = (locale: Locale, en: string, ar: string) => (locale === "ar" ? ar || en : en);
const pickText = (locale: Locale, t: { en: string; ar: string }) => t[locale] || t.en;

/** The customer's returns as they see them, in their language (`full`: with the items, the photos and the timeline) */
async function customerReturns(rows: ReturnRow[], locale: Locale, full = false) {
  const now = new Date();
  const [items, logos] = await Promise.all([returnItems(db, rows.map((r) => r.id)), storePictures(rows.map((r) => ({ id: r.store_id })))]);
  const pics = full ? await picturesFor("shop_product", [...new Set([...items.values()].flat().map((i) => i.productId))]) : null;
  const photos = full ? new Map(await Promise.all(rows.map(async (r) => [r.id, await returnPhotos(db, r.id)] as const))) : null;
  return rows.map((r) => {
    const p = presentReturn(r, now);
    const lines = items.get(r.id) ?? [];
    // The driver's name once one is collecting it; their phone while they are
    const driver = p.driver && p.status === "accepted" ? { name: pick(locale, p.driver.name ?? "", p.driver.nameAr ?? ""), phone: p.driver.phone || null } : null;
    return {
      id: p.id,
      ref: p.ref,
      /** requested · accepted (the shop collects it and gives the money back) · rejected · escalated (with Cleany) · refunded · cancelled */
      status: p.status,
      statusLabel: pickText(locale, p.statusText),
      order: { id: p.order.id, ref: p.order.ref },
      store: briefStore({ id: r.store_id, key: r.store_key, name_en: r.store_en, name_ar: r.store_ar }, locale, logoOf(logos, r.store_id)),
      /** damaged · wrong_item · missing · expired */
      reason: p.reason,
      reasonLabel: pickText(locale, p.reasonText),
      note: p.note,
      itemCount: p.itemCount,
      /** What comes back: the first three items, and how many more */
      summary: { items: lines.slice(0, 3).map((i) => ({ productId: i.productId, name: pick(locale, i.nameEn, i.nameAr), qty: i.qty })), more: Math.max(0, lines.length - 3) },
      /** The money back: the items, the delivery fee (the whole order came back), how (cash: given by the driver) */
      refund: { items: p.refund.items, deliveryFee: p.refund.deliveryFee, total: p.refund.total, method: p.refund.method },
      /** The shop's decision: accepted, or not with its reason (null: not yet) */
      shopDecision: p.shopDecision ? { accepted: p.shopDecision.accepted, reason: p.shopDecision.reason, at: p.shopDecision.at } : null,
      /** Taken to Cleany: when, your note, Cleany's decision (accepted · rejected; null: not yet) and its note */
      cleany: p.cleany ? { escalatedAt: p.cleany.escalatedAt, note: p.cleany.note, decision: p.cleany.decision, decisionNote: p.cleany.decisionNote, decidedAt: p.cleany.decidedAt } : null,
      /** Until when the shop's rejection can be taken to Cleany (null: it can't) */
      escalateUntil: p.escalateUntil,
      driver,
      /** The last failed pickup (the shop will contact you): why, in words */
      failed: p.failed && p.status === "accepted" ? { at: p.failed.at, reason: p.failed.reason, reasonText: p.failed.reasonText ? pickText(locale, p.failed.reasonText) : null } : null,
      refundedAt: p.times.refunded,
      can: { cancel: customerCanCancelReturn(p.status, Boolean(p.driver)), escalate: p.canEscalate },
      ...(full
        ? {
            items: lines.map((i) => ({ productId: i.productId, name: pick(locale, i.nameEn, i.nameAr), size: pick(locale, i.sizeEn, i.sizeAr), price: i.price, qty: i.qty, total: i.total, photo: pics?.get(i.productId)?.photo ?? null })),
            /** Your photos of the problem (load each `url` with your token) */
            photos: (photos?.get(r.id) ?? []).map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, width: f.width, height: f.height, url: `/api/v1/shop/returns/${r.id}/files/${f.id}` })),
            /** What happened, oldest first (step: requested · accepted · rejected · escalated · cleany_accepted · cleany_rejected · assigned · failed · refunded · cancelled) */
            history: returnHistory({ times: p.times, shopAccepted: p.shopDecision?.accepted ?? null, cleanyDecision: p.cleany?.decision ?? null }).map((h) => ({ step: h.step, label: pickText(locale, h.label), at: h.at })),
          }
        : {}),
      createdAt: p.createdAt,
    };
  });
}

async function customerReturn(id: string, memberId: string, locale: Locale) {
  const r = UUID.test(id) ? await queryOne<ReturnRow>(`${RETURN_SELECT} WHERE r.id = $1 AND r.member_id = $2`, [id, memberId]) : null;
  if (!r) throw new AppError("RETURN_NOT_FOUND", "This return doesn't exist");
  return (await customerReturns([r], locale, true))[0];
}

/** A JSON list sent as a form field ("[{…}]"), or as JSON already */
const jsonField = (v: unknown) => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};

export const createFields = z.object({
  /** damaged · wrong_item · missing · expired */
  reason: z.enum(RETURN_REASONS),
  /** What's wrong, in the customer's words (optional) */
  note: z.preprocess(blank, z.string().trim().max(500).default("")),
  /** What comes back: [{ productId, qty }] (a form field holds it as JSON) */
  items: z.preprocess(
    jsonField,
    z
      .array(z.object({ productId: z.string().uuid(), qty: z.coerce.number().int().min(1).max(999) }))
      .min(1, "Choose what to return")
      .max(50),
  ),
});

/** The request's fields and photos: multipart/form-data (with `photos`), or JSON without photos (a missing item) */
async function createInput(req: NextRequest) {
  const form = await readStepForm(req);
  let raw: unknown = form?.fields ?? null;
  if (!form) {
    try {
      raw = await req.json();
    } catch {
      throw new AppError("INVALID_REQUEST", "Send the return as multipart/form-data (its fields and `photos`) or as JSON");
    }
  }
  const parsed = createFields.safeParse(raw ?? {});
  if (!parsed.success) throw parsed.error;
  return { ...parsed.data, photos: form?.photos ?? [] };
}

// POST /api/v1/shop/orders/:id/returns (multipart: reason, note?, items (JSON: [{ productId, qty }]), photos (1-4; none
// for a missing item)) -> 201 the return (the shop is told)
//   · RETURN_NOT_DELIVERED · RETURN_NOT_PAID · RETURNS_OFF · RETURN_TOO_LATE · RETURN_OPEN · RETURN_NOTHING_LEFT
//   · RETURN_ITEMS (an item that isn't in the order, or more than can be returned: details.left) · RETURN_PHOTO_REQUIRED
//   · TOO_MANY_PHOTOS · FILE_TOO_LARGE · FILE_NOT_ALLOWED · SHOP_ORDER_NOT_FOUND
export const createRoute = route<{ id: string }>(async ({ req, params, member, locale }) => {
  if (!UUID.test(params.id)) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  const b = await createInput(req);
  const r = await withTransaction((tx) =>
    createReturn(tx, { orderId: params.id, memberId: member.id, reason: b.reason, note: b.note, items: b.items, photos: b.photos, putPrivate }),
  );
  return created(await customerReturn(r.id, member.id, locale));
});

const listQuery = z.object({
  ...pageQuery,
  /** open (requested, accepted, with Cleany) · done; none: all */
  tab: z.preprocess(blank, z.enum(["open", "done"]).optional()),
  /** One order's returns */
  orderId: z.preprocess(blank, z.string().uuid().optional()),
});

// GET /api/v1/shop/returns?tab=open|done&orderId&page&pageSize (signed in) -> { items, total, page, pageSize, pages } (newest first)
export const listRoute = route(
  async ({ req, member, locale }) => {
    const q = parseQuery(req, listQuery);
    const where = `r.member_id = $1 AND ($2::uuid IS NULL OR r.order_id = $2)
      ${q.tab === "open" ? "AND r.status IN ('requested', 'accepted', 'escalated')" : q.tab === "done" ? "AND r.status IN ('rejected', 'refunded', 'cancelled')" : ""}`;
    const [rows, count] = await Promise.all([
      queryRows<ReturnRow>(`${RETURN_SELECT} WHERE ${where} ORDER BY r.created_at DESC LIMIT $3 OFFSET $4`, [member.id, q.orderId ?? null, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM shop_returns r WHERE ${where}`, [member.id, q.orderId ?? null]),
    ]);
    return ok(paged(await customerReturns(rows, locale), count?.n ?? 0, q.page, q.pageSize));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);

// GET /api/v1/shop/returns/:id (signed in) -> the return with its items, your photos and its timeline
export const detailRoute = route<{ id: string }>(async ({ params, member, locale }) => ok(await customerReturn(params.id, member.id, locale)), { empty: null });

// POST /api/v1/shop/returns/:id/cancel (signed in) -> the return (cancelled; the shop is told) · RETURN_STEP (a driver
// is collecting it already, or it's decided)
export const cancelRoute = route<{ id: string }>(async ({ params, member, locale }) => {
  await withTransaction((tx) => cancelReturn(tx, params.id, member.id));
  return ok(await customerReturn(params.id, member.id, locale));
});

const escalateBody = z.object({ note: z.preprocess(blank, z.string().trim().max(500).optional()) });

// POST /api/v1/shop/returns/:id/escalate { note? } (signed in) -> the return (escalated: Cleany's team reviews it; the
// shop is told) · RETURN_STEP (not rejected by the shop, or Cleany decided already) · ESCALATE_TOO_LATE (3 days after
// the shop's decision) · RETURN_OPEN · RETURN_ITEMS (returned since)
export const escalateRoute = route<{ id: string }>(async ({ req, params, member, locale }) => {
  const text = await req.text();
  let raw: unknown = {};
  try {
    raw = text.trim() ? JSON.parse(text) : {};
  } catch {
    throw new AppError("INVALID_REQUEST", "Request body must be valid JSON");
  }
  const b = escalateBody.parse(raw);
  await withTransaction((tx) => escalateReturn(tx, params.id, member.id, b.note ?? null));
  return ok(await customerReturn(params.id, member.id, locale));
});

// GET /api/v1/shop/returns/:id/files/:fileId (signed in) -> one of your photos of the problem
export const fileRoute = route<{ id: string; fileId: string }>(async ({ params, member }) => {
  const own = UUID.test(params.id) ? await queryOne(`SELECT 1 FROM shop_returns WHERE id = $1 AND member_id = $2`, [params.id, member.id]) : null;
  if (!own) throw new AppError("RETURN_NOT_FOUND", "This return doesn't exist");
  const file = await bookingFileFor(db, params.id, params.fileId, "shop_return");
  const body = await getPrivate(file.storage_key);
  if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return fileResponse(file, body);
});

// GET /api/v1/shop/returns/reasons -> { reasons: [{ key, label, photoRequired }], photosMax } (the form's choices, in the
// request's language)
export const reasonsRoute = route(
  async ({ locale }) =>
    ok({
      reasons: RETURN_REASONS.map((key) => ({ key, label: pickText(locale, RETURN_REASON_TEXT[key]), photoRequired: returnNeedsPhoto(key) })),
      photosMax: RETURN_PHOTOS_MAX,
    }),
  { empty: { reasons: [], photosMax: RETURN_PHOTOS_MAX } },
);
