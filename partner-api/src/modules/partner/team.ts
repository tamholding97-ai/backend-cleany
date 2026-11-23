import { z } from "zod";
import { availableMembers } from "@cleany/rules/team";
import {
  availabilityInputs,
  cancelStaffInvite,
  createMember,
  createStaffInvite,
  driverBody,
  updateDriver,
  disableStaffLogin,
  setStaffLogin,
  staffLoginBody,
  listTeam,
  teamListQuery,
  memberCreateBody,
  memberUpdateBody,
  removeMember,
  scheduleQuery,
  teamSchedule,
  updateMember,
} from "@cleany/server/team";
import { loadWorkHours, saveWorkHours, workHoursBody } from "@cleany/server/work-hours";
import { INVITE_DAYS } from "@cleany/rules/company-roles";
import { env } from "@/config/env";
import { logged, snap } from "@/lib/change-log";
import { db, queryOne, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";

// The company's Team and Schedule pages (and the Team app's): its cleaners and technicians, what they're trained
// for, their shifts and days off, and who does what each day. Owners and managers alike. The shared code is in
// packages/server/src/team.ts; the availability rules in @cleany/rules/team.

// GET /api/v1/team -> { members, services (what they can be trained for), days }
// GET /api/v1/team?q&page&pageSize -> { members, total, page, pageSize, pages, services, days, uncovered } (no pageSize: the whole team)
export const listRoute = route(async ({ req, user }) => ok(await listTeam(db, user.companyId, parseQuery(req, teamListQuery))), { empty: { members: [], services: [], days: [] } });

// POST /api/v1/team { name, nameAr?, phone?, jobTitle?, skills?, shift: { days, from, to }, daysOff?, status?, notes? } -> 201 the member
export const createRoute = route(async ({ req, user }) => {
  const body = await parseBody(req, memberCreateBody);
  const member = await createMember(db, user.companyId, body);
  await logged(req, user, { action: "staff.create", entityType: "staff", entityId: member.id, after: await snap("staff", member.id) });
  return created(member);
});

// PATCH /api/v1/team/:id { any of the fields } -> the member
export const updateRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await parseBody(req, memberUpdateBody);
  const before = await snap("staff", params.id);
  const member = await updateMember(db, user.companyId, params.id, body);
  await logged(req, user, { action: "staff.update", entityType: "staff", entityId: member.id, before, after: await snap("staff", member.id) });
  return ok(member);
});

// DELETE /api/v1/team/:id -> { ok } (MEMBER_HAS_JOBS while they have work to come)
export const removeRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const before = await snap("staff", params.id);
  const out = await removeMember(db, user.companyId, params.id);
  await logged(req, user, { action: "staff.remove", entityType: "staff", entityId: params.id, before });
  return ok(out);
});

// GET /api/v1/schedule?from=YYYY-MM-DD&days=7 -> { from, days, today, members: [{ …, days: [{ day, shift, items }] }] }
export const scheduleRoute = route(async ({ req, user }) => ok(await teamSchedule(db, user.companyId, parseQuery(req, scheduleQuery))));

const freeQuery = z.object({
  start: z.string().datetime({ offset: true }),
  end: z.string().datetime({ offset: true }),
  types: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").filter(Boolean) : [])),
});

// GET /api/v1/team/free?start=…&end=…&types=a,b -> { members: [{ id }] } (trained, on shift and free for all of it)
export const freeRoute = route(async ({ req, user }) => {
  const q = parseQuery(req, freeQuery);
  const start = new Date(q.start);
  const end = new Date(q.end);
  if (!(end > start)) throw new AppError("VALIDATION_ERROR", "end: after start");
  const { members, busy } = await availabilityInputs(db, user.companyId, new Date(start.getTime() - 86_400_000), new Date(end.getTime() + 86_400_000));
  return ok({ members: availableMembers(members, busy, { start, end, types: q.types }).map((m) => ({ id: m.id })) });
});

// ---------------------------------------------------------------- the company's working hours

// GET /api/v1/work-hours -> { saved, week: { sat: { from, to } | null, … }, dates: { "2026-12-18": null | { from, to } }, service }
export const workHoursRoute = route(async ({ user }) => ok(await loadWorkHours(db, user.companyId)));

// PUT /api/v1/work-hours { week, dates } -> the same (the profile's simple hours follow)
export const saveWorkHoursRoute = route(async ({ req, user }) => {
  const body = await parseBody(req, workHoursBody);
  return ok(await saveWorkHours(db, user.companyId, body));
});

// ---------------------------------------------------------------- the Team app sign-in for a member

// POST /api/v1/team/:id/login { password? } -> { employeeId, enabled, password } (turned on; the password is answered
// only when it was made up here: give it to the member once). A new password ends the member's sign-ins.
export const loginOnRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const text = await req.text();
  const body = staffLoginBody.parse(text ? JSON.parse(text) : {});
  const before = await snap("staff", params.id);
  const out = await withTransaction((q) => setStaffLogin(q, user.companyId, params.id, body));
  // Never the password: only that a new one was set
  await logged(req, user, { action: "staff.login_on", entityType: "staff", entityId: params.id, before, after: await snap("staff", params.id), facts: { newPassword: true } });
  return ok(out);
});

// DELETE /api/v1/team/:id/login -> { employeeId, enabled: false } (turned off; the member's sign-ins end)
export const loginOffRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const before = await snap("staff", params.id);
  const out = await disableStaffLogin(db, user.companyId, params.id);
  await logged(req, user, { action: "staff.login_off", entityType: "staff", entityId: params.id, before, after: await snap("staff", params.id) });
  return ok(out);
});

// ---------------------------------------------------------------- Mart step 5: an invitation to the Team app, a driver's details

// POST /api/v1/team/:id/invite -> { employeeId, code, expiresAt, link: { en, ar }, message: { en, ar } }: a link (or its
// code) for the company to send the member by WhatsApp or SMS; with it the member chooses their own password (7 days,
// once) and signs in to the Team app. A new one ends the last; setting a password here or turning the sign-in off too.
// · STAFF_NOT_FOUND · STAFF_INACTIVE
export const inviteRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const i = await withTransaction((q) => createStaffInvite(q, user.companyId, params.id, user.id));
  // Never the code: only that one was sent
  await logged(req, user, { action: "staff.invite", entityType: "staff", entityId: params.id, subject: await snap("staff", params.id) });
  const c = await queryOne<{ en: string; ar: string }>(
    `SELECT COALESCE(NULLIF(name_en, ''), legal_name) AS en, COALESCE(NULLIF(name_ar, ''), NULLIF(name_en, ''), legal_name) AS ar FROM companies WHERE id = $1`,
    [user.companyId],
  );
  const base = env().DASHBOARD_URL.replace(/\/$/, "");
  const link = { en: `${base}/en/company/join?code=${i.code}`, ar: `${base}/ar/company/join?code=${i.code}` };
  return ok({
    employeeId: i.employeeId,
    code: i.code,
    expiresAt: i.expiresAt,
    link,
    /** Ready to send (the dashboard opens WhatsApp with it) */
    message: {
      en: `Hello ${i.name}, ${c?.en ?? "your company"} has added you to the Cleany Team app. Choose your password here: ${link.en}\nOr enter the code ${i.code} in the Team app.\nYour employee ID: ${i.employeeId}. The invitation works for ${INVITE_DAYS} days.`,
      ar: `مرحبًا ${i.nameAr}، أضافتك ${c?.ar ?? "شركتك"} إلى تطبيق الفريق من كليني. اختر كلمة المرور من هنا: ${link.ar}\nأو أدخل الرمز ${i.code} في تطبيق الفريق.\nرقمك الوظيفي: ${i.employeeId}. تعمل الدعوة لمدة ${INVITE_DAYS} أيام.`,
    },
  });
});

// DELETE /api/v1/team/:id/invite -> { ok, cancelled } (the link stops working) · STAFF_NOT_FOUND
export const cancelInviteRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const out = await cancelStaffInvite(db, user.companyId, params.id);
  if (out.cancelled) await logged(req, user, { action: "staff.invite_cancel", entityType: "staff", entityId: params.id, subject: await snap("staff", params.id) });
  return ok(out);
});

// PATCH /api/v1/team/:id/driver { isDriver?, vehicle?, plate?, licenceNo?, licenceExpiry?, branches?, available? } -> the member
// (its `driver`) · BRANCH_NOT_FOUND · a branch manager: its own drivers' vehicle, plate, licence and availability only
// (NOT_ALLOWED for isDriver and branches · BRANCH_NOT_YOURS)
export const driverRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await parseBody(req, driverBody);
  const before = await snap("staff", params.id);
  const member = await withTransaction((q) => updateDriver(q, user.companyId, params.id, body, user.branchIds.length ? user.branchIds : null));
  await logged(req, user, { action: "staff.driver", entityType: "staff", entityId: params.id, before, after: await snap("staff", params.id) });
  return ok(member);
});
