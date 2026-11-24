import { z } from "zod";
import { CLEANY_STORE } from "@cleany/rules/shop";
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
  subcategoryById,
  subcategoryCreateBody,
  subcategoryPatchBody,
  updateBranch,
  updateCategory,
  updateSubcategory,
} from "@cleany/server/mart";
import { CLEANY_COMPANY_SQL, storeByKey } from "@cleany/server/shop";
import { audit, snap } from "@/lib/audit";
import { db, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { picturesFor } from "@/modules/attachments/attachments.service";

// Cleany Mart, step 1 (docs/mart/README.md), in Cleany Shop -> Shops (shop.view; changes shop.manage): any shop's
// branches (where it delivers from: an order goes to the first branch whose delivery zones cover the address's area)
// and its own categories (Mart step 3: each shop's own, in its order, some switched off; Cleany's team can hide one
// from the app with a note) with its subcategories. A partner's company keeps the same in its company dashboard ->
// Shop; Cleany's team keeps Cleany's own shop's here.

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
//   prepMinutes, largeOrder, main, sortOrder, active, openOrders, orders }] the main one first
export const branchesRoute = route(async ({ req }) => ok(await storeBranches(db, (await theStore(parseQuery(req, storeQuery).store)).key)), { permission: "shop.view" });

// POST /api/v1/shop/branches { store, nameEn, nameAr?, area?, address?, location?: { lat, lng }, phone?, zones?, opensAt?, closesAt?, prepMinutes?, largeOrder?, main?,
//   sortOrder?, active? } -> 201 the branch (a shop's first one is its main one) · STORE_NOT_FOUND · AREA_NOT_FOUND
export const createBranchRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, branchCreateBody);
    const store = await theStore(b.store);
    const id = await withTransaction((tx) => createBranch(tx, store.key, b));
    await audit(req, user.id, { action: "shop_branch.create", entityType: "shop_branch", entityId: id, after: await snap("shop_branch", id) });
    return created(await branchById(db, id));
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/branches/:id { any of the fields but the shop } -> the branch · BRANCH_NOT_FOUND · AREA_NOT_FOUND
export const updateBranchRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, branchPatchBody);
    const cur = await branchById(db, params.id);
    const before = await snap("shop_branch", cur.id);
    await withTransaction((tx) => updateBranch(tx, cur, b));
    await audit(req, user.id, { action: "shop_branch.update", entityType: "shop_branch", entityId: cur.id, before, after: await snap("shop_branch", cur.id) });
    return ok(await branchById(db, cur.id));
  },
  { permission: "shop.manage" },
);

// DELETE /api/v1/shop/branches/:id -> { ok } · BRANCH_BUSY (orders under way from it)
export const removeBranchRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const cur = await branchById(db, params.id);
    const before = await snap("shop_branch", cur.id);
    await withTransaction((tx) => removeBranch(tx, cur));
    await audit(req, user.id, { action: "shop_branch.delete", entityType: "shop_branch", entityId: cur.id, before });
    return ok({ ok: true });
  },
  { permission: "shop.manage" },
);

// ---------------------------------------------------------------- the shop's categories and subcategories

/** Categories with their photos (POST /api/v1/attachments, ownerType shop_category, the category's id, purpose photo) */
async function withPhotos<T extends { id: string }>(cats: T[]) {
  const pics = await picturesFor("shop_category", cats.map((c) => c.id));
  return cats.map((c) => ({ ...c, photo: pics.get(c.id)?.photo ?? null }));
}
/** A category by its id (or, as before, Cleany's shop's by its key) */
const theCategory = (ref: string) => categoryById(db, ref, { keyOf: CLEANY_STORE });
const oneCategory = async (ref: string) => (await withPhotos([await theCategory(ref)]))[0];

// GET /api/v1/shop/categories?store (none: Cleany's) -> [{ id, store, key, nameEn, nameAr, descEn, descAr, icon, tint, photo, sortOrder, active,
//   cleanyHidden, hiddenNote, products, allProducts, subcategories: [{ id, category, nameEn, nameAr, sortOrder, active, products }] }] the shop's own
//   categories in its order (Mart step 3: each shop's own, made by its company; Cleany's team keeps Cleany's shop's)
export const categoriesRoute = route(async ({ req }) => ok(await withPhotos(await storeCategories(db, (await theStore(parseQuery(req, storeQuery).store)).key))), { permission: "shop.view" });

// POST /api/v1/shop/categories { store? (none: Cleany's), key?, nameEn, nameAr?, descEn?, descAr?, icon?, tint?, active?, sortOrder? } -> 201 the category
//   (at the end of the shop's order unless `sortOrder`; its key made from the English name unless given) · STORE_NOT_FOUND · CATEGORY_KEY_TAKEN
export const createCategoryRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, categoryCreateBody);
    const store = await theStore(b.store ?? CLEANY_STORE);
    const id = await withTransaction((tx) => createCategory(tx, store.key, b));
    const c = await oneCategory(id);
    await audit(req, user.id, { action: "shop_category.create", entityType: "shop_category", entityId: c.id, after: await snap("shop_category", c.id) });
    return created(c);
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/categories/:id (or Cleany's shop's key) { nameEn?, nameAr?, descEn?, descAr?, icon?, tint?, active?, sortOrder? } -> the category
//   · SHOP_CATEGORY_NOT_FOUND (switched off, it and its products are out of the app)
export const updateCategoryRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, categoryPatchBody);
    const cur = await theCategory(params.key);
    const before = await snap("shop_category", cur.id);
    await updateCategory(db, cur.id, b);
    await audit(req, user.id, { action: "shop_category.update", entityType: "shop_category", entityId: cur.id, before, after: await snap("shop_category", cur.id) });
    return ok(await oneCategory(cur.id));
  },
  { permission: "shop.manage" },
);

// DELETE /api/v1/shop/categories/:id (or Cleany's shop's key) -> { ok } (its subcategories go too) · CATEGORY_IN_USE { products } (move its products
//   to another category first, or switch it off)
export const removeCategoryRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const cur = await theCategory(params.key);
    const before = await snap("shop_category", cur.id);
    await withTransaction((tx) => removeCategory(tx, cur));
    await audit(req, user.id, { action: "shop_category.delete", entityType: "shop_category", entityId: cur.id, before });
    return ok({ ok: true });
  },
  { permission: "shop.manage" },
);

// PUT /api/v1/shop/categories/order { store? (none: Cleany's), ids: [every one of the shop's categories, in the new order] } -> the shop's categories as GET
export const orderCategoriesRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, categoryOrderBody);
    const store = await theStore(b.store ?? CLEANY_STORE);
    await withTransaction((tx) => orderCategories(tx, store.key, b.ids));
    await audit(req, user.id, { action: "shop_category.order", entityType: "shop_store", entityId: store.key, subject: await snap("shop_store", store.key) });
    return ok(await withPhotos(await storeCategories(db, store.key)));
  },
  { permission: "shop.manage" },
);

const moderateBody = z.object({
  /** hide (it and its products out of the app) · show */
  action: z.enum(["hide", "show"]),
  /** Why (hide): its company sees it */
  note: z.string().trim().max(500).default(""),
});

// POST /api/v1/shop/categories/:id/moderate { action: hide|show, note? } -> the category (Cleany's review: hidden from the app, it and its products;
//   its company is told)
export const moderateCategoryRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, moderateBody);
    const cur = await theCategory(params.key);
    const before = await snap("shop_category", cur.id);
    const hide = b.action === "hide";
    const text = hide
      ? { en: ["Category hidden by Cleany", `${cur.nameEn} and its products are out of the Cleany app.${b.note ? ` ${b.note}` : ""}`], ar: ["أخفت كليني الفئة", `${cur.nameAr || cur.nameEn} ومنتجاتها خارج تطبيق كليني.${b.note ? ` ${b.note}` : ""}`] }
      : { en: ["Category back in the app", `${cur.nameEn} is in the Cleany app again.`], ar: ["عادت الفئة إلى التطبيق", `${cur.nameAr || cur.nameEn} متاحة في تطبيق كليني مجددًا.`] };
    await withTransaction(async (tx) => {
      await updateCategory(tx, cur.id, { cleanyHidden: hide, hiddenNote: hide ? b.note : "" });
      // Its shop's company is told (a partner's shop; Cleany's own shop is Cleany's team's)
      await tx.query(
        `INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data)
         SELECT s.company_id, 'shop_category_review', $2, $3, $4, $5, $6 FROM shop_stores s WHERE s.key = $1 AND s.company_id IS NOT NULL AND s.company_id <> ${CLEANY_COMPANY_SQL}`,
        [cur.store, text.en[0], text.ar[0], text.en[1], text.ar[1], JSON.stringify({ categoryId: cur.id, store: cur.store, action: b.action })],
      );
    });
    await audit(req, user.id, { action: `shop_category.${b.action}`, entityType: "shop_category", entityId: cur.id, before, after: await snap("shop_category", cur.id) });
    return ok(await oneCategory(cur.id));
  },
  { permission: "shop.manage" },
);

// POST /api/v1/shop/subcategories { store, category (one of the shop's categories, its key), nameEn, nameAr?, sortOrder?, active? } -> 201 the
//   subcategory · SHOP_CATEGORY_NOT_FOUND
export const createSubcategoryRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, subcategoryCreateBody);
    const store = await theStore(b.store);
    const id = await withTransaction((tx) => createSubcategory(tx, { ...b, store: store.key }));
    await audit(req, user.id, { action: "shop_subcategory.create", entityType: "shop_subcategory", entityId: id, after: await snap("shop_subcategory", id) });
    return created(await subcategoryById(db, id));
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/subcategories/:id { nameEn?, nameAr?, sortOrder?, active? } -> the subcategory · SUBCATEGORY_NOT_FOUND
export const updateSubcategoryRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, subcategoryPatchBody);
    const cur = await subcategoryById(db, params.id);
    const before = await snap("shop_subcategory", cur.id);
    await updateSubcategory(db, cur.id, b);
    await audit(req, user.id, { action: "shop_subcategory.update", entityType: "shop_subcategory", entityId: cur.id, before, after: await snap("shop_subcategory", cur.id) });
    return ok(await subcategoryById(db, cur.id));
  },
  { permission: "shop.manage" },
);

// DELETE /api/v1/shop/subcategories/:id -> { ok } (its products stay, in the category)
export const removeSubcategoryRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const cur = await subcategoryById(db, params.id);
    const before = await snap("shop_subcategory", cur.id);
    await withTransaction((tx) => removeSubcategory(tx, cur.id));
    await audit(req, user.id, { action: "shop_subcategory.delete", entityType: "shop_subcategory", entityId: cur.id, before });
    return ok({ ok: true });
  },
  { permission: "shop.manage" },
);
