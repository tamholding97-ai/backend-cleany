import type { Bilingual } from "@cleany/rules/kits";
import type { AccountStatus, PartnerStatus } from "@cleany/rules/statuses";
import { queryOne, queryRows, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";

// The company (the signed-in login's, or the applicant's), as the partner program's pages read it, and the names of its categories and
// areas (the catalogue's, in both languages).

export interface CompanyRow {
  id: string;
  kind: "cleany" | "partner";
  ref: string;
  legal_name: string;
  name_en: string;
  name_ar: string;
  tagline_en: string;
  tagline_ar: string;
  about_en: string;
  about_ar: string;
  cr_number: string | null;
  company_type: string | null;
  address: string;
  city: string;
  website: string;
  color: string | null;
  contact_name: string;
  contact_title: string;
  contact_phone: string;
  contact_email: string;
  contact_qid: string | null;
  categories: string[];
  services_other: string;
  areas: string[];
  employees: string | null;
  hours: { days?: string; from?: string; to?: string };
  emergency: string | null;
  partner_status: PartnerStatus;
  partner_status_at: Date | null;
  /** Cleaning services (Mart step 6: false for a company that only runs a shop) */
  offers_services: boolean;
  account_status: AccountStatus;
  activated_at: Date | null;
  commission_pct: string;
  settlement_days: number;
  profile_status: "draft" | "in_review" | "published" | "changes_in_review";
  profile_changes: Record<string, unknown> | null;
  profile_note: string | null;
  profile_sent_at: Date | null;
  profile_reviewed_at: Date | null;
  published_at: Date | null;
  applied_at: Date | null;
  submitted_at: Date | null;
  consent_at: Date | null;
  wallet_balance: string;
  lang: "en" | "ar";
}

const COLUMNS = `id, kind, ref, legal_name, name_en, name_ar, tagline_en, tagline_ar, about_en, about_ar, cr_number, company_type, address, city,
  website, color, contact_name, contact_title, contact_phone, contact_email, contact_qid, categories, services_other, areas, employees, hours, emergency,
  partner_status, partner_status_at, offers_services, account_status, activated_at, commission_pct, settlement_days, profile_status, profile_changes,
  profile_note, profile_sent_at, profile_reviewed_at, published_at, applied_at, submitted_at, consent_at, wallet_balance, lang`;

/** The company (locked for the rest of the transaction with `lock`) */
export async function loadCompany(companyId: string, q?: Queryable, lock = false) {
  const row = await queryOne<CompanyRow>(`SELECT ${COLUMNS} FROM companies WHERE id = $1 AND deleted_at IS NULL${lock ? " FOR UPDATE" : ""}`, [companyId], q);
  if (!row) throw new AppError("TOKEN_INVALID", "Sign in again", 401);
  return row;
}

/** Only partner companies take part in the partner program (Cleany's own company has nothing to apply for) */
export function assertPartner(c: CompanyRow) {
  if (c.kind !== "partner") throw new AppError("NOT_A_PARTNER", "Cleany's own company doesn't apply to the partner program");
}

/** The step can't be taken from where the company stands now */
export const wrongStep = () => new AppError("WRONG_STEP", "This step isn't open now: refresh the page to see where your application stands");

export interface Named {
  key: string;
  nameEn: string;
  nameAr: string;
}

/** Catalogue categories by key, in the catalogue's order */
export async function categoryNames(keys: string[], q?: Queryable): Promise<Named[]> {
  if (!keys.length) return [];
  const rows = await queryRows<{ key: string; name_en: string; name_ar: string }>(
    `SELECT key, name_en, name_ar FROM service_categories WHERE key = ANY($1::text[]) ORDER BY sort_order, key`,
    [keys],
    q,
  );
  return rows.map((r) => ({ key: r.key, nameEn: r.name_en, nameAr: r.name_ar }));
}

/** Service areas by key, in the areas' order */
export async function areaNames(keys: string[], q?: Queryable): Promise<Named[]> {
  if (!keys.length) return [];
  const rows = await queryRows<{ key: string; name_en: string; name_ar: string }>(
    `SELECT key, name_en, name_ar FROM service_areas WHERE key = ANY($1::text[]) ORDER BY sort_order, key`,
    [keys],
    q,
  );
  return rows.map((r) => ({ key: r.key, nameEn: r.name_en, nameAr: r.name_ar }));
}

export const bilingual = (n: Named): Bilingual => ({ en: n.nameEn, ar: n.nameAr });

/** Every key is a category (or an area) customers can book now */
export async function assertKnown(table: "service_categories" | "service_areas", keys: string[], q?: Queryable) {
  if (!keys.length) return;
  const rows = await queryRows<{ key: string }>(`SELECT key FROM ${table} WHERE key = ANY($1::text[]) AND is_active`, [keys], q);
  if (rows.length !== new Set(keys).size) {
    throw table === "service_categories"
      ? new AppError("CATEGORY_NOT_FOUND", "This category isn't in Cleany's catalogue")
      : new AppError("AREA_NOT_FOUND", "This area isn't one Cleany serves");
  }
}
