import { z } from "zod";
import { createMember, listTeam, memberCreateBody, memberUpdateBody, removeMember, scheduleQuery, teamSchedule, updateMember } from "@cleany/server/team";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Operations -> Cleany team (team.view, changes team.manage) and Schedule (schedule.view): Cleany's own cleaners
// and technicians, and the day-by-day schedule of Cleany's team or any partner company's (Cleany's operations staff
// can see, and later step into, every order). A partner's team is changed only by the partner. The shared code is in
// packages/server/src/team.ts.

/** Cleany's own company (companies.kind = 'cleany') */
async function cleanyId() {
  const row = await queryOne<{ id: string }>(`SELECT id FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL LIMIT 1`);
  if (!row) throw new AppError("COMPANY_NOT_FOUND", "Cleany's own company is missing (run the seeds)");
  return row.id;
}

// GET /api/v1/team -> { members, services, days } (Cleany's team)
export const listRoute = route(async () => ok(await listTeam(db, await cleanyId())), { permission: "team.view" });

// POST /api/v1/team { name, nameAr?, phone?, jobTitle?, skills?, shift: { days, from, to }, daysOff?, status?, notes? } -> 201 the member
export const createRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, memberCreateBody);
    const member = await createMember(db, await cleanyId(), body);
    await audit(req, user.id, { action: "team.create", entityType: "company_staff", entityId: member.id, summary: member.name });
    return created(member);
  },
  { permission: "team.manage" },
);

// PATCH /api/v1/team/:id { any of the fields } -> the member
export const updateRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, memberUpdateBody);
    const member = await updateMember(db, await cleanyId(), params.id, body);
    await audit(req, user.id, { action: "team.update", entityType: "company_staff", entityId: member.id, summary: `${member.name}: ${Object.keys(body).join(", ")}` });
    return ok(member);
  },
  { permission: "team.manage" },
);

// DELETE /api/v1/team/:id -> { ok } (MEMBER_HAS_JOBS while they have work to come)
export const removeRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const out = await removeMember(db, await cleanyId(), params.id);
    await audit(req, user.id, { action: "team.remove", entityType: "company_staff", entityId: params.id });
    return ok(out);
  },
  { permission: "team.manage" },
);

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
