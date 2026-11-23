import { z } from "zod";
import { CLEANY_STORE, readShopSettings, STORE_KEY, STORE_STATUSES, storeHours, type StoreStatus } from "@cleany/rules/shop";
import { companyNotice } from "@cleany/rules/partners";
import { branchCreateBody, createBranch, storeReadiness } from "@cleany/server/mart";
import { checkStoreTimes, STORE_PROFILE_FIELDS } from "@cleany/server/shop-profile";
import { shopOpen, STORE_SELECT, type StoreRow } from "@cleany/server/shop";
import { audit } from "@/lib/audit";
import { db, isUniqueViolation, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { requirePermission } from "@/middleware/auth.middleware";
import { parseBody, route } from "@/middleware/route";
import { companyTaken, createShopCompany, shopCompanyBody } from "@/modules/partners/admin";
import { addEvent, later, noticeCompany } from "@/modules/partners/common";
import { picturesFor } from "@/modules/attachments/attachments.service";

// Cleany Shop -> Shops (shop.view; changes shop.manage), C170: the shops in the customer app's Shop tab, in the order
// shown. Cleany's own shop (`cleany`, run by Cleany's company) and partner shops such as Lulu, each run by one partner
// company: its owners and managers accept its orders and deliver them with their own team in the Team app, and Cleany's
// order fee (the shop's commission of the products) comes from the company's wallet when it accepts one. A shop's
// logo and cover: POST /api/v1/attachments (ownerType shop_store, purpose logo or cover, the shop's `uuid`). Its
// delivery settings: GET / PUT /api/v1/shop/settings?store=…
//
// Cleany Mart (step 1): a shop's status is Cleany's to set: setup (a new shop: its company adds its products, branches
// and categories) -> active (in the app) once it's ready (its company onboarded and active, a branch, a product in
// stock, a logo) -> suspended (out of the app for now: no new orders, the open ones go on) or closed; its company is
// told. Its branches and categories: /api/v1/shop/branches, /api/v1/shop/categories (modules/shop/mart.ts).
// Step 2: `reviewProducts` (a shop whose new products wait for Cleany's review: Products & stock -> To review).
// Step 3: `bigBrand` (one of the big brands: the app's Mart page shows them in a row near the top).

const notFound = () => new AppError("STORE_NOT_FOUND", "This shop doesn't exist");

interface Row extends StoreRow {
  company_kind: string | null;
  partner_status: string | null;
  account_status: string | null;
  products: number;
  open_orders: number;
  orders: number;
}

const SELECT = `SELECT x.*, co2.kind AS company_kind, co2.partner_status, co2.account_status,
                       (SELECT count(*)::int FROM shop_products p WHERE p.store_key = x.key AND p.deleted_at IS NULL) AS products,
                       (SELECT count(*)::int FROM shop_orders o WHERE o.store_key = x.key AND o.status NOT IN ('delivered', 'cancelled')) AS open_orders,
                       (SELECT count(*)::int FROM shop_orders o WHERE o.store_key = x.key) AS orders
                  FROM (${STORE_SELECT}) x LEFT JOIN companies co2 ON co2.id = x.run_by`;

async function present(rows: Row[]) {
  const [pics, on, ready] = await Promise.all([
    picturesFor("shop_store", rows.map((r) => r.id)),
    shopOpen(db),
    Promise.all(rows.map((r) => storeReadiness(db, r.key))),
  ]);
  const now = new Date();
  return rows.map((r, i) => {
    const hours = storeHours({ active: on && r.live, opensAt: r.opens_at, closesAt: r.closes_at, now });
    return {
      /** For its logo and cover (attachments) */
      uuid: r.id,
      /** The id the app sees ("lulu") */
      key: r.key,
      cleany: r.key === CLEANY_STORE,
      /** The company that runs it (Cleany's own for Cleany's shop) */
      company: r.run_by
        ? { id: r.run_by, nameEn: r.company_en, nameAr: r.company_ar, kind: r.company_kind, partnerStatus: r.partner_status, accountStatus: r.account_status }
        : null,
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
      /** setup · active · suspended · closed (Cleany sets it) */
      status: r.status,
      statusReason: r.status_reason || null,
      statusAt: r.status_at?.toISOString() ?? null,
      /** The status is active (kept for the dashboard's older screens) */
      active: r.status === "active",
      /** Its new products wait for Cleany's review before they show in the app */
      reviewProducts: r.review_products,
      /** One of the big brands: in the app's "Big brands near you" row (Mart step 3) */
      bigBrand: r.big_brand,
      /** In the customer app now: active, and its company onboarded and active */
      live: r.live,
      /** What it needs before it can be made active (company, branch, products, logo, annex: its company's Cleany Mart annex in force) */
      readiness: ready[i],
      /** Taking orders now (the Shop switch, the shop in the app, its hours) */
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
//   minOrder, commissionPct, opensAt, closesAt, sortOrder, status, statusReason, statusAt, active, live, readiness, openNow, logo, cover, products,
//   openOrders, orders, settings }] in the app's order
export const listRoute = route(async () => ok(await present(await queryRows<Row>(`${SELECT} ORDER BY x.sort_order, x.name_en`))), { permission: "shop.view" });

// GET /api/v1/shop/stores/:key -> the shop
export const detailRoute = route<{ key: string }>(async ({ params }) => ok(await one(params.key)), { permission: "shop.view" });

const fields = {
  ...STORE_PROFILE_FIELDS,
  commissionPct: z.number().min(0).max(100).optional(),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  /** Its new products wait for Cleany's review before they show */
  reviewProducts: z.boolean().default(false),
  /** One of the big brands (the app's Mart page shows them in a row) */
  bigBrand: z.boolean().default(false),
};
/** The status (PATCH only: a new shop starts in setup); `active` true/false is kept for older callers: active · suspended */
const statusFields = {
  status: z.enum(STORE_STATUSES).optional(),
  /** Why (suspended or closed): shown to the shop's company */
  statusReason: z.string().trim().max(500).optional(),
  active: z.boolean().optional(),
};
const createBody = z
  .object({
    /** The id the app sees: lower-case letters, digits and dashes ("lulu", "al-meera") */
    key: z.string().trim().toLowerCase().regex(STORE_KEY, "Lower-case letters, digits and dashes, starting with a letter"),
    /** The partner company that runs it */
    companyId: z.string().uuid().optional(),
    /** Mart step 6 (shop.add): a new company that only runs this shop, added with it (approved; its owner invited) */
    company: shopCompanyBody.optional(),
    /** Its first branch (where it delivers from) */
    branch: branchCreateBody.omit({ store: true }).optional(),
    ...fields,
    active: z.boolean().optional(),
  })
  .refine((b) => Boolean(b.companyId) !== Boolean(b.company), { message: "companyId: Choose the company, or add a new one", path: ["companyId"] });
const patchBody = z.object({ companyId: z.string().uuid(), ...fields }).partial().extend(statusFields);

const check = checkStoreTimes;

/** A partner company that can run a shop (COMPANY_NOT_FOUND otherwise); its commission is the shop's first one */
async function partnerCompany(id: string, q?: Queryable) {
  const c = await queryOne<{ id: string; name_en: string; commission_pct: string }>(
    `SELECT id, name_en, commission_pct FROM companies WHERE id = $1 AND kind = 'partner' AND deleted_at IS NULL`,
    [id],
    q,
  );
  if (!c) throw new AppError("COMPANY_NOT_FOUND", "Choose a partner company");
  return c;
}

// POST /api/v1/shop/stores { key, companyId | company, branch?, nameEn, nameAr?, taglineEn?, taglineAr?, promoEn?, promoAr?, tagsEn?, tagsAr?, etaMin?,
//   etaMax?, minOrder?, commissionPct? (the company's by default), opensAt?, closesAt?, sortOrder? } -> 201 the shop, in setup (make it active once
//   it's ready). Mart step 6: `company` (shop.add) adds a new company that only runs this shop, approved, its owner invited by email; `branch`
//   its first branch. The company is told (shop_added). · STORE_KEY_TAKEN · COMPANY_NOT_FOUND · EMAIL_IN_USE · CR_TAKEN · AREA_NOT_FOUND
export const createRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, createBody);
    check(b);
    if (b.company) requirePermission(user, "shop.add");
    if (b.key === CLEANY_STORE || (await queryOne(`SELECT 1 FROM shop_stores WHERE key = $1`, [b.key]))) throw new AppError("STORE_KEY_TAKEN", "Another shop has this id");
    let company: { id: string; name_en: string; commission_pct: string } | undefined;
    let pct = 0;
    let after: Array<(() => Promise<unknown>) | null | undefined> = [];
    try {
      after = await withTransaction(async (tx) => {
        let welcome: (() => Promise<unknown>) | null = null;
        if (b.company) {
          const made = await createShopCompany(tx, user, b.company);
          welcome = made.welcome;
          company = await partnerCompany(made.id, tx);
        } else company = await partnerCompany(b.companyId!, tx);
        pct = b.commissionPct ?? Number(company.commission_pct);
        await tx.query(
          `INSERT INTO shop_stores (key, company_id, name_en, name_ar, tagline_en, tagline_ar, promo_en, promo_ar, tags_en, tags_ar, eta_min, eta_max, min_order, commission_pct, opens_at, closes_at, sort_order, review_products, big_brand, status, status_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, 'setup', now())`,
          [b.key, company.id, b.nameEn, b.nameAr, b.taglineEn, b.taglineAr, b.promoEn, b.promoAr, b.tagsEn, b.tagsAr, b.etaMin, b.etaMax, b.minOrder, pct, b.opensAt, b.closesAt, b.sortOrder, b.reviewProducts, b.bigBrand],
        );
        if (b.branch) await createBranch(tx, b.key, b.branch);
        await addEvent(tx, user, { companyId: company.id, kind: "shop_added", data: { store: b.key, nameEn: b.nameEn, commissionPct: pct } });
        // A new company's owner gets the welcome email: the shop is in its bell only
        const told = await noticeCompany(tx, company.id, companyNotice("shop_added", { company: { en: b.nameEn, ar: b.nameAr || b.nameEn } }), { store: b.key }, { email: !b.company });
        return [welcome, told];
      });
    } catch (error) {
      if (isUniqueViolation(error) && String((error as { constraint?: string }).constraint ?? "").includes("shop_stores")) {
        throw new AppError("STORE_KEY_TAKEN", "Another shop has this id");
      }
      companyTaken(error);
    }
    later(...after);
    await audit(req, user.id, {
      action: b.company ? "shop_store.create_with_company" : "shop_store.create",
      entityType: "shop_store",
      entityId: b.key,
      summary: `${b.nameEn} · run by ${company!.name_en}${b.company ? " (new company)" : ""} · ${pct}% fee`,
    });
    return created(await one(b.key));
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/stores/:key { any of the fields, companyId?, status?, statusReason? } -> the shop · STORE_HAS_ORDERS (another company, once it
//   has orders) · CLEANY_STORE (Cleany's shop stays Cleany's company's) · STORE_NOT_READY { missing } (made active before it's ready)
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
      ["review_products", b.reviewProducts],
      ["big_brand", b.bigBrand],
    ];
    const status: StoreStatus | undefined = b.status ?? (b.active === undefined ? undefined : b.active ? "active" : "suspended");
    const moved = status !== undefined && status !== cur.status;
    if (moved && status === "active") {
      const ready = await storeReadiness(db, cur.key);
      if (!ready.ready) throw new AppError("STORE_NOT_READY", `Not ready to be active: ${ready.missing.join(", ")}`, 400, { missing: ready.missing });
    }
    if (moved) cols.push(["status", status], ["status_at", new Date()], ["status_reason", status === "active" ? "" : (b.statusReason ?? "")]);
    else if (b.statusReason !== undefined) cols.push(["status_reason", b.statusReason]);
    const set = cols.filter(([, v]) => v !== undefined);
    await withTransaction(async (tx) => {
      if (set.length) await tx.query(`UPDATE shop_stores SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE key = $1`, [cur.key, ...set.map(([, v]) => v)]);
      // Its company is told (its bell and the Team app)
      if (moved && !cur.cleany && cur.company) await tellCompany(tx, cur.company.id, cur, status!, b.statusReason ?? "");
    });
    const changed = [
      moved ? `${cur.status} → ${status}${b.statusReason ? ` (${b.statusReason})` : ""}` : null,
      b.commissionPct === undefined || b.commissionPct === cur.commissionPct || cur.cleany ? null : `fee ${cur.commissionPct}% → ${b.commissionPct}%`,
    ].filter(Boolean);
    await audit(req, user.id, { action: "shop_store.update", entityType: "shop_store", entityId: cur.key, summary: [b.nameEn ?? cur.nameEn, ...changed].join(" · ") });
    return ok(await one(cur.key));
  },
  { permission: "shop.manage" },
);

/** The shop's company told its shop's new status (its bell; the Team app's push) */
async function tellCompany(tx: Queryable, companyId: string, store: { key: string; nameEn: string; nameAr: string }, status: StoreStatus, reason: string) {
  const name = { en: store.nameEn, ar: store.nameAr || store.nameEn };
  const why = { en: reason ? ` ${reason}` : "", ar: reason ? ` ${reason}` : "" };
  const text = {
    setup: { title: { en: "Shop back in setup", ar: "المتجر قيد الإعداد" }, body: { en: `${name.en} is out of the Cleany app while it's set up.${why.en}`, ar: `${name.ar} خارج تطبيق كليني أثناء إعداده.${why.ar}` } },
    active: { title: { en: "Your shop is live", ar: "متجرك متاح الآن" }, body: { en: `${name.en} is in the Cleany app and takes orders.`, ar: `${name.ar} متاح في تطبيق كليني ويستقبل الطلبات.` } },
    suspended: { title: { en: "Shop suspended", ar: "تم إيقاف المتجر مؤقتًا" }, body: { en: `${name.en} is out of the Cleany app for now: no new orders, the open ones go on.${why.en}`, ar: `${name.ar} خارج تطبيق كليني مؤقتًا: لا طلبات جديدة، وتستمر الطلبات الحالية.${why.ar}` } },
    closed: { title: { en: "Shop closed", ar: "تم إغلاق المتجر" }, body: { en: `${name.en} is closed on Cleany: no new orders, the open ones go on.${why.en}`, ar: `${name.ar} مغلق على كليني: لا طلبات جديدة، وتستمر الطلبات الحالية.${why.ar}` } },
  }[status];
  await tx.query(`INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, 'shop_status', $2, $3, $4, $5, $6)`, [
    companyId,
    text.title.en,
    text.title.ar,
    text.body.en,
    text.body.ar,
    JSON.stringify({ store: store.key, status }),
  ]);
}

// DELETE /api/v1/shop/stores/:key -> { ok } (gone from the app: its products off and out of the baskets; its orders kept)
//   · STORE_BUSY (orders still under way) · CLEANY_STORE
export const removeRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const cur = await one(params.key);
    if (cur.cleany) throw new AppError("CLEANY_STORE", "Cleany's shop can't be removed: switch it off instead");
    if (cur.openOrders > 0) throw new AppError("STORE_BUSY", "This shop has orders under way");
    await withTransaction(async (tx) => {
      await tx.query(`UPDATE shop_stores SET deleted_at = now(), status = 'closed', status_at = now() WHERE key = $1`, [cur.key]);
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
