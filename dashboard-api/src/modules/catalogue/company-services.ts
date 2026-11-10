import { cleanPrice, type PriceProblem, type ServiceReviewStatus, type ServiceText } from "@cleany/rules/catalog";
import type { PriceType } from "@cleany/rules/pricing";
import { queryOne, queryRows, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { picturesFor, type Picture } from "@/modules/attachments/attachments.service";

// The companies' services (company_services): each one a catalogue service a company offers at its own price.
// Shared by Cleany's services (company no. 1, kept by the team) and Services to review (partners' new services
// and new names or descriptions, waiting for the team).

export interface CompanyServiceRow {
  id: string;
  company_id: string;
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
}

export const SERVICE_COLUMNS = `s.id, s.company_id, s.category_key, s.type_key, s.name_en, s.name_ar, s.description_en, s.description_ar,
  s.price_type, s.price, s.min_hours, s.is_active, s.review_status, s.pending_changes, s.review_note, s.submitted_at, s.reviewed_at, s.updated_at`;

const n = (v: string | null) => (v === null ? null : Number(v));

export function presentService(s: CompanyServiceRow, photo: Picture | null) {
  return {
    id: s.id,
    companyId: s.company_id,
    categoryKey: s.category_key,
    typeKey: s.type_key,
    nameEn: s.name_en,
    nameAr: s.name_ar,
    descriptionEn: s.description_en,
    descriptionAr: s.description_ar,
    /** hourly (per worker-hour) · fixed (the visit) · from (a starting price; the request gets a quotation) · quote */
    priceType: s.price_type,
    price: n(s.price),
    /** The company's own minimum hours (null: the catalogue's) */
    minHours: n(s.min_hours),
    isActive: s.is_active,
    photo,
    /** pending: new, waiting for the team · approved · rejected (reviewNote says why) */
    reviewStatus: s.review_status,
    /** A live service's new name or description, waiting for the team */
    pendingChanges: s.pending_changes,
    reviewNote: s.review_note,
    submittedAt: s.submitted_at?.toISOString() ?? null,
    reviewedAt: s.reviewed_at?.toISOString() ?? null,
    updatedAt: s.updated_at.toISOString(),
  };
}

export async function photosOf(ids: string[]) {
  const photos = await picturesFor("company_service", ids);
  return (id: string) => (photos.get(id)?.photo as Picture | null | undefined) ?? null;
}

/** Cleany, company no. 1 */
export async function cleanyCompany(q?: Queryable) {
  const row = await queryOne<{ id: string; name_en: string; name_ar: string; materials_per_hour: string }>(
    `SELECT id, name_en, name_ar, materials_per_hour FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL`,
    [],
    q,
  );
  if (!row) throw new AppError("COMPANY_NOT_FOUND", "Cleany's own company is missing: run the seeds");
  return row;
}

export interface CatalogueTypeRow {
  key: string;
  category_key: string;
  category_family: string;
  category_name_en: string;
  category_name_ar: string;
  category_active: boolean;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  pricing: "estimate" | "quote";
  min_hours: string | null;
  is_active: boolean;
  category_sort: number;
  sort_order: number;
}

export const CATALOGUE_TYPES = `
  SELECT t.key, c.key AS category_key, c.family AS category_family, c.name_en AS category_name_en, c.name_ar AS category_name_ar,
         c.is_active AS category_active, t.name_en, t.name_ar, t.description_en, t.description_ar, t.pricing, t.min_hours, t.is_active,
         c.sort_order AS category_sort, t.sort_order
  FROM service_types t JOIN service_categories c ON c.id = t.category_id`;

export async function catalogueType(key: string, q?: Queryable) {
  const row = await queryOne<CatalogueTypeRow>(`${CATALOGUE_TYPES} WHERE t.key = $1`, [key], q);
  if (!row) throw new AppError("SERVICE_TYPE_NOT_FOUND", "This service doesn't exist in the catalogue");
  return row;
}

export const listCatalogueTypes = () => queryRows<CatalogueTypeRow>(`${CATALOGUE_TYPES} ORDER BY c.sort_order, c.key, t.sort_order, t.key`);

const PROBLEMS: Record<PriceProblem, string> = {
  PRICE_TYPE_NOT_AVAILABLE: "This service is priced by quotation: choose a starting price or a quotation",
  PRICE_REQUIRED: "Enter the price",
  PRICE_RANGE: "A price from QAR 1 to 100,000, in riyals and dirhams",
  MIN_HOURS_RANGE: "Minimum hours from 0.5 to 12, in quarter hours",
};

/** The price checked against the catalogue service's pricing (estimate / quote) */
export function checkPrice(input: { priceType: PriceType; price?: number | null; minHours?: number | null }, pricing: "estimate" | "quote") {
  const result = cleanPrice(input, pricing);
  if (!result.ok) throw new AppError(result.problem, PROBLEMS[result.problem]);
  return result.value;
}
