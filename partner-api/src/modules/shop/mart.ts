import { z } from "zod";
import {
  branchById,
  branchCreateBody,
  branchPatchBody,
  categoryById,
  categoryCreateBody,
  categoryOrderBody,
  categoryPatchBody,
  createBranch,
  createCategory,
  createSubcategory,
  orderCategories,
  removeBranch,
  removeCategory,
  removeSubcategory,
  serviceAreas,
  storeBranches,
  storeCategories,
  storeReadiness,
  subcategoryById,
  subcategoryCreateBody,
  subcategoryPatchBody,
  updateBranch,
  updateCategory,
  updateSubcategory,
} from "@cleany/server/mart";
import { storeLive } from "@cleany/server/shop";
import { logged, snap } from "@/lib/change-log";
import { db, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { formFile, readForm, removeCurrent, savePicture } from "@/modules/partner/files";
import { photosOf } from "./orders";
import { myStore, myStores } from "./products";

// Cleany Mart, step 1 (docs/mart/README.md), in a partner shop's company dashboard -> Shop: its shops' status (Cleany
// makes a shop active once it's ready: what's missing is listed), its branches (where it delivers from: an order goes
// to the first branch whose delivery zones cover the address's area) and its own categories (Mart step 3: made by the
// company, in its order, some switched off; Cleany's team can hide one from the app) with its subcategories. Cleany's
// team can change the same in the main dashboard.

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

// GET /api/v1/shop/branches?store -> [{ id, store, nameEn, nameAr, area, address, location, phone, zones, opensAt, closesAt, openNow, prepMinutes, largeOrder, main,
//   sortOrder, active, openOrders, orders }] the shop's branches (`store`: one of the company's; none: its first), the main one first
export const branchesRoute = route(
  async ({ req, user }) => {
    const store = await theStore(user, parseQuery(req, storeQuery).store);
    return ok(await storeBranches(db, store.key));
  },
  { ...shopOnly, empty: [] },
);

// POST /api/v1/shop/branches { store, nameEn, nameAr?, area?, address?, location?: { lat, lng }, phone?, zones?, opensAt?, closesAt?, prepMinutes?, largeOrder?, main?,
//   sortOrder?, active? } -> 201 the branch (a shop's first one is its main one) · STORE_NOT_FOUND · AREA_NOT_FOUND
export const createBranchRoute = route(async ({ req, user }) => {
  const b = await parseBody(req, branchCreateBody);
  await myStore(user, b.store);
  const id = await withTransaction((tx) => createBranch(tx, b.store, b));
  await logged(req, user, { action: "shop_branch.create", entityType: "shop_branch", entityId: id, after: await snap("shop_branch", id) });
  return created(await branchById(db, id));
}, shopOnly);

// PATCH /api/v1/shop/branches/:id { any of the fields but the shop } -> the branch · BRANCH_NOT_FOUND · AREA_NOT_FOUND
export const updateBranchRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, branchPatchBody);
  const cur = await branchById(db, params.id, await myKeys(user));
  const before = await snap("shop_branch", cur.id);
  await withTransaction((tx) => updateBranch(tx, cur, b));
  await logged(req, user, { action: "shop_branch.update", entityType: "shop_branch", entityId: cur.id, before, after: await snap("shop_branch", cur.id) });
  return ok(await branchById(db, cur.id));
}, shopOnly);

// DELETE /api/v1/shop/branches/:id -> { ok } · BRANCH_BUSY (orders under way from it)
export const removeBranchRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const cur = await branchById(db, params.id, await myKeys(user));
  const before = await snap("shop_branch", cur.id);
  await withTransaction((tx) => removeBranch(tx, cur));
  await logged(req, user, { action: "shop_branch.delete", entityType: "shop_branch", entityId: cur.id, before });
  return ok({ ok: true });
}, shopOnly);

// ---------------------------------------------------------------- the shop's categories and subcategories

/** The shop's categories with their photos */
async function withPhotos<T extends { id: string }>(cats: T[]) {
  const pics = await photosOf("shop_category", "photo", cats.map((c) => c.id));
  return cats.map((c) => ({ ...c, photo: pics.get(c.id) ?? null }));
}
const oneCategory = async (user: AuthUser, id: string) => (await withPhotos([await categoryById(db, id, { storeKeys: await myKeys(user) })]))[0];

// GET /api/v1/shop/categories?store -> [{ id, store, key, nameEn, nameAr, descEn, descAr, icon, tint, photo, sortOrder, active, cleanyHidden, hiddenNote,
//   products, allProducts, subcategories: [{ id, category, nameEn, nameAr, sortOrder, active, products }] }] the shop's own categories in its order
//   (`store`: one of the company's; none: its first)
export const categoriesRoute = route(
  async ({ req, user }) => ok(await withPhotos(await storeCategories(db, (await theStore(user, parseQuery(req, storeQuery).store)).key))),
  { ...shopOnly, empty: [] },
);

// POST /api/v1/shop/categories { store?, key?, nameEn, nameAr?, descEn?, descAr?, icon?, tint?, active?, sortOrder? } -> 201 the category (at the end
//   of the shop's order unless `sortOrder`; its key made from the English name unless given) · STORE_NOT_FOUND · CATEGORY_KEY_TAKEN
export const createCategoryRoute = route(async ({ req, user }) => {
  const b = await parseBody(req, categoryCreateBody);
  const store = await theStore(user, b.store);
  const id = await withTransaction((tx) => createCategory(tx, store.key, b));
  await logged(req, user, { action: "shop_category.create", entityType: "shop_category", entityId: id, after: await snap("shop_category", id) });
  return created(await oneCategory(user, id));
}, shopOnly);

// PATCH /api/v1/shop/categories/:id { nameEn?, nameAr?, descEn?, descAr?, icon?, tint?, active?, sortOrder? } -> the category · SHOP_CATEGORY_NOT_FOUND
//   (switched off, it and its products are out of the app)
export const updateCategoryRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, categoryPatchBody);
  const cur = await categoryById(db, params.id, { storeKeys: await myKeys(user) });
  const before = await snap("shop_category", cur.id);
  await updateCategory(db, cur.id, b);
  await logged(req, user, { action: "shop_category.update", entityType: "shop_category", entityId: cur.id, before, after: await snap("shop_category", cur.id) });
  return ok(await oneCategory(user, cur.id));
}, shopOnly);

// DELETE /api/v1/shop/categories/:id -> { ok } (its subcategories go too) · CATEGORY_IN_USE { products } (move its products to another category first,
//   or switch it off)
export const removeCategoryRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const cur = await categoryById(db, params.id, { storeKeys: await myKeys(user) });
  const before = await snap("shop_category", cur.id);
  await withTransaction((tx) => removeCategory(tx, cur));
  await logged(req, user, { action: "shop_category.delete", entityType: "shop_category", entityId: cur.id, before });
  return ok({ ok: true });
}, shopOnly);

// PUT /api/v1/shop/categories/order { store?, ids: [every one of the shop's categories, in the new order] } -> the shop's categories as GET
export const orderCategoriesRoute = route(async ({ req, user }) => {
  const b = await parseBody(req, categoryOrderBody);
  const store = await theStore(user, b.store);
  await withTransaction((tx) => orderCategories(tx, store.key, b.ids));
  await logged(req, user, { action: "shop_category.order", entityType: "shop_store", entityId: store.key, subject: await snap("shop_store", store.key) });
  return ok(await withPhotos(await storeCategories(db, store.key)));
}, shopOnly);

// POST /api/v1/shop/categories/:id/photo (multipart: file; JPG, PNG or WebP) -> the category (its tile in the app)
export const uploadCategoryPhotoRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const cur = await categoryById(db, params.id, { storeKeys: await myKeys(user) });
  const file = formFile(await readForm(req));
  const body = Buffer.from(await file.arrayBuffer());
  await withTransaction(async (tx) => {
    await removeCurrent(tx, "shop_category", cur.id, "photo");
    await savePicture(tx, body, { ownerType: "shop_category", ownerId: cur.id, purpose: "photo", originalName: file.name, user }, "shop");
  });
  await logged(req, user, { action: "shop_category.photo", entityType: "shop_category", entityId: cur.id, subject: await snap("shop_category", cur.id), facts: { file: file.name } });
  return ok(await oneCategory(user, cur.id));
}, shopOnly);

// DELETE /api/v1/shop/categories/:id/photo -> the category · PICTURE_NOT_FOUND
export const removeCategoryPhotoRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const cur = await oneCategory(user, params.id);
  if (!cur.photo) throw new AppError("PICTURE_NOT_FOUND", "There's no photo to remove");
  await removeCurrent(db, "shop_category", cur.id, "photo");
  await logged(req, user, { action: "shop_category.photo_remove", entityType: "shop_category", entityId: cur.id, subject: await snap("shop_category", cur.id) });
  return ok(await oneCategory(user, cur.id));
}, shopOnly);

// POST /api/v1/shop/subcategories { store, category (one of the shop's categories, its key), nameEn, nameAr?, sortOrder?, active? } -> 201 the
//   subcategory · SHOP_CATEGORY_NOT_FOUND
export const createSubcategoryRoute = route(async ({ req, user }) => {
  const b = await parseBody(req, subcategoryCreateBody);
  await myStore(user, b.store);
  const id = await withTransaction((tx) => createSubcategory(tx, b));
  await logged(req, user, { action: "shop_subcategory.create", entityType: "shop_subcategory", entityId: id, after: await snap("shop_subcategory", id) });
  return created(await subcategoryById(db, id));
}, shopOnly);

// PATCH /api/v1/shop/subcategories/:id { nameEn?, nameAr?, sortOrder?, active? } -> the subcategory · SUBCATEGORY_NOT_FOUND
export const updateSubcategoryRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, subcategoryPatchBody);
  const cur = await subcategoryById(db, params.id, await myKeys(user));
  const before = await snap("shop_subcategory", cur.id);
  await updateSubcategory(db, cur.id, b);
  await logged(req, user, { action: "shop_subcategory.update", entityType: "shop_subcategory", entityId: cur.id, before, after: await snap("shop_subcategory", cur.id) });
  return ok(await subcategoryById(db, cur.id));
}, shopOnly);

// DELETE /api/v1/shop/subcategories/:id -> { ok } (its products stay, in the category)
export const removeSubcategoryRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const cur = await subcategoryById(db, params.id, await myKeys(user));
  const before = await snap("shop_subcategory", cur.id);
  await withTransaction((tx) => removeSubcategory(tx, cur.id));
  await logged(req, user, { action: "shop_subcategory.delete", entityType: "shop_subcategory", entityId: cur.id, before });
  return ok({ ok: true });
}, shopOnly);
