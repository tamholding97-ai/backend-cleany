import { z } from "zod";
import { AUDIENCES } from "@cleany/rules/listing";
import { readBoundary, readZones } from "@cleany/rules/areas";
import { appValues } from "@cleany/rules/values";
import { audit, diff } from "@/lib/audit";
import { queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { picturesFor, type Picture } from "@/modules/attachments/attachments.service";

// Services & pricing -> Categories & services: the one catalogue every company offers from. Categories (the
// app's Home tiles) and their services ("types"), with how long a job takes (the time model the price
// calculator uses with each company's own prices). No prices here: Cleany's are in Cleany's services.

interface CategoryRow {
  id: string;
  key: string;
  family: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  icon: string;
  tint: string;
  photo_position: string;
  pricing: "estimate" | "quote";
  is_active: boolean;
  sort_order: number;
  updated_at: Date;
  cleany_services: number;
  companies: number;
  tips_en: string[];
  tips_ar: string[];
  keywords_en: string[];
  keywords_ar: string[];
}

interface TypeRow {
  id: string;
  key: string;
  category_key: string;
  family: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  icon: string;
  pricing: "estimate" | "quote";
  min_hours: string | null;
  base_hours: string | null;
  room_hours: string | null;
  bath_hours: string | null;
  sqm_per_hour: string | null;
  is_active: boolean;
  sort_order: number;
  offered_by: number;
  summary_en: string;
  summary_ar: string;
  included_en: string[];
  included_ar: string[];
  excluded_en: string[];
  excluded_ar: string[];
  team_size: number | null;
  audience: string;
  default_hours: string | null;
  is_featured: boolean;
}

const n = (v: string | null) => (v === null ? null : Number(v));

const presentType = (t: TypeRow, photo: Picture | null = null) => ({
  id: t.id,
  key: t.key,
  categoryKey: t.category_key,
  nameEn: t.name_en,
  nameAr: t.name_ar,
  descriptionEn: t.description_en,
  descriptionAr: t.description_ar,
  icon: t.icon,
  /** estimate: the booking form shows a price from each company's rate · quote: priced by quotation */
  pricing: t.pricing,
  /** The time model: worker-hours = base + per room + per bathroom, or size ÷ m² per worker-hour */
  minHours: n(t.min_hours),
  baseHours: n(t.base_hours),
  roomHours: n(t.room_hours),
  bathHours: n(t.bath_hours),
  sqmPerHour: n(t.sqm_per_hour),
  isActive: t.is_active,
  sortOrder: t.sort_order,
  /** Companies offering it (approved and switched on), Cleany included */
  offeredBy: t.offered_by,
  /** The app: one line for its card, what's included and not, the usual team, who it's for, the form's starting hours, Home's featured list */
  summaryEn: t.summary_en,
  summaryAr: t.summary_ar,
  includedEn: t.included_en,
  includedAr: t.included_ar,
  excludedEn: t.excluded_en,
  excludedAr: t.excluded_ar,
  teamSize: t.team_size,
  audience: t.audience,
  defaultHours: n(t.default_hours),
  isFeatured: t.is_featured,
  /** Its own photo (the category's otherwise) */
  photo,
});

const presentCategory = (c: CategoryRow, photo: Picture | null, types: TypeRow[], typePhotos: Map<string, Picture | null> = new Map()) => ({
  id: c.id,
  key: c.key,
  family: c.family,
  nameEn: c.name_en,
  nameAr: c.name_ar,
  descriptionEn: c.description_en,
  descriptionAr: c.description_ar,
  icon: c.icon,
  /** The app's tile colour */
  tint: c.tint,
  photo,
  /** The point of the photo kept in view when it is cropped ("42% 40%") */
  photoPosition: c.photo_position,
  pricing: c.pricing,
  isActive: c.is_active,
  sortOrder: c.sort_order,
  updatedAt: c.updated_at.toISOString(),
  /** Who customers can book in it now: Cleany's live services, and partner companies showing in it */
  providers: { cleanyServices: c.cleany_services, companies: c.companies },
  /** The booking form's "Good to know", and search words (other names customers type) */
  tipsEn: c.tips_en,
  tipsAr: c.tips_ar,
  keywordsEn: c.keywords_en,
  keywordsAr: c.keywords_ar,
  types: types.filter((t) => t.category_key === c.key).map((t) => presentType(t, typePhotos.get(t.id) ?? null)),
});

const CATEGORY_SELECT = `
  SELECT c.id, c.key, c.family, c.name_en, c.name_ar, c.description_en, c.description_ar, c.icon, c.tint, c.photo_position,
         c.pricing, c.is_active, c.sort_order, c.updated_at, c.tips_en, c.tips_ar, c.keywords_en, c.keywords_ar,
         (SELECT count(*)::int FROM company_services s JOIN companies co ON co.id = s.company_id
           WHERE s.category_key = c.key AND co.kind = 'cleany' AND s.deleted_at IS NULL AND s.is_active AND s.review_status = 'approved') AS cleany_services,
         (SELECT count(DISTINCT s.company_id)::int FROM company_services s
            JOIN companies co ON co.id = s.company_id
            JOIN company_wallets w ON w.company_id = s.company_id AND w.category_key = c.key
           WHERE s.category_key = c.key AND co.kind = 'partner' AND co.partner_status = 'active' AND co.account_status = 'active'
             AND s.deleted_at IS NULL AND s.is_active AND s.review_status = 'approved' AND w.balance > 0) AS companies
  FROM service_categories c`;

const TYPE_SELECT = `
  SELECT t.id, t.key, c.key AS category_key, c.family, t.name_en, t.name_ar, t.description_en, t.description_ar, t.icon, t.pricing,
         t.min_hours, t.base_hours, t.room_hours, t.bath_hours, t.sqm_per_hour, t.is_active, t.sort_order,
         t.summary_en, t.summary_ar, t.included_en, t.included_ar, t.excluded_en, t.excluded_ar, t.team_size, t.audience, t.default_hours, t.is_featured,
         (SELECT count(*)::int FROM company_services s WHERE s.type_key = t.key AND s.deleted_at IS NULL AND s.is_active AND s.review_status = 'approved') AS offered_by
  FROM service_types t JOIN service_categories c ON c.id = t.category_id`;

async function loadCatalogue() {
  const categories = await queryRows<CategoryRow>(`${CATEGORY_SELECT} ORDER BY c.sort_order, c.key`);
  const types = await queryRows<TypeRow>(`${TYPE_SELECT} ORDER BY t.sort_order, t.key`);
  const [photos, typePics] = await Promise.all([picturesFor("service_category", categories.map((c) => c.id)), picturesFor("service_type", types.map((t) => t.id))]);
  const typePhotos = new Map(types.map((t) => [t.id, (typePics.get(t.id)?.photo as Picture | null) ?? null]));
  return categories.map((c) => presentCategory(c, (photos.get(c.id)?.photo as Picture | null) ?? null, types, typePhotos));
}

async function loadCategory(key: string) {
  const all = await loadCatalogue();
  const found = all.find((c) => c.key === key);
  if (!found) throw new AppError("CATEGORY_NOT_FOUND", "This category doesn't exist");
  return found;
}

// ---------------------------------------------------------------- service families (C108)

interface FamilyRow {
  id: string;
  key: string;
  subtitle_en: string;
  subtitle_ar: string;
  updated_at: Date;
}

/** The booking kit's families (names, how they're priced), with the subtitle and photo Cleany's team set for each */
async function loadFamilies() {
  const rows = await queryRows<FamilyRow>(`SELECT id, key, subtitle_en, subtitle_ar, updated_at FROM service_families`);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const photos = await picturesFor("service_family", rows.map((r) => r.id));
  return appValues()
    .families.filter((f) => byKey.has(f.key))
    .map((f) => {
      const r = byKey.get(f.key)!;
      return {
        id: r.id,
        key: f.key,
        nameEn: f.en,
        nameAr: f.ar,
        pricing: f.pricing,
        subtitleEn: r.subtitle_en,
        subtitleAr: r.subtitle_ar,
        photo: (photos.get(r.id)?.photo as Picture | null) ?? null,
        updatedAt: r.updated_at,
      };
    });
}

async function loadFamily(key: string) {
  const found = (await loadFamilies()).find((f) => f.key === key);
  if (!found) throw new AppError("FAMILY_NOT_FOUND", "This service family doesn't exist");
  return found;
}

const familyBody = z.object({ subtitleEn: z.string().trim().max(120), subtitleAr: z.string().trim().max(120) }).partial();

// PATCH /api/v1/catalogue/families/:key { subtitleEn?, subtitleAr? } -> the family (its photo: POST /attachments, ownerType service_family)
export const updateFamilyRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const input = await parseBody(req, familyBody);
    const before = await loadFamily(params.key);
    const fields = (["subtitleEn", "subtitleAr"] as const).filter((k) => input[k] !== undefined);
    if (fields.length) {
      await queryOne(
        `UPDATE service_families SET subtitle_en = COALESCE($2, subtitle_en), subtitle_ar = COALESCE($3, subtitle_ar), updated_by = $4 WHERE key = $1`,
        [params.key, input.subtitleEn ?? null, input.subtitleAr ?? null, user.id],
      );
    }
    const after = await loadFamily(params.key);
    await audit(req, user.id, { action: "catalogue.family_update", entityType: "service_family", entityId: before.id, summary: after.nameEn, changes: diff(before, after, fields) });
    return ok(after);
  },
  { permission: "catalogue.manage" },
);

// GET /api/v1/catalogue -> { categories: [{ …, photo, providers, types: [...] }], families: [{ key, nameEn, nameAr, subtitleEn, subtitleAr, photo }] }
export const listRoute = route(async () => {
  const [categories, families] = await Promise.all([loadCatalogue(), loadFamilies()]);
  return ok({ categories, families });
}, { permission: "catalogue.view" });

// ---------------------------------------------------------------- categories

const text = (max: number) => z.string().trim().max(max);
const name = (max: number) => z.string().trim().min(1, "Required").max(max);
const icon = z.string().trim().regex(/^[a-z][a-z0-9-]{0,39}$/, "An icon name (letters and dashes)");
/** A list of short lines (blank ones dropped) */
const lines = (max: number, chars: number) =>
  z
    .array(z.string().trim().max(chars))
    .max(max)
    .transform((list) => list.filter(Boolean));

const categoryBody = z
  .object({
    nameEn: name(80),
    nameAr: name(80),
    descriptionEn: text(300),
    descriptionAr: text(300),
    icon,
    tint: z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, "A colour like #80612f"),
    photoPosition: z.string().trim().regex(/^(100|[1-9]?\d)% (100|[1-9]?\d)%$/, "Like 50% 40%"),
    isActive: z.boolean(),
    tipsEn: lines(8, 200),
    tipsAr: lines(8, 200),
    keywordsEn: lines(30, 40),
    keywordsAr: lines(30, 40),
  })
  .partial();

const COLUMNS: Record<string, string> = {
  nameEn: "name_en",
  nameAr: "name_ar",
  descriptionEn: "description_en",
  descriptionAr: "description_ar",
  icon: "icon",
  tint: "tint",
  photoPosition: "photo_position",
  isActive: "is_active",
  zones: "zones",
  boundary: "boundary",
  pricing: "pricing",
  minHours: "min_hours",
  baseHours: "base_hours",
  roomHours: "room_hours",
  bathHours: "bath_hours",
  sqmPerHour: "sqm_per_hour",
  tipsEn: "tips_en",
  tipsAr: "tips_ar",
  keywordsEn: "keywords_en",
  keywordsAr: "keywords_ar",
  summaryEn: "summary_en",
  summaryAr: "summary_ar",
  includedEn: "included_en",
  includedAr: "included_ar",
  excludedEn: "excluded_en",
  excludedAr: "excluded_ar",
  teamSize: "team_size",
  audience: "audience",
  defaultHours: "default_hours",
  isFeatured: "is_featured",
};

/** SET a = $2, b = $3 … for the fields given (the first parameter is the row's key) */
function setClause(input: Record<string, unknown>) {
  const fields = Object.keys(input).filter((k) => input[k] !== undefined && COLUMNS[k]);
  return { fields, sql: fields.map((f, i) => `${COLUMNS[f]} = $${i + 3}`).join(", "), values: fields.map((f) => input[f]) };
}

// PATCH /api/v1/catalogue/categories/:key { nameEn?, nameAr?, descriptionEn?, descriptionAr?, icon?, tint?, photoPosition?, isActive? }
export const updateCategoryRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const input = await parseBody(req, categoryBody);
    const before = await loadCategory(params.key);
    if (input.isActive === false && before.isActive) {
      const left = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM service_categories WHERE is_active AND key <> $1`, [params.key]);
      if (!left?.n) throw new AppError("CATEGORY_LAST", "At least one category has to stay on");
    }
    const set = setClause(input);
    if (set.fields.length) {
      await queryOne(`UPDATE service_categories SET ${set.sql}, updated_by = $2 WHERE key = $1`, [params.key, user.id, ...set.values]);
    }
    const after = await loadCategory(params.key);
    await audit(req, user.id, { action: "catalogue.category_update", entityType: "service_category", entityId: before.id, summary: after.nameEn, changes: diff(before, after, set.fields) });
    return ok(after);
  },
  { permission: "catalogue.manage" },
);

const orderBody = z.object({ keys: z.array(z.string().trim().min(1).max(60)).min(1).max(500) });

/** Saves a new order: `keys` must be exactly the rows' keys */
async function saveOrder(table: string, keys: string[], current: string[], userId: string, q: Queryable) {
  if (keys.length !== current.length || new Set(keys).size !== keys.length || keys.some((k) => !current.includes(k))) {
    throw new AppError("VALIDATION_ERROR", "keys: every item once, in the new order");
  }
  await q.query(
    `UPDATE ${table} AS t SET sort_order = v.pos * 10, updated_by = $2 FROM unnest($1::text[]) WITH ORDINALITY AS v(key, pos) WHERE t.key = v.key AND t.sort_order <> v.pos * 10`,
    [keys, userId],
  );
}

// PUT /api/v1/catalogue/categories/order { keys: [...] } -> the catalogue in the new order (the app's Home follows it)
export const orderCategoriesRoute = route(
  async ({ req, user }) => {
    const { keys } = await parseBody(req, orderBody);
    const current = (await queryRows<{ key: string }>(`SELECT key FROM service_categories`)).map((r) => r.key);
    await withTransaction((tx) => saveOrder("service_categories", keys, current, user.id, tx));
    await audit(req, user.id, { action: "catalogue.category_order", entityType: "service_category", summary: keys.join(", ") });
    return ok({ categories: await loadCatalogue() });
  },
  { permission: "catalogue.manage" },
);

// ---------------------------------------------------------------- services (catalogue types)

const hours = (max: number) => z.coerce.number().min(0).max(max).multipleOf(0.01).nullable();
const typeBody = z
  .object({
    nameEn: name(100),
    nameAr: name(100),
    descriptionEn: text(500),
    descriptionAr: text(500),
    icon: icon.or(z.literal("")),
    pricing: z.enum(["estimate", "quote"]),
    minHours: z.coerce.number().min(0.5, "At least half an hour").max(12).multipleOf(0.25).nullable(),
    baseHours: hours(50),
    roomHours: hours(20),
    bathHours: hours(20),
    sqmPerHour: hours(1000),
    isActive: z.boolean(),
    summaryEn: text(200),
    summaryAr: text(200),
    includedEn: lines(12, 120),
    includedAr: lines(12, 120),
    excludedEn: lines(12, 120),
    excludedAr: lines(12, 120),
    /** The team it usually needs (null: from the hours) */
    teamSize: z.coerce.number().int().min(1).max(5).nullable(),
    audience: z.enum(AUDIENCES),
    /** The hours the booking form starts with (null: the minimum) */
    defaultHours: z.coerce.number().min(1).max(8).multipleOf(0.5).nullable(),
    isFeatured: z.boolean(),
  })
  .partial();
type TypeInput = z.infer<typeof typeBody>;

/** An estimated service needs the cleaning family and a time model that gives some hours */
function checkTimeModel(family: string, t: { pricing: string; minHours: number | null; baseHours: number | null; roomHours: number | null; bathHours: number | null; sqmPerHour: number | null }) {
  if (t.pricing !== "estimate") return;
  if (family !== "cleaning") throw new AppError("ESTIMATE_CLEANING_ONLY", "Only cleaning services can be estimated; the others are priced by quotation");
  const any = [t.baseHours, t.roomHours, t.bathHours, t.sqmPerHour].some((v) => (v ?? 0) > 0);
  if (!t.minHours || !any) throw new AppError("TIME_MODEL_REQUIRED", "An estimated service needs its minimum hours and at least one of: base, per room, per bathroom or m² per worker-hour");
}

async function findType(key: string) {
  const row = await queryOne<TypeRow>(`${TYPE_SELECT} WHERE t.key = $1`, [key]);
  if (!row) throw new AppError("SERVICE_TYPE_NOT_FOUND", "This service doesn't exist in the catalogue");
  return row;
}

// PATCH /api/v1/catalogue/types/:key { nameEn?, nameAr?, descriptionEn?, descriptionAr?, icon?, pricing?, minHours?, baseHours?, roomHours?, bathHours?, sqmPerHour?, isActive? }
export const updateTypeRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const input: TypeInput = await parseBody(req, typeBody);
    const row = await findType(params.key);
    const before = presentType(row);
    const merged = { ...before, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) } as ReturnType<typeof presentType>;
    checkTimeModel(row.family, merged);
    const set = setClause(input);
    if (set.fields.length) await queryOne(`UPDATE service_types SET ${set.sql}, updated_by = $2 WHERE key = $1`, [params.key, user.id, ...set.values]);
    const after = presentType(await findType(params.key), before.photo);
    await audit(req, user.id, { action: "catalogue.type_update", entityType: "service_type", entityId: row.id, summary: after.nameEn, changes: diff(before, after, set.fields) });
    return ok(after);
  },
  { permission: "catalogue.manage" },
);

/** A key for a new row: the English name as lower_case_words, made unique with _2, _3… */
async function newKey(table: "service_types" | "service_areas", nameEn: string) {
  const base = nameEn
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "s_$1")
    .slice(0, 40) || "item";
  const taken = new Set((await queryRows<{ key: string }>(`SELECT key FROM ${table} WHERE key = $1 OR key LIKE $1 || '\\_%'`, [base])).map((r) => r.key));
  if (!taken.has(base) && base.length >= 2) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
}

// POST /api/v1/catalogue/categories/:key/types { nameEn, nameAr, pricing, … } -> 201 the new service (switched on, last in its category)
export const createTypeRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const input = await parseBody(req, typeBody.required({ nameEn: true, nameAr: true, pricing: true }));
    const category = await queryOne<{ id: string; family: string }>(`SELECT id, family FROM service_categories WHERE key = $1`, [params.key]);
    if (!category) throw new AppError("CATEGORY_NOT_FOUND", "This category doesn't exist");
    const t = {
      pricing: input.pricing,
      minHours: input.minHours ?? null,
      baseHours: input.baseHours ?? null,
      roomHours: input.roomHours ?? null,
      bathHours: input.bathHours ?? null,
      sqmPerHour: input.sqmPerHour ?? null,
    };
    checkTimeModel(category.family, t);
    const key = await newKey("service_types", input.nameEn);
    const row = await queryOne<{ id: string }>(
      `INSERT INTO service_types (category_id, key, name_en, name_ar, description_en, description_ar, icon, pricing, min_hours, base_hours, room_hours, bath_hours, sqm_per_hour, is_active, sort_order, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
               (SELECT COALESCE(max(sort_order), 0) + 10 FROM service_types WHERE category_id = $1), $15)
       RETURNING id`,
      [category.id, key, input.nameEn, input.nameAr, input.descriptionEn ?? "", input.descriptionAr ?? "", input.icon ?? "", t.pricing, t.minHours, t.baseHours, t.roomHours, t.bathHours, t.sqmPerHour, input.isActive ?? true, user.id],
    );
    // The app's extra fields, when given
    const APP_FIELDS = ["summaryEn", "summaryAr", "includedEn", "includedAr", "excludedEn", "excludedAr", "teamSize", "audience", "defaultHours", "isFeatured"];
    const more = setClause(Object.fromEntries(Object.entries(input).filter(([k]) => APP_FIELDS.includes(k))));
    if (more.fields.length) await queryOne(`UPDATE service_types SET ${more.sql}, updated_by = $2 WHERE key = $1`, [key, user.id, ...more.values]);
    await audit(req, user.id, { action: "catalogue.type_create", entityType: "service_type", entityId: row!.id, summary: `${input.nameEn} (${params.key})` });
    return created(presentType(await findType(key)));
  },
  { permission: "catalogue.manage" },
);

// PUT /api/v1/catalogue/categories/:key/types/order { keys: [...] } -> the category, its services in the new order
export const orderTypesRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const { keys } = await parseBody(req, orderBody);
    const current = (await queryRows<{ key: string }>(`SELECT t.key FROM service_types t JOIN service_categories c ON c.id = t.category_id WHERE c.key = $1`, [params.key])).map((r) => r.key);
    if (!current.length) throw new AppError("CATEGORY_NOT_FOUND", "This category doesn't exist");
    await withTransaction((tx) => saveOrder("service_types", keys, current, user.id, tx));
    await audit(req, user.id, { action: "catalogue.type_order", entityType: "service_category", entityId: params.key, summary: keys.join(", ") });
    return ok(await loadCategory(params.key));
  },
  { permission: "catalogue.manage" },
);

// ---------------------------------------------------------------- areas

interface AreaRow {
  id: string;
  key: string;
  name_en: string;
  name_ar: string;
  is_active: boolean;
  sort_order: number;
  zones: number[];
  boundary: unknown;
}
// `zones`: the Qatar zone numbers it covers; `boundary`: its outline for the app's map (GeoJSON, [longitude, latitude])
const presentArea = (a: AreaRow) => ({ id: a.id, key: a.key, nameEn: a.name_en, nameAr: a.name_ar, isActive: a.is_active, sortOrder: a.sort_order, zones: a.zones ?? [], boundary: a.boundary ?? null });
const listAreas = async () =>
  (await queryRows<AreaRow>(`SELECT id, key, name_en, name_ar, is_active, sort_order, zones, boundary FROM service_areas ORDER BY sort_order, key`)).map(presentArea);

// GET /api/v1/catalogue/areas -> { areas: [...] }
export const listAreasRoute = route(async () => ok({ areas: await listAreas() }), { permission: "catalogue.view" });

/** An outline as pasted (a GeoJSON geometry, Feature or one-feature FeatureCollection, or its text); null removes it */
const boundaryField = z.unknown().transform((v, ctx) => {
  try {
    return readBoundary(v);
  } catch (error) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: (error as Error).message });
    return z.NEVER;
  }
});
const areaBody = z
  .object({ nameEn: name(80), nameAr: name(80), isActive: z.boolean(), zones: z.array(z.coerce.number().int().min(1).max(98)).max(60).transform(readZones), boundary: boundaryField })
  .partial();

// POST /api/v1/catalogue/areas { nameEn, nameAr, zones?, boundary? } -> 201 { areas }
export const createAreaRoute = route(
  async ({ req, user }) => {
    const input = await parseBody(req, areaBody.required({ nameEn: true, nameAr: true }));
    const key = await newKey("service_areas", input.nameEn);
    await queryOne(
      `INSERT INTO service_areas (key, name_en, name_ar, is_active, sort_order, updated_by, zones, boundary)
       VALUES ($1, $2, $3, $4, (SELECT COALESCE(max(sort_order), 0) + 10 FROM service_areas), $5, $6, $7)`,
      [key, input.nameEn, input.nameAr, input.isActive ?? true, user.id, input.zones ?? [], input.boundary ?? null],
    );
    await audit(req, user.id, { action: "catalogue.area_create", entityType: "service_area", entityId: key, summary: input.nameEn });
    return created({ areas: await listAreas() });
  },
  { permission: "catalogue.manage" },
);

// PATCH /api/v1/catalogue/areas/:key { nameEn?, nameAr?, isActive?, zones?, boundary? } -> { areas } (`boundary`: a GeoJSON
// Polygon or MultiPolygon in Qatar, [longitude, latitude]; null removes it · VALIDATION_ERROR with why)
export const updateAreaRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const input = await parseBody(req, areaBody);
    const before = (await listAreas()).find((a) => a.key === params.key);
    if (!before) throw new AppError("AREA_NOT_FOUND", "This area doesn't exist");
    if (input.isActive === false && before.isActive) {
      const left = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM service_areas WHERE is_active AND key <> $1`, [params.key]);
      if (!left?.n) throw new AppError("AREA_LAST", "At least one area has to stay on");
    }
    const set = setClause(input);
    if (set.fields.length) await queryOne(`UPDATE service_areas SET ${set.sql}, updated_by = $2 WHERE key = $1`, [params.key, user.id, ...set.values]);
    const areas = await listAreas();
    await audit(req, user.id, { action: "catalogue.area_update", entityType: "service_area", entityId: params.key, summary: before.nameEn, changes: diff(before, areas.find((a) => a.key === params.key)!, set.fields) });
    return ok({ areas });
  },
  { permission: "catalogue.manage" },
);

// PUT /api/v1/catalogue/areas/order { keys } -> { areas }
export const orderAreasRoute = route(
  async ({ req, user }) => {
    const { keys } = await parseBody(req, orderBody);
    const current = (await queryRows<{ key: string }>(`SELECT key FROM service_areas`)).map((r) => r.key);
    await withTransaction((tx) => saveOrder("service_areas", keys, current, user.id, tx));
    await audit(req, user.id, { action: "catalogue.area_order", entityType: "service_area", summary: keys.join(", ") });
    return ok({ areas: await listAreas() });
  },
  { permission: "catalogue.manage" },
);

// ---------------------------------------------------------------- closed days

interface ClosedRow {
  id: string;
  day: string;
  name_en: string;
  name_ar: string;
}
const presentClosed = (r: ClosedRow) => ({ id: r.id, day: r.day, nameEn: r.name_en, nameAr: r.name_ar });
/** From a month ago on (older ones stay in the database) */
const listClosed = async () =>
  (await queryRows<ClosedRow>(`SELECT id, to_char(day, 'YYYY-MM-DD') AS day, name_en, name_ar FROM service_closed_days WHERE day >= (now() AT TIME ZONE 'Asia/Qatar')::date - 31 ORDER BY day`)).map(presentClosed);

// GET /api/v1/catalogue/closed-days -> { closedDays: [{ id, day, nameEn, nameAr }] }
export const listClosedRoute = route(async () => ok({ closedDays: await listClosed() }), { permission: "catalogue.view" });

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "A date (YYYY-MM-DD)").refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), "A real date");
const closedBody = z.object({ day, nameEn: name(100), nameAr: text(100).default("") });

/** Qatar's date today (YYYY-MM-DD) */
const todayInQatar = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);

/** Saves a closed day: the row as saved */
async function saveClosed(id: string | null, input: z.infer<typeof closedBody>, userId: string) {
  if (input.day < todayInQatar()) throw new AppError("DAY_PAST", "Choose today or a later day");
  const returning = `RETURNING id, to_char(day, 'YYYY-MM-DD') AS day, name_en, name_ar`;
  try {
    if (id) {
      const row = await queryOne<ClosedRow>(`UPDATE service_closed_days SET day = $2, name_en = $3, name_ar = $4 WHERE id = $1 ${returning}`, [id, input.day, input.nameEn, input.nameAr]);
      if (!row) throw new AppError("CLOSED_DAY_NOT_FOUND", "This closed day doesn't exist");
      return presentClosed(row);
    }
    const row = await queryOne<ClosedRow>(`INSERT INTO service_closed_days (day, name_en, name_ar, created_by) VALUES ($1, $2, $3, $4) ${returning}`, [input.day, input.nameEn, input.nameAr, userId]);
    return presentClosed(row!);
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new AppError("DAY_TAKEN", "That day is already closed");
    throw error;
  }
}

// POST /api/v1/catalogue/closed-days { day, nameEn, nameAr } -> 201 { closedDay, closedDays }
export const createClosedRoute = route(
  async ({ req, user }) => {
    const input = await parseBody(req, closedBody);
    const closedDay = await saveClosed(null, input, user.id);
    await audit(req, user.id, { action: "catalogue.closed_day_create", entityType: "closed_day", entityId: closedDay.id, summary: `${input.day} ${input.nameEn}` });
    return created({ closedDay, closedDays: await listClosed() });
  },
  { permission: "catalogue.manage" },
);

const uuid = z.string().uuid();

// PUT /api/v1/catalogue/closed-days/:id { day, nameEn, nameAr } -> { closedDay, closedDays }
export const updateClosedRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    if (!uuid.safeParse(params.id).success) throw new AppError("CLOSED_DAY_NOT_FOUND", "This closed day doesn't exist");
    const input = await parseBody(req, closedBody);
    const closedDay = await saveClosed(params.id, input, user.id);
    await audit(req, user.id, { action: "catalogue.closed_day_update", entityType: "closed_day", entityId: params.id, summary: `${input.day} ${input.nameEn}` });
    return ok({ closedDay, closedDays: await listClosed() });
  },
  { permission: "catalogue.manage" },
);

// DELETE /api/v1/catalogue/closed-days/:id -> { closedDays }
export const deleteClosedRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const row = uuid.safeParse(params.id).success
      ? await queryOne<ClosedRow>(`DELETE FROM service_closed_days WHERE id = $1 RETURNING id, to_char(day, 'YYYY-MM-DD') AS day, name_en, name_ar`, [params.id])
      : null;
    if (!row) throw new AppError("CLOSED_DAY_NOT_FOUND", "This closed day doesn't exist");
    await audit(req, user.id, { action: "catalogue.closed_day_delete", entityType: "closed_day", entityId: row.id, summary: `${row.day} ${row.name_en}` });
    return ok({ closedDays: await listClosed() });
  },
  { permission: "catalogue.manage" },
);
