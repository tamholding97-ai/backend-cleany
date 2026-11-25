import { randomUUID } from "node:crypto";
import { z } from "zod";
import { availableMembers } from "@cleany/rules/team";
import { fileResponse } from "@cleany/server/booking-files";
import { squarePicture } from "@cleany/server/images";
import {
  availabilityInputs,
  cancelStaffInvite,
  createMember,
  createStaffInvite,
  driverBody,
  driverPhotoMember,
  updateDriver,
  disableStaffLogin,
  setStaffLogin,
  staffLoginBody,
  listTeam,
  teamListQuery,
  memberCreateBody,
  memberUpdateBody,
  removeDriverPhoto,
  removeMember,
  removeMemberPhoto,
  photoMember,
  scheduleQuery,
  setDriverPhoto,
  setMemberPhoto,
  staffPhotoFile,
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
import { datedKey, getPrivate, putPrivate } from "@/lib/storage";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { formFile, readForm } from "./files";

// The company's Team and Schedule pages (and the Team app's): its cleaners and technicians, what they're trained
// for, their shifts and days off, and who does what each day. Owners and managers alike. The shared code is in
// packages/server/src/team.ts; the availability rules in @cleany/rules/team.

// GET /api/v1/team -> { members, services (what they can be trained for), days }
// GET /api/v1/team?q&page&pageSize -> { members, total, page, pageSize, pages, services, days, uncovered } (no pageSize: the whole team)
export const listRoute = route(async ({ req, user }) => ok(await listTeam(db, user.companyId, parseQuery(req, teamListQuery))), { empty: { members: [], services: [], days: [] } });

/** A photo as sent (a JPG, PNG or WebP up to 10 MB): turned the right way up, cropped square (512 × 512 WebP), kept privately */
async function keepPhoto(file: File, by: string) {
  const picture = await squarePicture(Buffer.from(await file.arrayBuffer()));
  const id = randomUUID();
  const key = `${datedKey("staff", id)}.webp`;
  await putPrivate(key, picture.body);
  return { id, key, size: picture.body.length, width: picture.width, height: picture.height, name: file.name || "photo", by };
}

// POST /api/v1/team (multipart/form-data: `data`, the member as JSON { name, nameAr?, phone?, jobTitle?, skills?, shift: { days,
// from, to }, daysOff?, status?, notes?, qatarSince?, lastJob? }, and `photo`, required from 25 November 2026) -> 201 the
// member · MEMBER_PHOTO_REQUIRED (no photo, or a JSON body) · FILE_TOO_LARGE · FILE_NOT_IMAGE · VALIDATION_ERROR
export const createRoute = route(async ({ req, user }) => {
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) throw new AppError("MEMBER_PHOTO_REQUIRED", "Add the team member's photo");
  const form = await readForm(req);
  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0) throw new AppError("MEMBER_PHOTO_REQUIRED", "Add the team member's photo");
  let json: unknown;
  try {
    json = JSON.parse(String(form.get("data") ?? ""));
  } catch {
    throw new AppError("VALIDATION_ERROR", "data: the member as JSON");
  }
  const parsed = memberCreateBody.safeParse(json);
  if (!parsed.success) throw new AppError("VALIDATION_ERROR", parsed.error.issues.map((i) => `${i.path.join(".") || "data"}: ${i.message}`).join("; "));
  const kept = await keepPhoto(formFile(form, "photo"), user.id);
  const member = await withTransaction(async (q) => {
    const m = await createMember(q, user.companyId, parsed.data);
    return setMemberPhoto(q, user.companyId, m.id, kept, null);
  });
  await logged(req, user, { action: "staff.create", entityType: "staff", entityId: member.id, after: await snap("staff", member.id), facts: { photo: photo.name } });
  return created(member);
});

// POST /api/v1/team/:id/photo (multipart/form-data, `photo`) -> the member: any member's photo (a new one replaces it; a
// driver's is the same one) · FILE_REQUIRED · FILE_TOO_LARGE · FILE_NOT_IMAGE · STAFF_NOT_FOUND · a branch manager: its
// own drivers' only (BRANCH_NOT_YOURS)
export const memberPhotoRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const scope = user.branchIds.length ? user.branchIds : null;
  const file = formFile(await readForm(req), "photo");
  await photoMember(db, user.companyId, params.id, scope);
  const kept = await keepPhoto(file, user.id);
  const member = await withTransaction((q) => setMemberPhoto(q, user.companyId, params.id, kept, scope));
  await logged(req, user, { action: "staff.photo", entityType: "staff", entityId: params.id, subject: await snap("staff", params.id), facts: { file: file.name } });
  return ok(member);
});

// DELETE /api/v1/team/:id/photo -> the member (no photo) · PICTURE_NOT_FOUND · STAFF_NOT_FOUND · BRANCH_NOT_YOURS
export const removeMemberPhotoRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const member = await withTransaction((q) => removeMemberPhoto(q, user.companyId, params.id, user.branchIds.length ? user.branchIds : null));
  await logged(req, user, { action: "staff.photo_remove", entityType: "staff", entityId: params.id, subject: await snap("staff", params.id) });
  return ok(member);
});

// GET /api/v1/team/:id/photo (?v= from the member's photo.url) -> the photo (image/webp), for the company's logins · FILE_NOT_FOUND
export const memberPhotoFileRoute = route<{ id: string }>(async ({ params, user }) => {
  const file = await staffPhotoFile(db, params.id, user.companyId);
  const body = file ? await getPrivate(file.storage_key) : null;
  if (!file || !body) throw new AppError("FILE_NOT_FOUND", "There's no photo");
  return fileResponse(file, body);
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

// ---------------------------------------------------------------- after delivery 8: a driver's photo

// POST /api/v1/team/:id/driver/photo (multipart/form-data, `photo`: a JPG, PNG or WebP up to 10 MB) -> the member (its
// `driver.photo`). Turned the right way up and cropped square (512 × 512 WebP), kept private: the shop sees it on its
// orders and when choosing a driver, the customer while its delivery is on its way, the driver in the Team app. A new
// one replaces it. · NOT_A_DRIVER · FILE_REQUIRED · FILE_TOO_LARGE · FILE_NOT_IMAGE · STAFF_NOT_FOUND · a branch
// manager: its own drivers' only (BRANCH_NOT_YOURS)
export const driverPhotoRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const scope = user.branchIds.length ? user.branchIds : null;
  const file = formFile(await readForm(req), "photo");
  await driverPhotoMember(db, user.companyId, params.id, scope, true);
  const picture = await squarePicture(Buffer.from(await file.arrayBuffer()));
  const id = randomUUID();
  const key = `${datedKey("staff", id)}.webp`;
  await putPrivate(key, picture.body);
  const member = await withTransaction((q) =>
    setDriverPhoto(q, user.companyId, params.id, { id, key, size: picture.body.length, width: picture.width, height: picture.height, name: file.name || "photo", by: user.id }, scope),
  );
  await logged(req, user, { action: "staff.photo", entityType: "staff", entityId: params.id, subject: await snap("staff", params.id), facts: { file: file.name } });
  return ok(member);
});

// DELETE /api/v1/team/:id/driver/photo -> the member (no photo) · PICTURE_NOT_FOUND · STAFF_NOT_FOUND · a branch
// manager: its own drivers' only (BRANCH_NOT_YOURS)
export const removeDriverPhotoRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const member = await withTransaction((q) => removeDriverPhoto(q, user.companyId, params.id, user.branchIds.length ? user.branchIds : null));
  await logged(req, user, { action: "staff.photo_remove", entityType: "staff", entityId: params.id, subject: await snap("staff", params.id) });
  return ok(member);
});

// GET /api/v1/team/:id/driver/photo (?v= from the member's driver.photo.url) -> the photo (image/webp): the company's
// logins that see its drivers (its orders, the driver lists) · FILE_NOT_FOUND
export const driverPhotoFileRoute = route<{ id: string }>(async ({ params, user }) => {
  const file = await staffPhotoFile(db, params.id, user.companyId);
  const body = file ? await getPrivate(file.storage_key) : null;
  if (!file || !body) throw new AppError("FILE_NOT_FOUND", "There's no photo");
  return fileResponse(file, body);
});
