import { z } from "zod";
import { scheduleQuery, teamSchedule } from "@cleany/server/team";
import { db, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";

// Operations -> Schedule (schedule.view): the day-by-day schedule of any company's team, Cleany's own included, to
// oversee them. Each company (Cleany too, in its company dashboard at /company) keeps its own team, working hours
// and schedule there. The shared code is in packages/server/src/team.ts.

/** Cleany's own company (companies.kind = 'cleany') */
async function cleanyId() {
  const row = await queryOne<{ id: string }>(`SELECT id FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL LIMIT 1`);
  if (!row) throw new AppError("COMPANY_NOT_FOUND", "Cleany's own company is missing (run the seeds)");
  return row.id;
}

const scheduleCompany = scheduleQuery.extend({ companyId: z.string().uuid().optional() });

// GET /api/v1/schedule?companyId=&from=YYYY-MM-DD&days=7 -> the schedule (Cleany's team by default), and the companies to choose from
export const scheduleRoute = route(
  async ({ req }) => {
    const query = parseQuery(req, scheduleCompany);
    const companies = await queryRows<{ id: string; kind: string; name_en: string; name_ar: string; legal_name: string; ref: string }>(
      `SELECT id, kind, name_en, name_ar, legal_name, ref FROM companies
        WHERE deleted_at IS NULL AND (kind = 'cleany' OR (partner_status IN ('contract_verified', 'profile_creation', 'profile_review', 'active') AND account_status <> 'suspended'))
        ORDER BY (kind = 'cleany') DESC, name_en`,
    );
    const companyId = query.companyId ?? companies.find((c) => c.kind === "cleany")?.id ?? (await cleanyId());
    if (!companies.some((c) => c.id === companyId)) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist or has no team yet");
    return ok({
      companyId,
      companies: companies.map((c) => ({ id: c.id, cleany: c.kind === "cleany", nameEn: c.name_en || c.legal_name, nameAr: c.name_ar, ref: c.ref })),
      ...(await teamSchedule(db, companyId, query)),
    });
  },
  { permission: "schedule.view" },
);
