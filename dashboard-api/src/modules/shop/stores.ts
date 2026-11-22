import { z } from "zod";
import { CLEANY_STORE, readShopSettings, STORE_KEY, storeHours } from "@cleany/rules/shop";
import { shopOpen, STORE_SELECT, type StoreRow } from "@cleany/server/shop";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { picturesFor } from "@/modules/attachments/attachments.service";

// Cleany Shop -> Shops (shop.view; changes shop.manage), C170: the shops in the customer app's Shop tab, in the order
// shown. Cleany's own shop (`cleany`, run by Cleany's company) and partner shops such as Lulu, each run by one partner
// company: its owners and managers accept its orders and deliver them with their own team in the Team app, and Cleany's
// order fee (the shop's commission of the products) comes from the company's wallet when it accepts one. A shop's
// logo and cover: POST /api/v1/attachments (ownerType shop_store, purpose logo or cover, the shop's `uuid`). Its
// delivery settings: GET / PUT /api/v1/shop/settings?store=…

const notFound = () => new AppError("STORE_NOT_FOUND", "This shop doesn't exist");

interface Row extends StoreRow {
  company_kind: string | null;
  products: number;
  open_orders: number;
  orders: number;
}

const SELECT = `SELECT x.*, co2.kind AS company_kind,
                       (SELECT count(*)::int FROM shop_products p WHERE p.store_key = x.key AND p.deleted_at IS NULL) AS products,
                       (SELECT count(*)::int FROM shop_orders o WHERE o.store_key = x.key AND o.status NOT IN ('delivered', 'cancelled')) AS open_orders,
                       (SELECT count(*)::int FROM shop_orders o WHERE o.store_key = x.key) AS orders
                  FROM (${STORE_SELECT}) x LEFT JOIN companies co2 ON co2.id = x.run_by`;

async function present(rows: Row[]) {
  const [pics, on] = await Promise.all([picturesFor("shop_store", rows.map((r) => r.id)), shopOpen(db)]);
  const now = new Date();
  return rows.map((r) => {
    const hours = storeHours({ active: on && r.is_active, opensAt: r.opens_at, closesAt: r.closes_at, now });
    return {
      /** For its logo and cover (attachments) */
      uuid: r.id,
      /** The id the app sees ("lulu") */
      key: r.key,
      cleany: r.key === CLEANY_STORE,
      /** The company that runs it (Cleany's own for Cleany's shop) */
      company: r.run_by ? { id: r.run_by, nameEn: r.company_en, nameAr: r.company_ar, kind: r.company_kind } : null,
      nameEn: r.name_en,
      nameAr: r.name_ar,
      taglineEn: r.tagline_en,
      taglineAr: r.tagline_ar,
      promoEn: r.promo_en,
      promoAr: r.promo_ar,
      tagsEn: r.tags_en,
      tagsAr: r.tags_ar,
      etaMin: r.eta_min,
      etaMax: r.eta_max,
      minOrder: Number(r.min_order),
      commissionPct: Number(r.commission_pct),
      /** Ordering hours, Qatar time ("08:00"; both null: all day) */
      opensAt: r.opens_at,
      closesAt: r.closes_at,
      sortOrder: r.sort_order,
      active: r.is_active,
      /** Taking orders now (the Shop switch, the shop on, its hours) */
      openNow: hours.open,
      logo: pics.get(r.id)?.logo ?? null,
      cover: pics.get(r.id)?.cover ?? null,
      products: r.products,
      openOrders: r.open_orders,
      orders: r.orders,
      /** Its delivery settings (Cleany's shop: the Delivery page's) */
      settings: r.key === CLEANY_STORE ? null : readShopSettings(r.settings),
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    };
  });
}

async function one(key: string) {
  const r = await queryOne<Row>(`${SELECT} WHERE x.key = $1`, [key]);
  if (!r) throw notFound();
  return (await present([r]))[0];
}

// GET /api/v1/shop/stores -> [{ uuid, key, cleany, company, nameEn, nameAr, taglineEn, taglineAr, promoEn, promoAr, tagsEn, tagsAr, etaMin, etaMax,
//   minOrder, commissionPct, opensAt, closesAt, sortOrder, active, openNow, logo, cover, products, openOrders, orders, settings }] in the app's order
export const listRoute = route(async () => ok(await present(await queryRows<Row>(`${SELECT} ORDER BY x.sort_order, x.name_en`))), { permission: "shop.view" });

// GET /api/v1/shop/stores/:key -> the shop
export const detailRoute = route<{ key: string }>(async ({ params }) => ok(await one(params.key)), { permission: "shop.view" });

const text = (max: number) => z.string().trim().max(max);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "A time like 08:00");
const tags = z.array(z.string().trim().min(1).max(24)).max(8);
const fields = {
  nameEn: text(80).min(1, "Write the English name"),
  nameAr: text(80).default(""),
  taglineEn: text(120).default(""),
  taglineAr: text(120).default(""),
  promoEn: text(40).default(""),
  promoAr: text(40).default(""),
  tagsEn: tags.default([]),
  tagsAr: tags.default([]),
  etaMin: z.number().int().min(0).max(1440).nullable().default(null),
  etaMax: z.number().int().min(0).max(1440).nullable().default(null),
  minOrder: z.number().min(0).max(100_000).default(0),
  commissionPct: z.number().min(0).max(100).optional(),
  opensAt: time.nullable().default(null),
  closesAt: time.nullable().default(null),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  active: z.boolean().default(true),
};
const createBody = z.object({
  /** The id the app sees: lower-case letters, digits and dashes ("lulu", "al-meera") */
  key: z.string().trim().toLowerCase().regex(STORE_KEY, "Lower-case letters, digits and dashes, starting with a letter"),
  /** The partner company that runs it */
  companyId: z.string().uuid(),
  ...fields,
});
const patchBody = z.object({ companyId: z.string().uuid(), ...fields }).partial();

function check(v: { etaMin?: number | null; etaMax?: number | null; opensAt?: string | null; closesAt?: string | null }) {
  if ((v.etaMin === null) !== (v.etaMax === null)) throw new AppError("VALIDATION_ERROR", "etaMax: Give both delivery times, or neither");
  if (v.etaMin != null && v.etaMax != null && v.etaMax < v.etaMin) throw new AppError("VALIDATION_ERROR", "etaMax: At least the shortest time");
  if ((v.opensAt === null) !== (v.closesAt === null)) throw new AppError("VALIDATION_ERROR", "closesAt: Give both hours, or neither (all day)");
  if (v.opensAt && v.opensAt === v.closesAt) throw new AppError("VALIDATION_ERROR", "closesAt: Different from the opening time");
}

/** A partner company that can run a shop (COMPANY_NOT_FOUND otherwise); its commission is the shop's first one */
async function partnerCompany(id: string) {
  const c = await queryOne<{ id: string; name_en: string; commission_pct: string }>(`SELECT id, name_en, commission_pct FROM companies WHERE id = $1 AND kind = 'partner' AND deleted_at IS NULL`, [id]);
  if (!c) throw new AppError("COMPANY_NOT_FOUND", "Choose a partner company");
  return c;
}

// POST /api/v1/shop/stores { key, companyId, nameEn, nameAr?, taglineEn?, taglineAr?, promoEn?, promoAr?, tagsEn?, tagsAr?, etaMin?, etaMax?, minOrder?,
//   commissionPct? (the company's by default), opensAt?, closesAt?, sortOrder?, active? } -> 201 the shop · STORE_KEY_TAKEN · COMPANY_NOT_FOUND
export const createRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, createBody);
    check(b);
    if (b.key === CLEANY_STORE || (await queryOne(`SELECT 1 FROM shop_stores WHERE key = $1`, [b.key]))) throw new AppError("STORE_KEY_TAKEN", "Another shop has this id");
    const company = await partnerCompany(b.companyId);
    const pct = b.commissionPct ?? Number(company.commission_pct);
    await queryOne(
      `INSERT INTO shop_stores (key, company_id, name_en, name_ar, tagline_en, tagline_ar, promo_en, promo_ar, tags_en, tags_ar, eta_min, eta_max, min_order, commission_pct, opens_at, closes_at, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
      [b.key, company.id, b.nameEn, b.nameAr, b.taglineEn, b.taglineAr, b.promoEn, b.promoAr, b.tagsEn, b.tagsAr, b.etaMin, b.etaMax, b.minOrder, pct, b.opensAt, b.closesAt, b.sortOrder, b.active],
    );
    await audit(req, user.id, { action: "shop_store.create", entityType: "shop_store", entityId: b.key, summary: `${b.nameEn} · run by ${company.name_en} · ${pct}% fee` });
    return created(await one(b.key));
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/stores/:key { any of the fields, companyId? } -> the shop · STORE_HAS_ORDERS (another company, once it has orders)
//   · CLEANY_STORE (Cleany's shop stays Cleany's company's)
export const updateRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, patchBody);
    const cur = await one(params.key);
    check({
      etaMin: b.etaMin === undefined ? cur.etaMin : b.etaMin,
      etaMax: b.etaMax === undefined ? cur.etaMax : b.etaMax,
      opensAt: b.opensAt === undefined ? cur.opensAt : b.opensAt,
      closesAt: b.closesAt === undefined ? cur.closesAt : b.closesAt,
    });
    if (b.companyId !== undefined && b.companyId !== cur.company?.id) {
      if (cur.cleany) throw new AppError("CLEANY_STORE", "Cleany's shop is run by Cleany's own company");
      if (cur.orders > 0) throw new AppError("STORE_HAS_ORDERS", "This shop has orders: its company can't change");
      await partnerCompany(b.companyId);
    }
    const cols: Array<[string, unknown]> = [
      ["company_id", cur.cleany ? undefined : b.companyId],
      ["name_en", b.nameEn],
      ["name_ar", b.nameAr],
      ["tagline_en", b.taglineEn],
      ["tagline_ar", b.taglineAr],
      ["promo_en", b.promoEn],
      ["promo_ar", b.promoAr],
      ["tags_en", b.tagsEn],
      ["tags_ar", b.tagsAr],
      ["eta_min", b.etaMin],
      ["eta_max", b.etaMax],
      ["min_order", b.minOrder],
      ["commission_pct", cur.cleany ? undefined : b.commissionPct],
      ["opens_at", b.opensAt],
      ["closes_at", b.closesAt],
      ["sort_order", b.sortOrder],
      ["is_active", b.active],
    ];
    const set = cols.filter(([, v]) => v !== undefined);
    if (set.length) await queryOne(`UPDATE shop_stores SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE key = $1`, [cur.key, ...set.map(([, v]) => v)]);
    const changed = [
      b.active === undefined || b.active === cur.active ? null : b.active ? "on" : "off",
      b.commissionPct === undefined || b.commissionPct === cur.commissionPct || cur.cleany ? null : `fee ${cur.commissionPct}% → ${b.commissionPct}%`,
    ].filter(Boolean);
    await audit(req, user.id, { action: "shop_store.update", entityType: "shop_store", entityId: cur.key, summary: [b.nameEn ?? cur.nameEn, ...changed].join(" · ") });
    return ok(await one(cur.key));
  },
  { permission: "shop.manage" },
);

// DELETE /api/v1/shop/stores/:key -> { ok } (gone from the app: its products off and out of the baskets; its orders kept)
//   · STORE_BUSY (orders still under way) · CLEANY_STORE
export const removeRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const cur = await one(params.key);
    if (cur.cleany) throw new AppError("CLEANY_STORE", "Cleany's shop can't be removed: switch it off instead");
    if (cur.openOrders > 0) throw new AppError("STORE_BUSY", "This shop has orders under way");
    await withTransaction(async (tx) => {
      await tx.query(`UPDATE shop_stores SET deleted_at = now(), is_active = false WHERE key = $1`, [cur.key]);
      await tx.query(`UPDATE shop_products SET is_active = false WHERE store_key = $1`, [cur.key]);
      await tx.query(`DELETE FROM shop_cart_lines l USING shop_products p WHERE p.id = l.product_id AND p.store_key = $1`, [cur.key]);
    });
    await audit(req, user.id, { action: "shop_store.delete", entityType: "shop_store", entityId: cur.key, summary: cur.nameEn });
    return ok({ ok: true });
  },
  { permission: "shop.manage" },
);

// GET /api/v1/shop/store-companies -> [{ id, nameEn, nameAr, partnerStatus, accountStatus, stores }] the partner companies a shop can be run by
export const companiesRoute = route(
  async () =>
    ok(
      (
        await queryRows<{ id: string; name_en: string; name_ar: string; partner_status: string; account_status: string; stores: number }>(
          `SELECT c.id, COALESCE(NULLIF(c.name_en, ''), c.legal_name) AS name_en, c.name_ar, c.partner_status, c.account_status,
                  (SELECT count(*)::int FROM shop_stores s WHERE s.company_id = c.id AND s.deleted_at IS NULL) AS stores
             FROM companies c WHERE c.kind = 'partner' AND c.deleted_at IS NULL ORDER BY 2`,
        )
      ).map((c) => ({ id: c.id, nameEn: c.name_en, nameAr: c.name_ar, partnerStatus: c.partner_status, accountStatus: c.account_status, stores: c.stores })),
    ),
  { permission: "shop.manage" },
);
