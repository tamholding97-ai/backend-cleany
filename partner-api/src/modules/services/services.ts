import { z } from "zod";
import {
  SERVICE_JOINS,
  SERVICE_SHOWS,
  categoryOpen,
  cleanPrice,
  pendingText,
  priceTypesFor,
  type ServiceReviewStatus,
  type ServiceText,
} from "@cleany/rules/catalog";
import { profileEditable } from "@cleany/rules/partners";
import { PRICE_TYPES, type PriceType } from "@cleany/rules/pricing";
import { env } from "@/config/env";
import { isUniqueViolation, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { formFile, readForm, removeCurrent, savePicture } from "@/modules/partner/files";
import { toIso } from "@/utils/validation";

// The company's Services & prices: the catalogue services it offers, at its own prices. Prices and switching a
// service on or off go live at once; a new service, or a new name or description on a live one, waits for
// Cleany's team (Cleany's own company needs no approval). A category is open while its wallet holds money:
// only then do its services show in the app, and only then can the company change them (a closed category is
// read-only until money is moved into it, see ../wallets).

interface CategoryRow {
  key: string;
  family: string;
  name_en: string;
  name_ar: string;
  is_active: boolean;
  balance: string | null;
}

interface TypeRow {
  key: string;
  icon: string | null;
  category_key: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  pricing: "estimate" | "quote";
  min_hours: string | null;
  is_active: boolean;
}

interface ServiceRow {
  id: string;
  type_icon: string | null;
  category_key: string;
  type_key: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  price_type: PriceType;
  price: string | null;
  min_hours: string | null;
  is_active: boolean;
  review_status: ServiceReviewStatus;
  pending_changes: Partial<ServiceText> | null;
  review_note: string | null;
  submitted_at: Date | null;
  reviewed_at: Date | null;
  updated_at: Date;
  live: boolean;
}

const SERVICE_COLUMNS = `s.id, s.category_key, s.type_key, t.icon AS type_icon, s.name_en, s.name_ar, s.description_en, s.description_ar, s.price_type, s.price,
  s.min_hours, s.is_active, s.review_status, s.pending_changes, s.review_note, s.submitted_at, s.reviewed_at, s.updated_at,
  ${SERVICE_SHOWS} AS live`;

const n = (v: string | null) => (v === null ? null : Number(v));

interface Photo {
  small: string | null;
  medium: string | null;
  large: string | null;
}

/** The services' photos: the one customers see, and a new one waiting for Cleany (a partner's) */
async function photosOf(ids: string[], q?: Queryable) {
  const out = new Map<string, { photo: Photo | null; pending: Photo | null }>();
  if (!ids.length) return out;
  const base = env().MEDIA_BASE_URL.replace(/\/$/, "");
  const rows = await queryRows<{ owner_id: string; purpose: "photo" | "photo_pending"; variants: Record<string, { key: string }> }>(
    `SELECT owner_id, purpose, variants FROM attachments
     WHERE owner_type = 'company_service' AND purpose IN ('photo', 'photo_pending') AND owner_id = ANY($1::uuid[]) AND status = 'active'`,
    [ids],
    q,
  );
  for (const r of rows) {
    const url = (name: string) => (r.variants[name] ? `${base}/${r.variants[name].key}` : null);
    const entry = out.get(r.owner_id) ?? { photo: null, pending: null };
    entry[r.purpose === "photo" ? "photo" : "pending"] = { small: url("small"), medium: url("medium"), large: url("large") };
    out.set(r.owner_id, entry);
  }
  return out;
}

function presentService(s: ServiceRow, photos: { photo: Photo | null; pending: Photo | null } | null) {
  return {
    id: s.id,
    categoryKey: s.category_key,
    typeKey: s.type_key,
    /** The catalogue service's icon key (the same as the customer app's), or null */
    icon: s.type_icon,
    nameEn: s.name_en,
    nameAr: s.name_ar,
    descriptionEn: s.description_en,
    descriptionAr: s.description_ar,
    /** hourly (per worker-hour) · fixed (the visit) · from (a starting price; the request gets a quotation) · quote */
    priceType: s.price_type,
    price: n(s.price),
    /** Your own minimum hours (null: the catalogue's) */
    minHours: n(s.min_hours),
    isActive: s.is_active,
    /** The photo customers see */
    photo: photos?.photo ?? null,
    /** A new photo waiting for Cleany (customers keep seeing the current one meanwhile) */
    pendingPhoto: photos?.pending ?? null,
    /** pending: waiting for Cleany · approved · rejected (reviewNote says why: change it to send it again) */
    reviewStatus: s.review_status,
    /** A new name or description waiting for Cleany; customers see the current one meanwhile */
    pendingChanges: s.pending_changes,
    reviewNote: s.review_note,
    submittedAt: toIso(s.submitted_at),
    reviewedAt: toIso(s.reviewed_at),
    /** Customers can book it now */
    live: s.live,
    updatedAt: toIso(s.updated_at),
  };
}

async function company(user: AuthUser, q?: Queryable) {
  const row = await queryOne<{ kind: "cleany" | "partner"; categories: string[]; materials_per_hour: string }>(
    `SELECT kind, categories, materials_per_hour FROM companies WHERE id = $1`,
    [user.companyId],
    q,
  );
  if (!row) throw new AppError("TOKEN_INVALID", "Sign in again", 401);
  return row;
}

async function loadServices(user: AuthUser) {
  const c = await company(user);
  const [categories, types, services] = await Promise.all([
    queryRows<CategoryRow>(
      `SELECT c.key, c.family, c.name_en, c.name_ar, c.is_active, w.balance
       FROM service_categories c
       LEFT JOIN company_wallets w ON w.company_id = $1 AND w.category_key = c.key
       WHERE c.key = ANY($2::text[]) ORDER BY c.sort_order, c.key`,
      [user.companyId, c.categories],
    ),
    queryRows<TypeRow>(
      `SELECT t.key, t.icon, c.key AS category_key, t.name_en, t.name_ar, t.description_en, t.description_ar, t.pricing, t.min_hours, t.is_active
       FROM service_types t JOIN service_categories c ON c.id = t.category_id
       WHERE c.key = ANY($1::text[]) ORDER BY t.sort_order, t.key`,
      [c.categories],
    ),
    queryRows<ServiceRow>(`SELECT ${SERVICE_COLUMNS} FROM company_services s ${SERVICE_JOINS} WHERE s.company_id = $1 AND s.deleted_at IS NULL`, [user.companyId]),
  ]);
  const photos = await photosOf(services.map((s) => s.id));
  const byType = new Map(services.map((s) => [s.type_key, s]));
  return {
    company: { kind: c.kind, materialsPerHour: Number(c.materials_per_hour) },
    categories: categories.map((cat) => {
      const balance = Number(cat.balance ?? 0);
      return {
        key: cat.key,
        family: cat.family,
        nameEn: cat.name_en,
        nameAr: cat.name_ar,
        /** Switched on in Cleany's catalogue */
        isActive: cat.is_active,
        /** The category's wallet */
        balance,
        /** Its services show in the app and can be changed (Cleany's categories are always open) */
        open: categoryOpen({ companyKind: c.kind, categoryBalance: balance }),
        types: types
          .filter((t) => t.category_key === cat.key)
          // A catalogue service Cleany switched off stays listed only if the company already offers it
          .filter((t) => t.is_active || byType.has(t.key))
          .map((t) => {
            const s = byType.get(t.key);
            return {
              key: t.key,
              icon: t.icon,
              nameEn: t.name_en,
              nameAr: t.name_ar,
              descriptionEn: t.description_en,
              descriptionAr: t.description_ar,
              /** estimate: the booking form estimates it · quote: always a quotation */
              pricing: t.pricing,
              /** The ways you can price it */
              priceTypes: priceTypesFor(t.pricing),
              /** The catalogue's minimum hours */
              minHours: n(t.min_hours),
              isActive: t.is_active,
              /** Your service, or null when you don't offer it */
              service: s ? presentService(s, photos.get(s.id) ?? null) : null,
            };
          }),
      };
    }),
  };
}

// GET /api/v1/services -> { company: { kind, materialsPerHour }, categories: [{ key, …, balance, open, types: [{ key, …, service | null }] }] }
export const listRoute = route(async ({ user }) => ok(await loadServices(user)), { empty: { company: null, categories: [] } });

const PROBLEMS = {
  PRICE_TYPE_NOT_AVAILABLE: "This service is priced by quotation: choose a starting price or a quotation",
  PRICE_REQUIRED: "Enter the price",
  PRICE_RANGE: "A price from QAR 1 to 100,000",
  MIN_HOURS_RANGE: "Minimum hours from 0.5 to 12, in quarter hours",
} as const;

function checkPrice(input: { priceType: PriceType; price?: number | null; minHours?: number | null }, pricing: "estimate" | "quote") {
  const result = cleanPrice(input, pricing);
  if (!result.ok) throw new AppError(result.problem, PROBLEMS[result.problem]);
  return result.value;
}

/** The category's wallet holds money (or the company is Cleany) */
async function assertOpen(user: AuthUser, categoryKey: string, q?: Queryable) {
  if (user.companyKind === "cleany") return;
  const w = await queryOne<{ balance: string }>(`SELECT balance FROM company_wallets WHERE company_id = $1 AND category_key = $2`, [user.companyId, categoryKey], q);
  if (!(Number(w?.balance ?? 0) > 0)) throw new AppError("CATEGORY_CLOSED", "Move money to this category's wallet to open it first");
}

const text = (max: number) => z.string().trim().max(max);
const price = z.coerce.number().min(0).max(100_000).nullable();
const minHours = z.coerce.number().min(0).max(24).nullable();

const createBody = z.object({
  typeKey: z.string().trim().min(1).max(60),
  /** Your own name and description (the catalogue's when left out) */
  nameEn: text(100).min(1).optional(),
  nameAr: text(100).optional(),
  descriptionEn: text(1000).optional(),
  descriptionAr: text(1000).optional(),
  priceType: z.enum(PRICE_TYPES),
  price: price.optional(),
  minHours: minHours.optional(),
  isActive: z.boolean().default(true),
});

async function findService(user: AuthUser, id: string, q?: Queryable, lock = false) {
  const row = z.string().uuid().safeParse(id).success
    ? await queryOne<ServiceRow>(
        `SELECT ${SERVICE_COLUMNS} FROM company_services s ${SERVICE_JOINS} WHERE s.id = $1 AND s.company_id = $2 AND s.deleted_at IS NULL${lock ? " FOR UPDATE OF s" : ""}`,
        [id, user.companyId],
        q,
      )
    : null;
  if (!row) throw new AppError("SERVICE_NOT_FOUND", "This service doesn't exist");
  return row;
}

const present = async (row: ServiceRow) => presentService(row, (await photosOf([row.id])).get(row.id) ?? null);

/** A partner adds services once its agreement is verified (Cleany's own company any time) */
async function assertCanOffer(user: AuthUser) {
  if (user.companyKind === "cleany") return;
  if (!profileEditable(user.partnerStatus)) throw new AppError("SERVICES_NOT_YET", "You can add services once your agreement is verified");
}

// POST /api/v1/services { typeKey, priceType, price?, minHours?, nameEn?, nameAr?, descriptionEn?, descriptionAr?, isActive? }
//   -> 201 the service, waiting for Cleany's approval
export const createRoute = route(async ({ req, user }) => {
  const input = await parseBody(req, createBody);
  const c = await company(user);
  const type = await queryOne<TypeRow>(
    `SELECT t.key, t.icon, c.key AS category_key, t.name_en, t.name_ar, t.description_en, t.description_ar, t.pricing, t.min_hours, t.is_active
     FROM service_types t JOIN service_categories c ON c.id = t.category_id WHERE t.key = $1 AND t.is_active`,
    [input.typeKey],
  );
  if (!type) throw new AppError("SERVICE_TYPE_NOT_FOUND", "This service isn't in Cleany's catalogue");
  if (!c.categories.includes(type.category_key)) throw new AppError("CATEGORY_NOT_YOURS", "Your company doesn't work in this category");
  await assertCanOffer(user);
  await assertOpen(user, type.category_key);
  const p = checkPrice(input, type.pricing);
  const cleany = user.companyKind === "cleany";
  let id: string;
  try {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO company_services (company_id, category_key, type_key, name_en, name_ar, description_en, description_ar, price_type, price, min_hours,
                                     is_active, review_status, submitted_at, reviewed_at, updated_by_type, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CASE WHEN $13 THEN NULL ELSE now() END, CASE WHEN $13 THEN now() END, 'company_user', $14)
       RETURNING id`,
      [
        user.companyId,
        type.category_key,
        type.key,
        input.nameEn ?? type.name_en,
        input.nameAr ?? type.name_ar,
        input.descriptionEn ?? type.description_en,
        input.descriptionAr ?? type.description_ar,
        p.priceType,
        p.price,
        p.minHours,
        input.isActive,
        cleany ? "approved" : "pending",
        cleany,
        user.id,
      ],
    );
    id = row!.id;
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("SERVICE_EXISTS", "You already offer this service");
    throw error;
  }
  return created(await present(await findService(user, id)));
});

const updateBody = z
  .object({
    nameEn: text(100).min(1),
    nameAr: text(100),
    descriptionEn: text(1000),
    descriptionAr: text(1000),
    priceType: z.enum(PRICE_TYPES),
    price,
    minHours,
    isActive: z.boolean(),
  })
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), "Nothing to change");

const TEXT_FIELDS = ["nameEn", "nameAr", "descriptionEn", "descriptionAr"] as const;

/** The same text waiting (whatever order the keys come in) */
const sameText = (a: Partial<ServiceText> | null, b: Partial<ServiceText> | null) => TEXT_FIELDS.every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));

// PATCH /api/v1/services/:id { priceType?, price?, minHours?, isActive?, nameEn?, nameAr?, descriptionEn?, descriptionAr? }
//   -> the service. Prices and on/off: live at once. Name and description: a live service keeps its current text
//   until Cleany approves the new one (pendingChanges); a service not approved yet changes and is sent again.
export const updateRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseBody(req, updateBody);
  await withTransaction(async (tx) => {
    const row = await findService(user, params.id, tx, true);
    await assertOpen(user, row.category_key, tx);
    const sets: string[] = [];
    const values: unknown[] = [];
    const set = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length + 1}`);
    };

    if (input.priceType !== undefined || input.price !== undefined || input.minHours !== undefined) {
      const type = await queryOne<{ pricing: "estimate" | "quote" }>(`SELECT pricing FROM service_types WHERE key = $1`, [row.type_key], tx);
      const p = checkPrice(
        {
          priceType: input.priceType ?? row.price_type,
          price: input.price !== undefined ? input.price : n(row.price),
          minHours: input.minHours !== undefined ? input.minHours : n(row.min_hours),
        },
        type?.pricing ?? "quote",
      );
      set("price_type", p.priceType);
      set("price", p.price);
      set("min_hours", p.minHours);
    }
    if (input.isActive !== undefined) set("is_active", input.isActive);

    const change: Partial<ServiceText> = Object.fromEntries(TEXT_FIELDS.filter((k) => input[k] !== undefined).map((k) => [k, input[k]]));
    const columns = { nameEn: "name_en", nameAr: "name_ar", descriptionEn: "description_en", descriptionAr: "description_ar" } as const;
    if (user.companyKind === "cleany") {
      for (const [k, v] of Object.entries(change)) set(columns[k as keyof ServiceText], v);
    } else if (row.review_status === "approved") {
      // Live: the new text waits; customers keep seeing the current one
      if (Object.keys(change).length) {
        const live = { nameEn: row.name_en, nameAr: row.name_ar, descriptionEn: row.description_en, descriptionAr: row.description_ar };
        const waiting = pendingText(live, row.pending_changes, change);
        set("pending_changes", waiting ? JSON.stringify(waiting) : null);
        if (!sameText(waiting, row.pending_changes)) {
          // (a new photo waiting keeps it in Cleany's list)
          sets.push(
            waiting
              ? "submitted_at = now()"
              : `submitted_at = CASE WHEN EXISTS (SELECT 1 FROM attachments pa WHERE pa.owner_type = 'company_service' AND pa.owner_id = company_services.id AND pa.purpose = 'photo_pending' AND pa.status = 'active') THEN submitted_at END`,
            "review_note = NULL",
          );
        }
      }
    } else {
      // Not live yet (waiting, or turned down): it changes as it is and goes (back) to Cleany
      for (const [k, v] of Object.entries(change)) set(columns[k as keyof ServiceText], v);
      sets.push("review_status = 'pending'", "submitted_at = now()", "review_note = NULL");
    }

    if (!sets.length) return;
    sets.push(`updated_by_type = 'company_user'`, `updated_by = $${values.length + 2}`);
    await tx.query(`UPDATE company_services SET ${sets.join(", ")} WHERE id = $1`, [row.id, ...values, user.id]);
  });
  return ok(await present(await findService(user, params.id)));
});

// DELETE /api/v1/services/:id -> you stop offering it (kept for past orders)
export const deleteRoute = route<{ id: string }>(async ({ params, user }) => {
  const row = await findService(user, params.id);
  await assertOpen(user, row.category_key);
  await queryOne(`UPDATE company_services SET deleted_at = now(), is_active = false, updated_by_type = 'company_user', updated_by = $2 WHERE id = $1`, [row.id, user.id]);
  return ok({ id: row.id });
});

const materialsBody = z.object({ materialsPerHour: z.coerce.number().min(0).max(100).multipleOf(0.01) });

// PUT /api/v1/services/materials { materialsPerHour } -> your price for cleaning materials, per worker-hour (when you bring them)
export const materialsRoute = route(async ({ req, user }) => {
  const { materialsPerHour } = await parseBody(req, materialsBody);
  await queryOne(`UPDATE companies SET materials_per_hour = $2 WHERE id = $1`, [user.companyId, materialsPerHour]);
  return ok({ materialsPerHour });
});

// ---------------------------------------------------------------- photos

/** A service still waits for Cleany for something else than its photo */
const otherwiseWaiting = async (id: string, q: Queryable) =>
  Boolean((await queryOne<{ id: string }>(`SELECT id FROM company_services WHERE id = $1 AND (review_status <> 'approved' OR pending_changes IS NOT NULL)`, [id], q))?.id);

// POST /api/v1/services/:id/photo (multipart: file; JPG, PNG or WebP) -> the service. A partner's photo waits for Cleany
// (pendingPhoto) like a new name; customers keep seeing the current one. Cleany's own company: live at once.
export const uploadPhotoRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const form = await readForm(req);
  const file = formFile(form);
  const body = Buffer.from(await file.arrayBuffer());
  await withTransaction(async (tx) => {
    const row = await findService(user, params.id, tx, true);
    await assertOpen(user, row.category_key, tx);
    const cleany = user.companyKind === "cleany";
    const purpose = cleany ? "photo" : "photo_pending";
    await removeCurrent(tx, "company_service", row.id, purpose);
    await savePicture(tx, body, { ownerType: "company_service", ownerId: row.id, purpose, originalName: file.name, user }, "services");
    if (cleany) return;
    // Waiting again: a service not approved yet is sent again as it is; a live one's photo joins its other changes
    await tx.query(
      `UPDATE company_services
          SET review_status = CASE WHEN review_status = 'rejected' THEN 'pending' ELSE review_status END,
              submitted_at = now(), review_note = NULL, updated_by_type = 'company_user', updated_by = $2
        WHERE id = $1`,
      [row.id, user.id],
    );
  });
  return ok(await present(await findService(user, params.id)));
});

// DELETE /api/v1/services/:id/photo -> the service: a photo waiting for Cleany is dropped; otherwise the photo is removed
export const removePhotoRoute = route<{ id: string }>(async ({ params, user }) => {
  await withTransaction(async (tx) => {
    const row = await findService(user, params.id, tx, true);
    await assertOpen(user, row.category_key, tx);
    const photos = (await photosOf([row.id], tx)).get(row.id);
    if (photos?.pending) {
      await removeCurrent(tx, "company_service", row.id, "photo_pending");
      // Nothing else waits on a live service: it's no longer in Cleany's list
      if (!(await otherwiseWaiting(row.id, tx))) await tx.query(`UPDATE company_services SET submitted_at = NULL WHERE id = $1`, [row.id]);
    } else if (photos?.photo) {
      await removeCurrent(tx, "company_service", row.id, "photo");
    } else {
      throw new AppError("PICTURE_NOT_FOUND", "There's no photo to remove");
    }
  });
  return ok(await present(await findService(user, params.id)));
});
