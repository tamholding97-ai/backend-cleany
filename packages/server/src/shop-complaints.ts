import { SUPPORT_RESOLUTION_NAMES, SUPPORT_TYPE_NAMES } from "@cleany/rules/support";
import type { Queryable } from "./db";
import { noticeShopCompany } from "./shop";

// Cleany Mart, after delivery 8: complaints about a shop order: a customer's support request about one of their orders
// (the app's Help & Support, type shop_order). Cleany's team answers them in Support requests; the company that runs the
// order's shop is told when one comes and reads it on the order, read-only: the customer's words and photos and the
// conversation with Cleany (never the team's internal notes).

const both = (list: Array<{ key: string; en: string; ar: string }>, key: string) => {
  const n = list.find((x) => x.key === key);
  return n ? { en: n.en, ar: n.ar } : { en: key, ar: key };
};

/** The shop's company is told of a new complaint about its order (its bell and the Team app): its type and how it starts */
export async function noticeShopComplaint(q: Queryable, o: { id: string; ref: string }, v: { type: string; description: string }) {
  const type = both(SUPPORT_TYPE_NAMES, v.type);
  const text = v.description.replace(/\s+/g, " ").trim();
  const start = text.length > 120 ? `${text.slice(0, 119)}…` : text;
  await noticeShopCompany(q, "shop_complaint", o, { en: `${type.en}: “${start}”`, ar: `${type.ar}: «${start}»` });
}

/** Each order's complaint state for the lists: open or in_review while one is under way, else resolved; none: left out */
export async function complaintStates(q: Queryable, orderIds: string[]) {
  const out = new Map<string, string>();
  if (!orderIds.length) return out;
  const { rows } = await q.query<{ order_id: string; status: string }>(
    `SELECT DISTINCT ON (shop_order_id) shop_order_id AS order_id, status FROM support_requests
      WHERE shop_order_id = ANY($1::uuid[]) ORDER BY shop_order_id, (status <> 'resolved') DESC, created_at DESC`,
    [orderIds],
  );
  for (const r of rows) out.set(r.order_id, r.status);
  return out;
}

/**
 * An order's complaints for its shop's company, newest first: the type, status and resolution (their names in both
 * languages), the customer's words and photos (`photoUrl`: where its API serves each one), and the conversation, oldest
 * first (the customer's and Cleany's messages and the status changes; never the team's internal notes)
 */
export async function orderComplaints(q: Queryable, orderId: string, photoUrl: (requestId: string, photoId: string) => string) {
  const { rows } = await q.query<{ id: string; ref: string; type: string; description: string; status: string; resolution: string | null; created_at: Date; resolved_at: Date | null }>(
    `SELECT id, ref, type, description, status, resolution, created_at, resolved_at FROM support_requests WHERE shop_order_id = $1 ORDER BY created_at DESC`,
    [orderId],
  );
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [events, photos] = await Promise.all([
    q.query<{ request_id: string; id: string; kind: string; actor_type: string; body: string | null; status: string | null; photos: string[]; created_at: Date }>(
      `SELECT request_id, id::text, kind, actor_type, body, status, photos::text[] AS photos, created_at FROM support_request_events
        WHERE request_id = ANY($1::uuid[]) AND kind <> 'note' ORDER BY created_at, id`,
      [ids],
    ),
    q.query<{ owner_id: string; id: string; purpose: string; width: number | null; height: number | null }>(
      `SELECT owner_id, id, purpose, width, height FROM attachments
        WHERE owner_type = 'support_request' AND owner_id = ANY($1::uuid[]) AND status = 'active' ORDER BY sort_order, created_at`,
      [ids],
    ),
  ]);
  return rows.map((r) => {
    const mine = photos.rows.filter((p) => p.owner_id === r.id);
    const photo = (p: { id: string; width: number | null; height: number | null }) => ({ id: p.id, url: photoUrl(r.id, p.id), width: p.width, height: p.height });
    return {
      id: r.id,
      /** SR-1001 */
      ref: r.ref,
      type: { key: r.type, name: both(SUPPORT_TYPE_NAMES, r.type) },
      /** open · in_review · resolved */
      status: r.status,
      /** What Cleany's team did about it (null: nothing yet) */
      resolution: r.resolution ? { key: r.resolution, name: both(SUPPORT_RESOLUTION_NAMES, r.resolution) } : null,
      description: r.description,
      photos: mine.filter((p) => p.purpose === "photo").map(photo),
      /** kind message (from customer · cleany, `body`, `photos`) or status (`status`: the new one) */
      messages: events.rows
        .filter((e) => e.request_id === r.id)
        .map((e) => ({
          id: e.id,
          kind: e.kind,
          from: e.actor_type === "customer" ? "customer" : "cleany",
          body: e.body,
          status: e.status,
          photos: e.photos.map((pid) => mine.find((p) => p.id === pid)).filter((p) => p !== undefined).map(photo),
          createdAt: e.created_at.toISOString(),
        })),
      createdAt: r.created_at.toISOString(),
      resolvedAt: r.resolved_at?.toISOString() ?? null,
    };
  });
}
