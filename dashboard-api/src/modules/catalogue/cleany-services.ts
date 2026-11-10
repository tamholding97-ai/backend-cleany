import { z } from "zod";
import { PRICE_TYPES } from "@cleany/rules/pricing";
import { audit, diff } from "@/lib/audit";
import { isUniqueViolation, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import {
  SERVICE_COLUMNS,
  catalogueType,
  checkPrice,
  cleanyCompany,
  listCatalogueTypes,
  photosOf,
  presentService,
  type CompanyServiceRow,
} from "./company-services";

// Services & pricing -> Cleany's services: what Cleany (company no. 1) offers from the catalogue, at its own
// prices. Kept by the team and live at once (no review). Partners keep theirs in their own dashboard.

const n = (v: string | null) => (v === null ? null : Number(v));

async function loadCleanyServices() {
  const company = await cleanyCompany();
  const [types, services] = await Promise.all([
    listCatalogueTypes(),
    queryRows<CompanyServiceRow>(`SELECT ${SERVICE_COLUMNS} FROM company_services s WHERE s.company_id = $1 AND s.deleted_at IS NULL`, [company.id]),
  ]);
  const photo = await photosOf(services.map((s) => s.id));
  const byType = new Map(services.map((s) => [s.type_key, s]));
  const categories = new Map<string, { key: string; family: string; nameEn: string; nameAr: string; isActive: boolean; types: unknown[] }>();
  for (const t of types) {
    if (!categories.has(t.category_key)) {
      categories.set(t.category_key, { key: t.category_key, family: t.category_family, nameEn: t.category_name_en, nameAr: t.category_name_ar, isActive: t.category_active, types: [] });
    }
    const service = byType.get(t.key);
    categories.get(t.category_key)!.types.push({
      key: t.key,
      nameEn: t.name_en,
      nameAr: t.name_ar,
      descriptionEn: t.description_en,
      descriptionAr: t.description_ar,
      /** estimate: Cleany can price it hourly or fixed (the booking form estimates it) · quote: from or quote */
      pricing: t.pricing,
      /** The catalogue's minimum hours */
      minHours: n(t.min_hours),
      isActive: t.is_active,
      /** Cleany's service, or null when Cleany doesn't offer it */
      service: service ? presentService(service, photo(service.id)) : null,
    });
  }
  return {
    company: { id: company.id, nameEn: company.name_en, nameAr: company.name_ar, materialsPerHour: Number(company.materials_per_hour) },
    categories: [...categories.values()],
  };
}

// GET /api/v1/cleany-services -> { company: { …, materialsPerHour }, categories: [{ key, …, types: [{ key, …, service | null }] }] }
export const listRoute = route(async () => ok(await loadCleanyServices()), { permission: "catalogue.view" });

const text = (max: number) => z.string().trim().max(max);
const price = z.coerce.number().min(0).max(100_000).nullable();
const minHours = z.coerce.number().min(0).max(24).nullable();

const createBody = z.object({
  typeKey: z.string().trim().min(1).max(60),
  /** Cleany's own name and description (the catalogue's when left out) */
  nameEn: text(100).min(1).optional(),
  nameAr: text(100).optional(),
  descriptionEn: text(1000).optional(),
  descriptionAr: text(1000).optional(),
  priceType: z.enum(PRICE_TYPES),
  price: price.optional(),
  minHours: minHours.optional(),
  isActive: z.boolean().default(true),
});

async function findCleanyService(id: string) {
  const company = await cleanyCompany();
  const row = z.string().uuid().safeParse(id).success
    ? await queryOne<CompanyServiceRow>(`SELECT ${SERVICE_COLUMNS} FROM company_services s WHERE s.id = $1 AND s.company_id = $2 AND s.deleted_at IS NULL`, [id, company.id])
    : null;
  if (!row) throw new AppError("SERVICE_NOT_FOUND", "This service doesn't exist");
  return row;
}

const present = async (row: CompanyServiceRow) => presentService(row, (await photosOf([row.id]))(row.id));

// POST /api/v1/cleany-services { typeKey, priceType, price?, minHours?, nameEn?, nameAr?, descriptionEn?, descriptionAr?, isActive? }
//   -> 201 Cleany's new service (live at once)
export const createRoute = route(
  async ({ req, user }) => {
    const input = await parseBody(req, createBody);
    const [company, type] = await Promise.all([cleanyCompany(), catalogueType(input.typeKey)]);
    const p = checkPrice(input, type.pricing);
    let row: CompanyServiceRow | null;
    try {
      row = await queryOne<CompanyServiceRow>(
        `INSERT INTO company_services AS s (company_id, category_key, type_key, name_en, name_ar, description_en, description_ar, price_type, price, min_hours,
                                            is_active, review_status, reviewed_by, reviewed_at, updated_by_type, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'approved', $12, now(), 'admin', $12)
         RETURNING ${SERVICE_COLUMNS}`,
        [
          company.id,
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
          user.id,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError("SERVICE_EXISTS", "Cleany already offers this service");
      throw error;
    }
    await audit(req, user.id, { action: "cleany_service.create", entityType: "company_service", entityId: row!.id, summary: `${row!.name_en} (${p.priceType}${p.price === null ? "" : ` ${p.price}`})` });
    return created(await present(row!));
  },
  { permission: "catalogue.manage" },
);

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
  .partial();

const UPDATE_COLUMNS: Record<string, string> = {
  nameEn: "name_en",
  nameAr: "name_ar",
  descriptionEn: "description_en",
  descriptionAr: "description_ar",
  isActive: "is_active",
};

// PATCH /api/v1/cleany-services/:id { nameEn?, nameAr?, descriptionEn?, descriptionAr?, priceType?, price?, minHours?, isActive? }
export const updateRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const input = await parseBody(req, updateBody);
    const row = await findCleanyService(params.id);
    const before = await present(row);
    const type = await catalogueType(row.type_key);
    const pricing = input.priceType !== undefined || input.price !== undefined || input.minHours !== undefined;
    const p = pricing
      ? checkPrice(
          {
            priceType: input.priceType ?? row.price_type,
            price: input.price !== undefined ? input.price : n(row.price),
            minHours: input.minHours !== undefined ? input.minHours : n(row.min_hours),
          },
          type.pricing,
        )
      : null;
    const fields = Object.keys(UPDATE_COLUMNS).filter((k) => input[k as keyof typeof input] !== undefined);
    const sets = fields.map((f, i) => `${UPDATE_COLUMNS[f]} = $${i + 3}`);
    const values: unknown[] = fields.map((f) => input[f as keyof typeof input]);
    if (p) {
      sets.push(`price_type = $${values.length + 3}`, `price = $${values.length + 4}`, `min_hours = $${values.length + 5}`);
      values.push(p.priceType, p.price, p.minHours);
    }
    const after = sets.length
      ? await queryOne<CompanyServiceRow>(
          `UPDATE company_services s SET ${sets.join(", ")}, updated_by_type = 'admin', updated_by = $2 WHERE s.id = $1 RETURNING ${SERVICE_COLUMNS}`,
          [row.id, user.id, ...values],
        )
      : row;
    const shown = await present(after!);
    await audit(req, user.id, {
      action: "cleany_service.update",
      entityType: "company_service",
      entityId: row.id,
      summary: shown.nameEn,
      changes: diff(before, shown, [...fields, ...(p ? ["priceType", "price", "minHours"] : [])]),
    });
    return ok(shown);
  },
  { permission: "catalogue.manage" },
);

// DELETE /api/v1/cleany-services/:id -> Cleany stops offering it (kept for past orders)
export const deleteRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const row = await findCleanyService(params.id);
    await queryOne(`UPDATE company_services SET deleted_at = now(), is_active = false, updated_by_type = 'admin', updated_by = $2 WHERE id = $1`, [row.id, user.id]);
    await audit(req, user.id, { action: "cleany_service.delete", entityType: "company_service", entityId: row.id, summary: row.name_en });
    return ok({ id: row.id });
  },
  { permission: "catalogue.manage" },
);

const materialsBody = z.object({ materialsPerHour: z.coerce.number().min(0).max(100).multipleOf(0.01) });

// PUT /api/v1/cleany-services/materials { materialsPerHour } -> Cleany's price for cleaning materials, per worker-hour
export const materialsRoute = route(
  async ({ req, user }) => {
    const { materialsPerHour } = await parseBody(req, materialsBody);
    const company = await cleanyCompany();
    await queryOne(`UPDATE companies SET materials_per_hour = $2 WHERE id = $1`, [company.id, materialsPerHour]);
    await audit(req, user.id, {
      action: "cleany_service.materials",
      entityType: "company",
      entityId: company.id,
      summary: String(materialsPerHour),
      changes: diff({ materialsPerHour: Number(company.materials_per_hour) }, { materialsPerHour }, ["materialsPerHour"]),
    });
    return ok({ materialsPerHour });
  },
  { permission: "catalogue.manage" },
);
