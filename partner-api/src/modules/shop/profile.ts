import { z } from "zod";
import { storeByKey } from "@cleany/server/shop";
import { checkStoreChange, loadShopSettings, saveShopSettings, shopSettingsBody, storeProfileBody, storeProfileColumns } from "@cleany/server/shop-profile";
import { logged, snap } from "@/lib/change-log";
import { db, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { formFile, readForm, removeCurrent, savePicture } from "@/modules/partner/files";
import { photosOf } from "./orders";
import { myStore, myStores } from "./products";

// Cleany Mart, step 5 (docs/mart/README.md), the company dashboard -> Shop: a shop's company changes what the app shows
// of its shop (its names, lines, offer, tags, delivery time, smallest order, hours, logo and cover) and its delivery
// settings (the fee, free delivery, delivering now, the windows' capacity, the days without delivery), live at once.
// Its owner or a manager (the shopSettings area); Cleany's team keeps its fee on the products, its place in the list,
// the review of its products, big brand and its status. The same fields and checks as the team's: @cleany/server/shop-profile.

const shopOnly = { shopOnly: true } as const;
const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const storeQuery = z.object({ store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()) });

/** One of the company's shops (`key`), or its first */
async function myShop(user: AuthUser, key?: string) {
  if (key) return myStore(user, key);
  const first = (await myStores(user))[0];
  if (!first) throw new AppError("STORE_NOT_FOUND", "This company runs no shop on Cleany");
  return first;
}

/** The shop's profile as its company edits it */
async function profile(key: string) {
  const s = await storeByKey(db, key);
  if (!s) throw new AppError("STORE_NOT_FOUND", "This shop isn't one of your company's");
  const [logos, covers] = await Promise.all([photosOf("shop_store", "logo", [s.id]), photosOf("shop_store", "cover", [s.id])]);
  return {
    key: s.key,
    nameEn: s.name_en,
    nameAr: s.name_ar,
    taglineEn: s.tagline_en,
    taglineAr: s.tagline_ar,
    promoEn: s.promo_en,
    promoAr: s.promo_ar,
    tagsEn: s.tags_en,
    tagsAr: s.tags_ar,
    etaMin: s.eta_min,
    etaMax: s.eta_max,
    minOrder: Number(s.min_order),
    opensAt: s.opens_at,
    closesAt: s.closes_at,
    /** Cleany's fee on its products, in % (Cleany's team sets it) */
    commissionPct: Number(s.commission_pct),
    status: s.status,
    /** In the customer app now */
    live: s.live,
    logo: logos.get(s.id) ?? null,
    cover: covers.get(s.id) ?? null,
    updatedAt: s.updated_at.toISOString(),
  };
}

// GET /api/v1/shop/stores/:key -> { key, nameEn, nameAr, taglineEn, taglineAr, promoEn, promoAr, tagsEn, tagsAr, etaMin, etaMax, minOrder,
//   opensAt, closesAt, commissionPct, status, live, logo, cover, updatedAt } · STORE_NOT_FOUND (not the company's shop)
export const profileRoute = route<{ key: string }>(async ({ params, user }) => {
  const s = await myStore(user, params.key.toLowerCase());
  return ok(await profile(s.key));
}, shopOnly);

// PATCH /api/v1/shop/stores/:key { any of nameEn, nameAr, taglineEn, taglineAr, promoEn, promoAr, tagsEn, tagsAr, etaMin, etaMax, minOrder,
//   opensAt, closesAt } -> the profile (the app shows it at once) · VALIDATION_ERROR (both delivery times or neither; both hours or neither)
export const updateProfileRoute = route<{ key: string }>(async ({ req, params, user }) => {
  const s = await myStore(user, params.key.toLowerCase());
  const b = await parseBody(req, storeProfileBody);
  const cur = await profile(s.key);
  checkStoreChange(cur, b);
  const set = storeProfileColumns(b);
  const before = await snap("shop_store", s.key);
  await db.query(`UPDATE shop_stores SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE key = $1`, [s.key, ...set.map(([, v]) => v)]);
  await logged(req, user, { action: "shop_store.update", entityType: "shop_store", entityId: s.key, before, after: await snap("shop_store", s.key) });
  return ok(await profile(s.key));
}, shopOnly);

/** POST (multipart: file; JPG, PNG or WebP) and DELETE of the shop's logo or cover -> the profile */
const picture = (purpose: "logo" | "cover") => ({
  add: route<{ key: string }>(async ({ req, params, user }) => {
    const s = await storeByKey(db, (await myStore(user, params.key.toLowerCase())).key);
    const file = formFile(await readForm(req));
    const body = Buffer.from(await file.arrayBuffer());
    await withTransaction(async (tx) => {
      await removeCurrent(tx, "shop_store", s!.id, purpose);
      await savePicture(tx, body, { ownerType: "shop_store", ownerId: s!.id, purpose, originalName: file.name, user }, "shop");
    });
    await logged(req, user, { action: `shop_store.${purpose}`, entityType: "shop_store", entityId: s!.key, subject: await snap("shop_store", s!.key), facts: { file: file.name } });
    return ok(await profile(s!.key));
  }, shopOnly),
  remove: route<{ key: string }>(async ({ req, params, user }) => {
    const s = await storeByKey(db, (await myStore(user, params.key.toLowerCase())).key);
    const { rowCount } = await removeCurrent(db, "shop_store", s!.id, purpose);
    if (!rowCount) throw new AppError("PICTURE_NOT_FOUND", "There's no picture to remove");
    await logged(req, user, { action: `shop_store.${purpose}_remove`, entityType: "shop_store", entityId: s!.key, subject: await snap("shop_store", s!.key) });
    return ok(await profile(s!.key));
  }, shopOnly),
});

// POST|DELETE /api/v1/shop/stores/:key/logo -> the profile (a logo is needed before Cleany can make the shop active) · PICTURE_NOT_FOUND
export const logo = picture("logo");
// POST|DELETE /api/v1/shop/stores/:key/cover -> the profile (the wide picture at the top of its page in the app) · PICTURE_NOT_FOUND
export const cover = picture("cover");

// GET /api/v1/shop/settings?store -> { store, settings: { fee, feeBaseKm, feePerKm, deliverNow, freeOver, freeAll, standardDays, maxPerProduct,
//   capacity, closedDays }, slots, days, updatedAt } (the company's shop; none: its first)
export const settingsRoute = route(async ({ req, user }) => {
  const s = await myShop(user, parseQuery(req, storeQuery).store);
  return ok(await loadShopSettings(db, s.key));
}, shopOnly);

// PUT /api/v1/shop/settings?store { fee, feeBaseKm?, feePerKm?, deliverNow?, freeOver, freeAll, standardDays, maxPerProduct, capacity, closedDays }
//   -> as GET (new orders follow at once; the ones placed keep theirs)
export const saveSettingsRoute = route(async ({ req, user }) => {
  const s = await myShop(user, parseQuery(req, storeQuery).store);
  const b = await parseBody(req, shopSettingsBody);
  const before = await snap("shop_settings", s.key);
  await saveShopSettings(db, s.key, b);
  await logged(req, user, { action: "shop_settings.update", entityType: "shop_store", entityId: s.key, before, after: await snap("shop_settings", s.key) });
  return ok(await loadShopSettings(db, s.key));
}, shopOnly);
