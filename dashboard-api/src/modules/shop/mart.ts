import { z } from "zod";
import { CLEANY_STORE } from "@cleany/rules/shop";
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
  subcategoryById,
  subcategoryCreateBody,
  subcategoryPatchBody,
  updateBranch,
  updateSubcategory,
} from "@cleany/server/mart";
import { storeByKey } from "@cleany/server/shop";
import { audit } from "@/lib/audit";
import { db, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Cleany Mart, step 1 (docs/mart/README.md), in Cleany Shop -> Shops (shop.view; changes shop.manage): any shop's
// branches (where it delivers from: an order goes to the first branch whose delivery zones cover the address's area)
// and its own categories (chosen from Cleany's list, in its order, some hidden) with its subcategories. A partner's
// company keeps the same in its company dashboard -> Shop; Cleany's team keeps Cleany's own shop's here.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const storeQuery = z.object({ store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).default(CLEANY_STORE)) });

async function theStore(key: string) {
  const s = await storeByKey(db, key);
  if (!s) throw new AppError("STORE_NOT_FOUND", "This shop doesn't exist");
  return s;
}

// GET /api/v1/shop/areas -> [{ key, nameEn, nameAr }] the areas Cleany serves (a branch's area and delivery zones)
export const areasRoute = route(async () => ok(await serviceAreas(db)), { permission: "shop.view" });

// ---------------------------------------------------------------- branches

// GET /api/v1/shop/branches?store (none: Cleany's) -> [{ id, store, nameEn, nameAr, area, address, location, phone, zones, opensAt, closesAt, openNow,
//   prepMinutes, main, sortOrder, active, openOrders, orders }] the main one first
export const branchesRoute = route(async ({ req }) => ok(await storeBranches(db, (await theStore(parseQuery(req, storeQuery).store)).key)), { permission: "shop.view" });

// POST /api/v1/shop/branches { store, nameEn, nameAr?, area?, address?, location?: { lat, lng }, phone?, zones?, opensAt?, closesAt?, prepMinutes?, main?,
//   sortOrder?, active? } -> 201 the branch (a shop's first one is its main one) · STORE_NOT_FOUND · AREA_NOT_FOUND
export const createBranchRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, branchCreateBody);
    const store = await theStore(b.store);
    const id = await withTransaction((tx) => createBranch(tx, store.key, b));
    await audit(req, user.id, { action: "shop_branch.create", entityType: "shop_branch", entityId: id, summary: `${store.name_en} · ${b.nameEn}` });
    return created(await branchById(db, id));
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/branches/:id { any of the fields but the shop } -> the branch · BRANCH_NOT_FOUND · AREA_NOT_FOUND
export const updateBranchRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, branchPatchBody);
    const cur = await branchById(db, params.id);
    await withTransaction((tx) => updateBranch(tx, cur, b));
    const after = await branchById(db, cur.id);
    const changed = [cur.active === after.active ? null : after.active ? "on" : "off", cur.main === after.main ? null : after.main ? "main" : null].filter(Boolean);
    await audit(req, user.id, { action: "shop_branch.update", entityType: "shop_branch", entityId: cur.id, summary: [`${cur.store} · ${after.nameEn}`, ...changed].join(" · ") });
    return ok(after);
  },
  { permission: "shop.manage" },
);

// DELETE /api/v1/shop/branches/:id -> { ok } · BRANCH_BUSY (orders under way from it)
export const removeBranchRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const cur = await branchById(db, params.id);
    await withTransaction((tx) => removeBranch(tx, cur));
    await audit(req, user.id, { action: "shop_branch.delete", entityType: "shop_branch", entityId: cur.id, summary: `${cur.store} · ${cur.nameEn}` });
    return ok({ ok: true });
  },
  { permission: "shop.manage" },
);

// ---------------------------------------------------------------- the shop's categories and subcategories

async function categoriesView(storeKey: string) {
  const [mine, cleany] = await Promise.all([
    storeCategories(db, storeKey),
    queryRows<{ key: string; name_en: string; name_ar: string; icon: string; tint: string }>(`SELECT key, name_en, name_ar, icon, tint FROM shop_categories WHERE is_active ORDER BY sort_order, name_en`),
  ]);
  return { store: storeKey, categories: mine, cleany: cleany.map((c) => ({ key: c.key, nameEn: c.name_en, nameAr: c.name_ar || c.name_en, icon: c.icon, tint: c.tint })) };
}

// GET /api/v1/shop/store-categories?store (none: Cleany's) -> { store, categories: [{ key, nameEn, nameAr, icon, tint, chosen, hidden, cleanyOff, products,
//   allProducts, subcategories }], cleany: [{ key, nameEn, nameAr, icon, tint }] } the shop's categories in its order, and Cleany's list to choose from
export const storeCategoriesRoute = route(async ({ req }) => ok(await categoriesView((await theStore(parseQuery(req, storeQuery).store)).key)), { permission: "shop.view" });

// PUT /api/v1/shop/store-categories?store { categories: [{ key, hidden? }] in the shop's order } -> as GET · SHOP_CATEGORY_NOT_FOUND
//   · CATEGORY_IN_USE { categories } (one its products are in left out)
export const saveStoreCategoriesRoute = route(
  async ({ req, user }) => {
    const store = await theStore(parseQuery(req, storeQuery).store);
    const b = await parseBody(req, storeCategoriesBody);
    await withTransaction((tx) => saveStoreCategories(tx, store.key, b));
    await audit(req, user.id, { action: "shop_store.categories", entityType: "shop_store", entityId: store.key, summary: `${store.name_en} · ${b.categories.map((c) => c.key + (c.hidden ? " (hidden)" : "")).join(", ")}` });
    return ok(await categoriesView(store.key));
  },
  { permission: "shop.manage" },
);

// POST /api/v1/shop/subcategories { store, category, nameEn, nameAr?, sortOrder?, active? } -> 201 the subcategory · SHOP_CATEGORY_NOT_FOUND
export const createSubcategoryRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, subcategoryCreateBody);
    const store = await theStore(b.store);
    const id = await withTransaction((tx) => createSubcategory(tx, { ...b, store: store.key }));
    await audit(req, user.id, { action: "shop_subcategory.create", entityType: "shop_subcategory", entityId: id, summary: `${store.name_en} · ${b.category} · ${b.nameEn}` });
    return created(await subcategoryById(db, id));
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/subcategories/:id { nameEn?, nameAr?, sortOrder?, active? } -> the subcategory · SUBCATEGORY_NOT_FOUND
export const updateSubcategoryRoute = route<{ id: string }>(
  async ({ req, params }) => {
    const b = await parseBody(req, subcategoryPatchBody);
    const cur = await subcategoryById(db, params.id);
    await updateSubcategory(db, cur.id, b);
    return ok(await subcategoryById(db, cur.id));
  },
  { permission: "shop.manage" },
);

// DELETE /api/v1/shop/subcategories/:id -> { ok } (its products stay, in the category)
export const removeSubcategoryRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const cur = await subcategoryById(db, params.id);
    await withTransaction((tx) => removeSubcategory(tx, cur.id));
    await audit(req, user.id, { action: "shop_subcategory.delete", entityType: "shop_subcategory", entityId: cur.id, summary: `${cur.store} · ${cur.nameEn}` });
    return ok({ ok: true });
  },
  { permission: "shop.manage" },
);
