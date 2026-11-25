import { z } from "zod";
import { SHOP_RETURN_TABS, shopCanCollect, shopCanDecide, shopReturnTab, type ShopReturnTab } from "@cleany/rules/returns";
import { licenceState } from "@cleany/rules/company-roles";
import { licenceBlocks } from "@cleany/rules/documents";
import { qatarDay } from "@cleany/rules/team";
import { bookingFileFor, fileResponse } from "@cleany/server/booking-files";
import { assignReturn, presentReturn, refundReturn, RETURN_COMPANY_SQL, RETURN_SELECT, returnDetail, shopDecideReturn, type ReturnRow } from "@cleany/server/returns";
import { runRefunds } from "@cleany/server/payments";
import { photoOf, staffPhotos } from "@cleany/server/team";
import type { AuthUser } from "@/modules/auth/auth.types";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { payments } from "@/lib/payments";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { getPrivate } from "@/lib/storage";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { photosOf, productPhotos } from "./orders";

// Cleany Mart's returns in the company dashboard and the Team app (delivery 7, part 1; the area shopOrders: owners,
// managers, branch managers and orders logins; a login kept to some branches sees those branches' returns only). The
// customer asks within the shop's return days (its delivery settings: `returnDays`) for a problem, with photos. The
// shop accepts (choosing what goes back in stock when it's refunded) or rejects it with a reason the customer reads; a
// rejected one can be taken to Cleany, whose decision is final. An accepted return is given to a driver, who collects
// the items and gives the money back in cash (the Team app: /staff/returns), or the shop marks it refunded itself.
// Cleany's fee on the returned items comes back to the wallet. The shared steps: @cleany/server/returns.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;
const shopOnly = { shopOnly: true } as const;
const notFound = () => new AppError("RETURN_NOT_FOUND", "This return doesn't exist");

/** The branches a login covers (a branch manager's, an orders login's), or null: every branch */
const branchScope = (user: AuthUser) => (user.branchIds.length ? user.branchIds : null);
const scopeOf = (user: AuthUser) => ({ companyId: user.companyId, branchIds: branchScope(user) });
const OWN = `${RETURN_COMPANY_SQL} = $2 AND ($3::uuid[] IS NULL OR o.branch_id = ANY($3))`;

const TAB_SQL: Record<ShopReturnTab, string> = {
  new: "r.status = 'requested'",
  accepted: "r.status = 'accepted'",
  escalated: "r.status = 'escalated'",
  done: "r.status IN ('rejected', 'refunded', 'cancelled')",
};

const listQuery = z.object({
  /** new (to accept or reject) · accepted (to collect and refund) · escalated (with Cleany) · done */
  tab: z.preprocess(blank, z.enum(SHOP_RETURN_TABS).default("new")),
  /** RT-2026-0001, its order's CS-…, the customer's name or phone */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  branch: z.preprocess(blank, z.string().uuid().optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(50).default(20)),
});

/** A return in the lists */
function row(r: ReturnRow, logos: Map<string, { small: string | null; medium: string | null; large: string | null }>) {
  const p = presentReturn(r);
  return {
    id: p.id,
    ref: p.ref,
    status: p.status,
    statusText: p.statusText,
    tab: shopReturnTab(p.status),
    order: { id: p.order.id, ref: p.order.ref, deliveredAt: p.order.deliveredAt },
    store: { id: p.store.key, nameEn: p.store.nameEn, nameAr: p.store.nameAr, logo: logos.get(p.store.uuid) ?? null },
    branch: p.branch,
    customer: p.customer,
    area: p.address.area,
    reason: p.reason,
    reasonText: p.reasonText,
    itemCount: p.itemCount,
    photoCount: p.photoCount,
    refund: p.refund,
    driver: p.driver,
    failed: p.failed,
    createdAt: p.createdAt,
  };
}

// GET /api/v1/shop/returns?tab=new|accepted|escalated|done&q&store&branch&page&pageSize -> { returns, counts: { new,
// accepted, escalated, done }, total, page, pageSize, pages } (new and to collect: the oldest first; the others: the latest)
export const listRoute = route(
  async ({ req, user }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const where = `${OWN} AND ($1::text IS NULL OR r.ref ILIKE $1 OR o.ref ILIKE $1 OR m.name ILIKE $1 OR m.phone ILIKE $1 OR o.contact_phone ILIKE $1)
      AND ($4::text IS NULL OR o.store_key = $4) AND ($5::uuid IS NULL OR o.branch_id = $5)`;
    const values = [like, user.companyId, branchScope(user), q.store ?? null, q.branch ?? null];
    const order = q.tab === "new" || q.tab === "accepted" ? "r.created_at" : "r.updated_at DESC";
    const [rows, counts] = await Promise.all([
      queryRows<ReturnRow>(`${RETURN_SELECT} WHERE ${where} AND ${TAB_SQL[q.tab]} ORDER BY ${order} LIMIT $6 OFFSET $7`, [...values, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<Record<ShopReturnTab, number>>(
        `SELECT ${SHOP_RETURN_TABS.map((t) => `count(*) FILTER (WHERE ${TAB_SQL[t]})::int AS ${t}`).join(", ")}
           FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id JOIN shop_stores ss ON ss.key = o.store_key JOIN members m ON m.id = r.member_id WHERE ${where}`,
        values,
      ),
    ]);
    const n = Object.fromEntries(SHOP_RETURN_TABS.map((k) => [k, counts?.[k] ?? 0])) as Record<ShopReturnTab, number>;
    const logos = await photosOf("shop_store", "logo", [...new Set(rows.map((r) => r.store_id))]);
    return ok({ returns: rows.map((r) => row(r, logos)), counts: n, total: n[q.tab], page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(n[q.tab] / q.pageSize)) });
  },
  { ...shopOnly, empty: { returns: [], counts: { new: 0, accepted: 0, escalated: 0, done: 0 }, total: 0, page: 1, pageSize: 20, pages: 1 } },
);

/** The return with its items (and their photos), the customer's photos, the timeline and what can be done now */
async function detail(id: string, user: AuthUser) {
  const r = UUID.test(id) ? await queryOne<ReturnRow>(`${RETURN_SELECT} WHERE r.id = $1 AND ${OWN}`, [id, user.companyId, branchScope(user)]) : null;
  if (!r) throw notFound();
  const d = await returnDetail(db, r, (fileId) => `/api/v1/shop/returns/${r.id}/files/${fileId}`);
  const [photos, logos] = await Promise.all([productPhotos(d.items.map((i) => i.productId)), photosOf("shop_store", "logo", [r.store_id])]);
  return {
    ...d,
    store: { ...d.store, id: d.store.key, logo: logos.get(r.store_id) ?? null },
    /** `restock`: goes back in stock when it's refunded (the shop's choice; a wrong item by default) */
    items: d.items.map((i) => ({ ...i, photo: photos.get(i.productId) ?? null })),
    can: {
      accept: shopCanDecide(d.status),
      reject: shopCanDecide(d.status),
      /** Give it to a driver (or another one), or mark it refunded (the shop gave the money back itself) */
      assign: shopCanCollect(d.status),
      refund: shopCanCollect(d.status),
    },
  };
}

// GET /api/v1/shop/returns/:id -> the return (items with `restock` and photos, the customer's `photos`, `history`, `can`)
export const detailRoute = route<{ id: string }>(async ({ params, user }) => ok(await detail(params.id, user)), shopOnly);

/** The products that go back in stock when it's refunded (the others don't); not sent: as they are */
const restockField = z.array(z.string().uuid()).max(50).optional();

export const acceptBody = z.object({ restock: restockField });

// POST /api/v1/shop/returns/:id/accept { restock? } -> the return (accepted: the customer is told the shop collects it
// and gives the money back) · RETURN_STEP once it isn't new
export const acceptRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, acceptBody);
  await withTransaction((tx) => shopDecideReturn(tx, params.id, { id: user.id }, { accept: true, restock: b.restock }, scopeOf(user)));
  return ok(await detail(params.id, user));
}, shopOnly);

export const rejectBody = z.object({
  /** Shown to the customer, who can take it to Cleany within 3 days */
  reason: z.string().trim().min(1, "Write why").max(500),
});

// POST /api/v1/shop/returns/:id/reject { reason } -> the return (rejected; the customer is told why) · RETURN_STEP
export const rejectRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, rejectBody);
  await withTransaction((tx) => shopDecideReturn(tx, params.id, { id: user.id }, { accept: false, reason: b.reason }, scopeOf(user)));
  return ok(await detail(params.id, user));
}, shopOnly);

export const assignBody = z.object({ staffId: z.string().uuid(), restock: restockField });

// POST /api/v1/shop/returns/:id/assign { staffId, restock? } -> the return (the team member is told in the Team app; one
// it was taken from too) · RETURN_STEP (not accepted) · STAFF_NOT_FOUND · LICENCE_EXPIRED (a driver whose licence has expired)
export const assignRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, assignBody);
  await withTransaction((tx) => assignReturn(tx, params.id, { id: user.id }, b.staffId, scopeOf(user), b.restock));
  return ok(await detail(params.id, user));
}, shopOnly);

export const refundedBody = z.object({ restock: restockField });

// POST /api/v1/shop/returns/:id/refunded { restock? } -> the return (refunded: the shop gave the money back itself; the
// chosen items go back in stock, Cleany's fee on them back to the wallet, the customer is told) · RETURN_STEP
export const refundedRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, refundedBody);
  const done = await withTransaction((tx) => refundReturn(tx, params.id, { type: "company", id: user.id, ...scopeOf(user) }, b.restock));
  // Mart delivery 8: paid by card, the money goes back to the card now
  await runRefunds(db, payments(), [done.refundId]);
  return ok(await detail(params.id, user));
}, shopOnly);

// GET /api/v1/shop/returns/:id/candidates -> { members: [{ id, employeeId, name, nameAr, phone, appLogin, current,
// assignable, pickups, driver: { isDriver, available, servesBranch, vehicle, licence, photo } }] } (who can collect it: the
// shop's drivers available for its branch first; a driver whose licence has expired can't: assignable false, last)
export const candidatesRoute = route<{ id: string }>(
  async ({ params, user }) => {
    const r = UUID.test(params.id)
      ? await queryOne<{ id: string; staff_id: string | null; branch_id: string | null }>(
          `SELECT r.id, r.staff_id, o.branch_id FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id JOIN shop_stores ss ON ss.key = o.store_key WHERE r.id = $1 AND ${OWN}`,
          [params.id, user.companyId, branchScope(user)],
        )
      : null;
    if (!r) throw notFound();
    const staff = await queryRows<{ id: string; login_id: string | null; name: string; name_ar: string; phone: string | null; app: boolean; is_driver: boolean; available: boolean; driver_branch_ids: string[]; vehicle: string | null; licence_expiry: string | null; pickups: number }>(
      `SELECT s.id, s.login_id, s.name, s.name_ar, s.phone, (s.login_enabled AND s.login_id IS NOT NULL) AS app, s.is_driver, s.available, s.driver_branch_ids, s.vehicle,
              to_char(s.licence_expiry, 'YYYY-MM-DD') AS licence_expiry,
              (SELECT count(*)::int FROM shop_returns x WHERE x.staff_id = s.id AND x.status = 'accepted') AS pickups
         FROM company_staff s WHERE s.company_id = $1 AND s.status = 'active' ORDER BY s.name`,
      [user.companyId],
    );
    const today = qatarDay(new Date());
    const photos = await staffPhotos(db, staff.filter((s) => s.is_driver).map((s) => s.id));
    const members = staff.map((s) => ({
      id: s.id,
      employeeId: s.login_id,
      name: s.name,
      nameAr: s.name_ar || null,
      phone: s.phone,
      appLogin: s.app,
      current: s.id === r.staff_id,
      /** Delivery 7: false for a driver whose licence has expired (LICENCE_EXPIRED: shown, greyed out) */
      assignable: !licenceBlocks(s, today),
      /** The returns they're collecting now */
      pickups: s.pickups,
      driver: {
        isDriver: s.is_driver,
        available: s.is_driver && s.available,
        servesBranch: s.is_driver && (!s.driver_branch_ids?.length || !r.branch_id || s.driver_branch_ids.includes(r.branch_id)),
        vehicle: s.is_driver ? s.vehicle : null,
        licence: s.is_driver ? licenceState(s.licence_expiry, today) : null,
        /** After delivery 8: a driver's photo ({ url, updatedAt }; null: none, or not a driver) */
        photo: s.is_driver ? photoOf(photos.get(s.id), `/api/v1/team/${s.id}/driver/photo`) : null,
      },
    }));
    const suits = (m: (typeof members)[number]) => Number(m.driver.available && m.driver.servesBranch) * 2 + Number(m.driver.isDriver);
    members.sort((a, b) => Number(b.assignable) - Number(a.assignable) || suits(b) - suits(a) || a.pickups - b.pickups || a.name.localeCompare(b.name));
    return ok({ members });
  },
  { ...shopOnly, empty: { members: [] } },
);

// GET /api/v1/shop/returns/:id/files/:fileId -> one of the customer's photos of the problem
export const fileRoute = route<{ id: string; fileId: string }>(async ({ params, user }) => {
  const own = UUID.test(params.id)
    ? await queryOne(`SELECT 1 FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id JOIN shop_stores ss ON ss.key = o.store_key WHERE r.id = $1 AND ${OWN}`, [
        params.id,
        user.companyId,
        branchScope(user),
      ])
    : null;
  if (!own) throw notFound();
  const file = await bookingFileFor(db, params.id, params.fileId, "shop_return");
  const body = await getPrivate(file.storage_key);
  if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return fileResponse(file, body);
}, shopOnly);
