import type { Bilingual } from "@cleany/rules/kits";
import type { AgreementShop } from "@cleany/rules/partners";
import type { Queryable } from "./db";

/**
 * What a company's agreement names (the Cleany Partnership Agreement, @cleany/rules/partners agreementDocument): the
 * services it offers, in the catalogue's order (Cleany Mart step 6: null for a company that only runs a shop), its
 * areas, and its shops with Cleany's fee for each (the Cleany Mart annex; none: no annex).
 */
export async function agreementParts(q: Queryable, companyId: string): Promise<{ services: Bilingual[] | null; areas: Bilingual[]; shops: AgreementShop[] }> {
  const { rows } = await q.query<{ offers_services: boolean; categories: string[] | null; areas: string[] | null }>(
    `SELECT offers_services, categories, areas FROM companies WHERE id = $1`,
    [companyId],
  );
  const c = rows[0];
  if (!c) return { services: [], areas: [], shops: [] };
  const named = async (table: "service_categories" | "service_areas", keys: string[]): Promise<Bilingual[]> =>
    keys.length
      ? (await q.query<{ name_en: string; name_ar: string }>(`SELECT name_en, name_ar FROM ${table} WHERE key = ANY($1::text[]) ORDER BY sort_order, key`, [keys])).rows.map(
          (r) => ({ en: r.name_en, ar: r.name_ar }),
        )
      : [];
  const services = c.offers_services ? await named("service_categories", c.categories ?? []) : null;
  const areas = await named("service_areas", c.areas ?? []);
  const shops = await q.query<{ name_en: string; name_ar: string; commission_pct: string }>(
    `SELECT name_en, name_ar, commission_pct FROM shop_stores WHERE company_id = $1 AND deleted_at IS NULL AND status <> 'closed' ORDER BY sort_order, name_en`,
    [companyId],
  );
  return { services, areas, shops: shops.rows.map((s) => ({ name: { en: s.name_en, ar: s.name_ar }, commissionPct: Number(s.commission_pct) })) };
}

/** SQL over a shop_stores row `s`: its company's agreement in force has the Cleany Mart annex (Mart step 6) */
export const annexInForce = (s: string) =>
  `EXISTS (SELECT 1 FROM company_agreements ag WHERE ag.company_id = ${s}.company_id AND ag.status = 'verified' AND jsonb_typeof(ag.document->'annex') = 'object')`;
