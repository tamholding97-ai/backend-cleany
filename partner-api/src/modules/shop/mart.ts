import { z } from "zod";
import {
  branchById,
  branchCreateBody,
  branchPatchBody,
  createBranch,
  createSubcategory,
  removeBranch,
  removeSubcategory,
  saveStoreCategories,
  serviceAreas,
  storeBranches,
  storeCategories,
  storeCategoriesBody,
  storeReadiness,
  subcategoryById,
  subcategoryCreateBody,
  subcategoryPatchBody,
  updateBranch,
  updateSubcategory,
} from "@cleany/server/mart";
import { storeLive } from "@cleany/server/shop";
import { db, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { myStore, myStores } from "./products";

// Cleany Mart, step 1 (docs/mart/README.md), in a partner shop's company dashboard -> Shop: its shops' status (Cleany
// makes a shop active once it's ready: what's missing is listed), its branches (where it delivers from: an order goes
// to the first branch whose delivery zones cover the address's area) and its own categories (chosen from Cleany's
// list, in its order, some hidden) with its subcategories. Cleany's team can change the same in the main dashboard.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const shopOnly = { shopOnly: true } as const;
const storeQuery = z.object({ store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()) });

/** The shop a call means: `store` (one of the company's), or its first */
async function theStore(user: AuthUser, key?: string) {
  if (key) return myStore(user, key);
  const first = (await myStores(user))[0];
  if (!first) throw new AppError("STORE_NOT_FOUND", "This company runs no shop on Cleany");
  return first;
}
const myKeys = async (user: AuthUser) => (await myStores(user)).map((s) => s.key);

// GET /api/v1/shop/stores -> [{ key, nameEn, nameAr, status, statusReason, statusAt, live, readiness: { ready, missing, checks }, branches, products }]
// the company's shops and where each stands: setup (Cleany makes it active once nothing is `missing`) · active (in the
// app while `live`) · suspended · closed
export const storesRoute = route(
  async ({ user }) => {
    const rows = await queryRows<{ key: string; name_en: string; name_ar: string; status: string; status_reason: string; status_at: Date | null; live: boolean; branches: number; products: number }>(
      `SELECT s.key, s.name_en, s.name_ar, s.status, s.status_reason, s.status_at, ${storeLive("s")} AS live,
              (SELECT count(*)::int FROM shop_branches b WHERE b.store_key = s.key AND b.deleted_at IS NULL) AS branches,
              (SELECT count(*)::int FROM shop_products p WHERE p.store_key = s.key AND p.deleted_at IS NULL) AS products
         FROM shop_stores s WHERE s.company_id = $1 AND s.deleted_at IS NULL ORDER BY s.sort_order, s.name_en`,
      [user.companyId],
    );
    return ok(
      await Promise.all(
        rows.map(async (r) => ({
          key: r.key,
          nameEn: r.name_en,
          nameAr: r.name_ar || r.name_en,
          status: r.status,
          /** Why Cleany suspended or closed it (null: no reason given) */
          statusReason: r.status_reason || null,
          statusAt: r.status_at?.toISOString() ?? null,
          /** In the customer app now */
          live: r.live,
          /** What it needs before Cleany can make it active: company (onboarded and active), branch, products (one on, in stock), logo */
          readiness: await storeReadiness(db, r.key),
          branches: r.branches,
          products: r.products,
        })),
      ),
    );
  },
  { ...shopOnly, empty: [] },
);

// GET /api/v1/shop/areas -> [{ key, nameEn, nameAr }] the areas Cleany serves (a branch's area and delivery zones)
export const areasRoute = route(async () => ok(await serviceAreas(db)), { ...shopOnly, empty: [] });

// ---------------------------------------------------------------- branches

// GET /api/v1/shop/branches?store -> [{ id, store, nameEn, nameAr, area, address, location, phone, zones, opensAt, closesAt, openNow, prepMinutes, main,
//   sortOrder, active, openOrders, orders }] the shop's branches (`store`: one of the company's; none: its first), the main one first
export const branchesRoute = route(
  async ({ req, user }) => {
    const store = await theStore(user, parseQuery(req, storeQuery).store);
    return ok(await storeBranches(db, store.key));
  },
  { ...shopOnly, empty: [] },
);

// POST /api/v1/shop/branches { store, nameEn, nameAr?, area?, address?, location?: { lat, lng }, phone?, zones?, opensAt?, closesAt?, prepMinutes?, main?,
//   sortOrder?, active? } -> 201 the branch (a shop's first one is its main one) · STORE_NOT_FOUND · AREA_NOT_FOUND
export const createBranchRoute = route(async ({ req, user }) => {
  const b = await parseBody(req, branchCreateBody);
  await myStore(user, b.store);
  const id = await withTransaction((tx) => createBranch(tx, b.store, b));
  return created(await branchById(db, id));
}, shopOnly);

// PATCH /api/v1/shop/branches/:id { any of the fields but the shop } -> the branch · BRANCH_NOT_FOUND · AREA_NOT_FOUND
export const updateBranchRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, branchPatchBody);
  const cur = await branchById(db, params.id, await myKeys(user));
  await withTransaction((tx) => updateBranch(tx, cur, b));
  return ok(await branchById(db, cur.id));
}, shopOnly);

// DELETE /api/v1/shop/branches/:id -> { ok } · BRANCH_BUSY (orders under way from it)
export const removeBranchRoute = route<{ id: string }>(async ({ params, user }) => {
  const cur = await branchById(db, params.id, await myKeys(user));
  await withTransaction((tx) => removeBranch(tx, cur));
  return ok({ ok: true });
}, shopOnly);

// ---------------------------------------------------------------- the shop's categories and subcategories

async function categoriesView(storeKey: string) {
  const [mine, cleany] = await Promise.all([
    storeCategories(db, storeKey),
    queryRows<{ key: string; name_en: string; name_ar: string; icon: string; tint: string }>(`SELECT key, name_en, name_ar, icon, tint FROM shop_categories WHERE is_active ORDER BY sort_order, name_en`),
  ]);
  return {
    store: storeKey,
    /** The shop's categories in its order, with their subcategories */
    categories: mine,
    /** Cleany's list: the categories a shop can choose (only cleaning products, tools and equipment) */
    cleany: cleany.map((c) => ({ key: c.key, nameEn: c.name_en, nameAr: c.name_ar || c.name_en, icon: c.icon, tint: c.tint })),
  };
}

// GET /api/v1/shop/store-categories?store -> { store, categories: [{ key, nameEn, nameAr, icon, tint, chosen, hidden, cleanyOff, products, allProducts,
//   subcategories: [{ id, category, nameEn, nameAr, sortOrder, active, products }] }], cleany: [{ key, nameEn, nameAr, icon, tint }] }
export const storeCategoriesRoute = route(
  async ({ req, user }) => ok(await categoriesView((await theStore(user, parseQuery(req, storeQuery).store)).key)),
  { ...shopOnly, empty: { store: null, categories: [], cleany: [] } },
);

// PUT /api/v1/shop/store-categories?store { categories: [{ key, hidden? }] in the shop's order } -> as GET · SHOP_CATEGORY_NOT_FOUND
//   · CATEGORY_IN_USE { categories } (one its products are in left out: keep it, hidden if need be)
export const saveStoreCategoriesRoute = route(async ({ req, user }) => {
  const store = await theStore(user, parseQuery(req, storeQuery).store);
  const b = await parseBody(req, storeCategoriesBody);
  await withTransaction((tx) => saveStoreCategories(tx, store.key, b));
  return ok(await categoriesView(store.key));
}, shopOnly);

// POST /api/v1/shop/subcategories { store, category, nameEn, nameAr?, sortOrder?, active? } -> 201 the subcategory (its category becomes one of the
//   shop's, at the end, if it wasn't) · SHOP_CATEGORY_NOT_FOUND
export const createSubcategoryRoute = route(async ({ req, user }) => {
  const b = await parseBody(req, subcategoryCreateBody);
  await myStore(user, b.store);
  const id = await withTransaction((tx) => createSubcategory(tx, b));
  return created(await subcategoryById(db, id));
}, shopOnly);

// PATCH /api/v1/shop/subcategories/:id { nameEn?, nameAr?, sortOrder?, active? } -> the subcategory · SUBCATEGORY_NOT_FOUND
export const updateSubcategoryRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, subcategoryPatchBody);
  const cur = await subcategoryById(db, params.id, await myKeys(user));
  await updateSubcategory(db, cur.id, b);
  return ok(await subcategoryById(db, cur.id));
}, shopOnly);

// DELETE /api/v1/shop/subcategories/:id -> { ok } (its products stay, in the category)
export const removeSubcategoryRoute = route<{ id: string }>(async ({ params, user }) => {
  const cur = await subcategoryById(db, params.id, await myKeys(user));
  await withTransaction((tx) => removeSubcategory(tx, cur.id));
  return ok({ ok: true });
}, shopOnly);
