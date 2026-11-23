import { z } from "zod";
import { CLEANY_RETURN_TABS, type CleanyReturnTab } from "@cleany/rules/returns";
import { bookingFileFor, fileResponse } from "@cleany/server/booking-files";
import { cleanyDecideReturn, presentReturn, RETURN_SELECT, returnDetail, type ReturnRow } from "@cleany/server/returns";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { getPrivate } from "@/lib/storage";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Cleany Shop -> Shop orders -> Returns (shopOrders.manage; Cleany Mart delivery 7, part 1): every shop's returns. The
// shop decides each one; a customer who disagrees with the shop's rejection takes it to Cleany within 3 days, and the
// team decides here (final): accepted (the shop collects the items and gives the money back) or rejected with a note
// the customer reads. The shared steps: @cleany/server/returns.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;
const notFound = () => new AppError("RETURN_NOT_FOUND", "This return doesn't exist");

const TAB_SQL: Record<CleanyReturnTab, string> = {
  escalated: "r.status = 'escalated'",
  open: "r.status IN ('requested', 'accepted')",
  done: "r.status IN ('rejected', 'refunded', 'cancelled')",
  all: "true",
};

const listQuery = z.object({
  /** escalated (Cleany decides) · open (with the shops) · done · all */
  tab: z.preprocess(blank, z.enum(CLEANY_RETURN_TABS).default("escalated")),
  /** One shop's returns */
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  /** RT-2026-0001, its order's CS-…, the customer's name, phone or email */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(20)),
});

// GET /api/v1/shop/returns?tab=escalated|open|done|all&store&q&page&pageSize -> { items, total, page, pageSize, counts }
// (escalated and open: the oldest first; done and all: the latest)
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const where = `($1::text IS NULL OR o.store_key = $1) AND ($2::text IS NULL OR r.ref ILIKE $2 OR o.ref ILIKE $2 OR m.name ILIKE $2 OR m.phone ILIKE $2 OR m.email ILIKE $2)`;
    const order = q.tab === "escalated" || q.tab === "open" ? "COALESCE(r.escalated_at, r.created_at)" : "r.updated_at DESC";
    const [rows, counts] = await Promise.all([
      queryRows<ReturnRow>(`${RETURN_SELECT} WHERE ${where} AND ${TAB_SQL[q.tab]} ORDER BY ${order} LIMIT $3 OFFSET $4`, [q.store ?? null, like, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<Record<CleanyReturnTab, number>>(
        `SELECT ${CLEANY_RETURN_TABS.map((t) => `count(*) FILTER (WHERE ${TAB_SQL[t]})::int AS ${t}`).join(", ")}
           FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id JOIN members m ON m.id = r.member_id WHERE ${where}`,
        [q.store ?? null, like],
      ),
    ]);
    const n = Object.fromEntries(CLEANY_RETURN_TABS.map((k) => [k, counts?.[k] ?? 0])) as Record<CleanyReturnTab, number>;
    return ok({ items: rows.map((r) => presentReturn(r)), total: n[q.tab], page: q.page, pageSize: q.pageSize, counts: n });
  },
  { permission: "shopOrders.manage" },
);

async function load(id: string) {
  const r = UUID.test(id) ? await queryOne<ReturnRow>(`${RETURN_SELECT} WHERE r.id = $1`, [id]) : null;
  if (!r) throw notFound();
  const d = await returnDetail(db, r, (fileId) => `/api/v1/shop/returns/${r.id}/files/${fileId}`);
  return { ...d, can: { decide: d.status === "escalated" } };
}

// GET /api/v1/shop/returns/:id -> the return with its items, the customer's photos, its timeline (`history`) and `can.decide`
export const detailRoute = route<{ id: string }>(async ({ params }) => ok(await load(params.id)), { permission: "shopOrders.manage" });

const decideBody = z
  .object({
    /** accept: the shop collects the items and gives the money back · reject: the shop's rejection stands */
    decision: z.enum(["accept", "reject"]),
    /** For the customer (needed to reject) */
    note: z.preprocess(blank, z.string().trim().max(500).optional()),
  })
  .refine((b) => b.decision === "accept" || Boolean(b.note), { message: "Write why, for the customer", path: ["note"] });

// POST /api/v1/shop/returns/:id/decide { decision: accept|reject, note? } -> the return (final; the customer and the shop
// are told) · RETURN_STEP (it isn't with Cleany)
export const decideRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, decideBody);
    const r = await withTransaction((tx) => cleanyDecideReturn(tx, params.id, user.id, { accept: b.decision === "accept", note: b.note ?? null }));
    await audit(req, user.id, { action: "shop_return.decide", entityType: "shop_return", entityId: r.id, summary: `${r.ref}: ${b.decision === "accept" ? "accepted" : "rejected"}${b.note ? ` (${b.note})` : ""}` });
    return ok(await load(r.id));
  },
  { permission: "shopOrders.manage" },
);

// GET /api/v1/shop/returns/:id/files/:fileId -> one of the customer's photos of the problem
export const fileRoute = route<{ id: string; fileId: string }>(
  async ({ params }) => {
    if (!UUID.test(params.id)) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
    const file = await bookingFileFor(db, params.id, params.fileId, "shop_return");
    const body = await getPrivate(file.storage_key);
    if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
    return fileResponse(file, body);
  },
  { permission: "shopOrders.manage" },
);
