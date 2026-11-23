import { z } from "zod";
import { CLEANY_STORE, deliveryDays, readShopSettings, SHOP_SLOTS, shopSettingsRow, type ShopSettings } from "@cleany/rules/shop";
import { addDays, qatarDay } from "@cleany/rules/team";
import { RETURN_DAYS_MAX } from "@cleany/rules/returns";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { shopSettings, takenWindows } from "./shop";

// A shop's profile (what the app shows of it) and its delivery settings: changed by Cleany's team in the main dashboard
// and (Cleany Mart step 5, docs/mart/README.md) by the shop's own company in its dashboard, live at once. The same
// fields and checks for both; Cleany's team alone changes its fee, its place in the list, the review of its products,
// whether it's a big brand and its status.

const text = (max: number) => z.string().trim().max(max);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "A time like 08:00");
const tags = z.array(z.string().trim().min(1).max(24)).max(8);

/** The profile fields a shop's company may change too (with their defaults, for a new shop) */
export const STORE_PROFILE_FIELDS = {
  nameEn: text(80).min(1, "Write the English name"),
  nameAr: text(80).default(""),
  taglineEn: text(120).default(""),
  taglineAr: text(120).default(""),
  /** A short line on its card ("20% off cleaning") */
  promoEn: text(40).default(""),
  promoAr: text(40).default(""),
  tagsEn: tags.default([]),
  tagsAr: tags.default([]),
  /** Its delivery time in minutes, shortest to longest (both or neither) */
  etaMin: z.number().int().min(0).max(1440).nullable().default(null),
  etaMax: z.number().int().min(0).max(1440).nullable().default(null),
  minOrder: z.number().min(0).max(100_000).default(0),
  /** Its hours (both or neither: all day) */
  opensAt: time.nullable().default(null),
  closesAt: time.nullable().default(null),
};

/** The shop_stores column of each profile field */
export const STORE_PROFILE_COLUMNS = {
  nameEn: "name_en",
  nameAr: "name_ar",
  taglineEn: "tagline_en",
  taglineAr: "tagline_ar",
  promoEn: "promo_en",
  promoAr: "promo_ar",
  tagsEn: "tags_en",
  tagsAr: "tags_ar",
  etaMin: "eta_min",
  etaMax: "eta_max",
  minOrder: "min_order",
  opensAt: "opens_at",
  closesAt: "closes_at",
} as const satisfies Record<keyof typeof STORE_PROFILE_FIELDS, string>;

/** A change of the profile: any of its fields */
export const storeProfileBody = z
  .object(STORE_PROFILE_FIELDS)
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), { message: "Nothing to change" });

type Times = { etaMin?: number | null; etaMax?: number | null; opensAt?: string | null; closesAt?: string | null };

/** Both delivery times or neither (the longest at least the shortest); both hours or neither (all day), not the same (VALIDATION_ERROR) */
export function checkStoreTimes(v: Times) {
  if ((v.etaMin === null) !== (v.etaMax === null)) throw new AppError("VALIDATION_ERROR", "etaMax: Give both delivery times, or neither");
  if (v.etaMin != null && v.etaMax != null && v.etaMax < v.etaMin) throw new AppError("VALIDATION_ERROR", "etaMax: At least the shortest time");
  if ((v.opensAt === null) !== (v.closesAt === null)) throw new AppError("VALIDATION_ERROR", "closesAt: Give both hours, or neither (all day)");
  if (v.opensAt && v.opensAt === v.closesAt) throw new AppError("VALIDATION_ERROR", "closesAt: Different from the opening time");
}

/** The profile's times after a change (the current ones where it gives none), checked */
export function checkStoreChange(cur: Required<Times>, b: Times) {
  checkStoreTimes({
    etaMin: b.etaMin === undefined ? cur.etaMin : b.etaMin,
    etaMax: b.etaMax === undefined ? cur.etaMax : b.etaMax,
    opensAt: b.opensAt === undefined ? cur.opensAt : b.opensAt,
    closesAt: b.closesAt === undefined ? cur.closesAt : b.closesAt,
  });
}

/** The [column, value] pairs of a profile change (fields it doesn't give left out) */
export const storeProfileColumns = (b: Partial<Record<keyof typeof STORE_PROFILE_FIELDS, unknown>>): Array<[string, unknown]> =>
  (Object.keys(STORE_PROFILE_COLUMNS) as Array<keyof typeof STORE_PROFILE_COLUMNS>).filter((k) => b[k] !== undefined).map((k) => [STORE_PROFILE_COLUMNS[k], b[k]]);

// ---------------------------------------------------------------- delivery settings

export const shopSettingsBody = z.object({
  fee: z.number().min(0).max(1000),
  /** Mart step 3, the fee by distance: `fee` covers `feeBaseKm` from the branch, each km more adds `feePerKm` (0: the same fee at any distance) */
  feeBaseKm: z.number().min(0).max(100).default(3),
  feePerKm: z.number().min(0).max(100).default(0),
  /** It delivers now too ("arriving in 20–40 min", from its branch that's open and nearest) */
  deliverNow: z.boolean().default(false),
  freeOver: z.number().min(0).max(100_000),
  freeAll: z.boolean(),
  standardDays: z.number().int().min(1).max(7),
  maxPerProduct: z.number().int().min(1).max(99),
  capacity: z.number().int().min(0).max(10_000),
  closedDays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(100),
  /** Delivery 7: days after delivery a customer can ask for a return (0: none through the app); not sent: kept as saved */
  returnDays: z.number().int().min(0).max(RETURN_DAYS_MAX).optional(),
});

/** A shop's delivery settings with the next 7 days' windows (open or why not, with their orders) and when they were saved */
export async function loadShopSettings(q: Queryable, store: string) {
  const now = new Date();
  const settings = await shopSettings(q, store);
  const today = qatarDay(now);
  const taken = await takenWindows(q, today, addDays(today, 7), store);
  const { rows } =
    store === CLEANY_STORE
      ? await q.query<{ updated_at: Date }>(`SELECT updated_at FROM platform_settings WHERE key = 'shop'`)
      : await q.query<{ updated_at: Date }>(`SELECT updated_at FROM shop_stores WHERE key = $1`, [store]);
  return {
    store,
    settings,
    slots: SHOP_SLOTS,
    /** The next 7 days: each window open or why not, with its orders */
    days: deliveryDays({ now, settings, taken }).map((d) => ({ ...d, slots: d.slots.map((s) => ({ ...s, orders: taken.get(`${d.day}|${s.id}`) ?? 0 })) })),
    updatedAt: rows[0]?.updated_at.toISOString() ?? null,
  };
}

/**
 * Saves a shop's delivery settings (past closed days drop off). Cleany's own shop keeps them in the platform's 'shop'
 * setting (`adminId`: the team member); a partner shop on its row. -> the settings as read back
 */
export async function saveShopSettings(q: Queryable, store: string, b: z.infer<typeof shopSettingsBody>, adminId: string | null = null): Promise<ShopSettings> {
  const today = qatarDay(new Date());
  const returnDays = b.returnDays ?? (await shopSettings(q, store)).returnDays;
  const s = readShopSettings(shopSettingsRow({ ...b, returnDays, closedDays: b.closedDays.filter((d) => d >= today) }));
  if (store === CLEANY_STORE)
    await q.query(
      `INSERT INTO platform_settings (key, value, updated_by) VALUES ('shop', $1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
      [JSON.stringify(shopSettingsRow(s)), adminId],
    );
  else await q.query(`UPDATE shop_stores SET settings = $2 WHERE key = $1`, [store, JSON.stringify(shopSettingsRow(s))]);
  return s;
}

/** A line saying what the settings are (the team's history of changes) */
export const settingsSummary = (s: ShopSettings) =>
  `Delivery QAR ${s.fee}${s.feePerKm > 0 ? ` up to ${s.feeBaseKm} km, then QAR ${s.feePerKm} a km` : ""}${s.deliverNow ? ", delivers now" : ""}, free from QAR ${s.freeOver}${s.freeAll ? ", free on every order" : ""}; ${s.capacity || "no"} limit per window; ${s.closedDays.length} closed days; ${s.returnDays ? `returns within ${s.returnDays} days` : "no returns in the app"}`;
