import { randomUUID } from "node:crypto";
import { z } from "zod";
import { bookingFileFor, fileResponse, readStepForm, type BookingFile } from "@cleany/server/booking-files";
import { getPrivate, putPrivate } from "@/lib/storage";
import { canSignIn } from "@cleany/rules/partners";
import { deliverySteps } from "@cleany/rules/shop";
import type { PartnerStatus } from "@cleany/rules/statuses";
import {
  checklistBody,
  checklistOrder,
  collectBody,
  collectPayment,
  finalQuoteBody,
  loadOrder,
  moveOrder,
  recordInspection,
  sendFinalQuote,
  type OrderActor,
} from "@cleany/server/orders";
import { acceptStaffInvite, driverOf, findStaffInvite, scheduleQuery, STAFF_PHOTO_SQL, staffPhotoFile, teamSchedule } from "@cleany/server/team";
import { LOGIN_LOCK_MINUTES, LOGIN_MAX_FAILURES } from "@/config/constants";
import { env } from "@/config/env";
import { db, queryOne, withTransaction, type Queryable } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { signStaffToken } from "@/lib/jwt";
import { hashPassword, verifyPassword } from "@/lib/password";
import { hitRateLimit } from "@/lib/rate-limit";
import { ok } from "@/lib/response";
import type { StaffUser } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, publicRoute, staffRoute, type PublicContext } from "@/middleware/route";
import { password } from "@/utils/validation";
import { hashToken, newToken } from "@/modules/auth/auth.repository";
import { inspectionInput } from "@/modules/partner/orders";

// The Team app's employee sign-in: a team member signs in with the employee ID the company's owner or manager
// turned on for them (Team → a member → Team app sign-in) and the password set there. They see their own schedule
// and the jobs they're assigned to, and run the job steps (on the way, arrived, start, checklist, finish, payment
// collected; the inspection of a site visit). Their tokens work on these /staff endpoints only.

// ---------------------------------------------------------------- sign-in, refresh, sign-out

export const loginBody = z.object({
  employeeId: z.string().trim().min(2).max(20).describe("E and digits, e.g. E1001 (any case): POST /team/{id}/login gives it"),
  password: z.string().min(1).max(200),
});
export const refreshBody = z.object({ refreshToken: z.string().min(20).max(200) });
// The same rule as the admins' passwords: 8–200 characters with a letter and a number (WEAK_PASSWORD otherwise)
export const passwordBody = z.object({ currentPassword: z.string().min(1).max(200), newPassword: password });

interface StaffLoginRow {
  id: string;
  company_id: string;
  status: string;
  login_enabled: boolean;
  password_hash: string | null;
  locked_until: Date | null;
  kind: "cleany" | "partner";
  partner_status: PartnerStatus;
}

const invalid = () => new AppError("WRONG_EMPLOYEE_LOGIN", "Wrong employee ID or password");

async function newSession(q: Queryable, staffId: string, familyId: string, ctx: PublicContext) {
  const token = newToken(48);
  const row = (
    await q.query<{ id: string; expires_at: Date }>(
      `INSERT INTO staff_sessions (staff_id, family_id, token_hash, device_id, expires_at, ip, user_agent)
       VALUES ($1, $2, $3, $4, now() + make_interval(days => $5), $6, $7) RETURNING id, expires_at`,
      [staffId, familyId, hashToken(token), ctx.client.deviceId, env().REFRESH_TOKEN_DAYS, ctx.ip, ctx.userAgent?.slice(0, 500) ?? null],
    )
  ).rows[0];
  const access = await signStaffToken(staffId, familyId);
  return { id: row.id, tokens: { accessToken: access.token, expiresIn: access.expiresIn, refreshToken: token, refreshExpiresAt: row.expires_at.toISOString() } };
}

type MeRow = { id: string; login_id: string; name: string; name_ar: string; job_title: string; job_title_ar: string; phone: string | null; lang: string; company_id: string; company_en: string; company_ar: string; kind: string } & Parameters<typeof driverOf>[0];

/** The member as the Team app shows them: who they are, their company, and (a driver) their driver details */
async function me(staffId: string) {
  const r = await queryOne<MeRow>(
    `SELECT s.id, s.login_id, s.name, s.name_ar, s.job_title, s.job_title_ar, s.phone, s.lang, c.id AS company_id,
            COALESCE(NULLIF(c.name_en, ''), c.legal_name) AS company_en, c.name_ar AS company_ar, c.kind,
            s.is_driver, s.vehicle, s.plate, s.licence_no, to_char(s.licence_expiry, 'YYYY-MM-DD') AS licence_expiry, s.driver_branch_ids, s.available, s.available_at,
            ${STAFF_PHOTO_SQL("s")} AS photo
       FROM company_staff s JOIN companies c ON c.id = s.company_id WHERE s.id = $1`,
    [staffId],
  );
  if (!r) throw Errors.tokenInvalid();
  return {
    id: r.id,
    employeeId: r.login_id,
    name: r.name,
    nameAr: r.name_ar,
    jobTitle: r.job_title,
    jobTitleAr: r.job_title_ar,
    phone: r.phone,
    lang: r.lang,
    company: { id: r.company_id, nameEn: r.company_en, nameAr: r.company_ar || r.company_en, kind: r.kind },
    /**
     * Mart step 5: a driver of the company's shop (null: not one); `available` is the app's switch (POST /staff/availability);
     * after delivery 8, `photo`: the one its company set (GET /staff/me/photo), null: none
     */
    driver: r.is_driver ? driverOf(r, "/api/v1/staff/me/photo") : null,
  };
}

// POST /api/v1/staff/auth/login { employeeId, password } -> { accessToken, expiresIn, refreshToken, refreshExpiresAt, staff }
export const loginRoute = publicRoute(async (ctx) => {
  const body = await parseBody(ctx.req, loginBody);
  const employeeId = body.employeeId.toUpperCase();
  if (hitRateLimit(`staff-login:ip:${ctx.ip}`, 30, 15 * 60_000) || hitRateLimit(`staff-login:id:${employeeId}`, 10, 15 * 60_000)) throw Errors.tooManyAttempts();
  const row = await queryOne<StaffLoginRow>(
    `SELECT s.id, s.company_id, s.status, s.login_enabled, s.password_hash, s.locked_until, c.kind, c.partner_status
       FROM company_staff s JOIN companies c ON c.id = s.company_id AND c.deleted_at IS NULL
      WHERE s.login_id = $1`,
    [employeeId],
  );
  if (!row) {
    await verifyPassword(body.password, null); // the same time either way
    throw invalid();
  }
  if (row.locked_until && row.locked_until > new Date()) throw Errors.tooManyAttempts();
  if (!(await verifyPassword(body.password, row.password_hash))) {
    await db.query(
      `UPDATE company_staff SET failed_logins = failed_logins + 1,
              locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
        WHERE id = $1`,
      [row.id, LOGIN_MAX_FAILURES, LOGIN_LOCK_MINUTES],
    );
    throw invalid();
  }
  // The password was right: the reason can be said
  if (!row.login_enabled || row.status !== "active") throw new AppError("STAFF_LOGIN_OFF", "Your company has turned off your sign-in");
  if (row.kind === "partner" && !canSignIn(row.partner_status)) throw new AppError("COMPANY_DECLINED", "Your company can't use Cleany now");
  await db.query(`UPDATE company_staff SET failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = $1`, [row.id]);
  const session = await newSession(db, row.id, randomUUID(), ctx);
  return ok({ ...session.tokens, staff: await me(row.id) });
});

// ---------------------------------------------------------------- Mart step 5: joining by the company's invitation

export const joinQuery = z.object({ code: z.string().trim().min(8).max(20) });
export const joinBody = z.object({
  code: z.string().trim().min(8).max(20),
  /** 8–200 characters with a letter and a number (WEAK_PASSWORD) */
  password,
  /** false (the web page): only set the password; the member then signs in to the app */
  signIn: z.boolean().default(true),
});

const joinLimited = (ip: string | null) => hitRateLimit(`staff-join:ip:${ip}`, 20, 15 * 60_000);
const notValid = () => new AppError("INVITE_INVALID", "This invitation has expired or was already used: ask your company for a new one");

// GET /api/v1/staff/auth/join?code= -> { employeeId, name, nameAr, company: { nameEn, nameAr }, expiresAt } (the invitation's
// page: who it's for) · INVITE_INVALID
export const joinInfoRoute = publicRoute(async (ctx) => {
  if (joinLimited(ctx.ip)) throw Errors.tooManyAttempts();
  const q = parseQuery(ctx.req, joinQuery);
  const i = await findStaffInvite(db, q.code);
  if (!i) throw notValid();
  return ok({ employeeId: i.employeeId, name: i.name, nameAr: i.nameAr, company: { nameEn: i.companyEn, nameAr: i.companyAr }, expiresAt: i.expiresAt.toISOString() });
});

// POST /api/v1/staff/auth/join { code, password, signIn? } -> as signing in ({ accessToken, …, staff }, with `employeeId`),
// or { employeeId, signedIn: false } (signIn: false): the member's own password is set and their sign-in turned on; the
// invitation is used · INVITE_INVALID · WEAK_PASSWORD · COMPANY_DECLINED
export const joinRoute = publicRoute(async (ctx) => {
  if (joinLimited(ctx.ip)) throw Errors.tooManyAttempts();
  const body = await parseBody(ctx.req, joinBody, { password: "WEAK_PASSWORD" });
  const result = await withTransaction(async (q) => {
    const i = await findStaffInvite(q, body.code, true);
    if (!i) throw notValid();
    if (i.kind === "partner" && !canSignIn(i.partnerStatus as PartnerStatus)) throw new AppError("COMPANY_DECLINED", "Your company can't use Cleany now");
    await acceptStaffInvite(q, i, body.password);
    return { employeeId: i.employeeId, staffId: i.staffId, session: body.signIn ? await newSession(q, i.staffId, randomUUID(), ctx) : null };
  });
  if (!result.session) return ok({ employeeId: result.employeeId, signedIn: false });
  return ok({ ...result.session.tokens, employeeId: result.employeeId, signedIn: true, staff: await me(result.staffId) });
});

// POST /api/v1/staff/auth/refresh { refreshToken } -> new tokens (the refresh token is replaced; reusing an old one ends the sign-in)
export const refreshRoute = publicRoute(async (ctx) => {
  if (hitRateLimit(`staff-refresh:ip:${ctx.ip}`, 120, 60_000)) throw Errors.tooManyAttempts();
  const { refreshToken } = await parseBody(ctx.req, refreshBody);
  const outcome = await withTransaction(async (q) => {
    const s = (
      await q.query<{ id: string; staff_id: string; family_id: string; expires_at: Date; revoked_at: Date | null; revoked_reason: string | null }>(
        `SELECT id, staff_id, family_id, expires_at, revoked_at, revoked_reason FROM staff_sessions WHERE token_hash = $1 FOR UPDATE`,
        [hashToken(refreshToken)],
      )
    ).rows[0];
    if (!s) return null;
    if (s.revoked_at) {
      if (s.revoked_reason === "rotated") await q.query(`UPDATE staff_sessions SET revoked_at = now(), revoked_reason = 'reuse_detected' WHERE family_id = $1 AND revoked_at IS NULL`, [s.family_id]);
      return null;
    }
    if (s.expires_at <= new Date()) return null;
    const m = (
      await q.query<{ status: string; login_enabled: boolean; kind: string; partner_status: PartnerStatus }>(
        `SELECT s.status, s.login_enabled, c.kind, c.partner_status FROM company_staff s JOIN companies c ON c.id = s.company_id AND c.deleted_at IS NULL WHERE s.id = $1`,
        [s.staff_id],
      )
    ).rows[0];
    if (!m || m.status !== "active" || !m.login_enabled || (m.kind === "partner" && !canSignIn(m.partner_status))) {
      await q.query(`UPDATE staff_sessions SET revoked_at = now(), revoked_reason = 'account_blocked' WHERE family_id = $1 AND revoked_at IS NULL`, [s.family_id]);
      return null;
    }
    const next = await newSession(q, s.staff_id, s.family_id, ctx);
    await q.query(`UPDATE staff_sessions SET revoked_at = now(), revoked_reason = 'rotated', replaced_by = $2, last_used_at = now() WHERE id = $1`, [s.id, next.id]);
    return next.tokens;
  });
  if (!outcome) throw Errors.sessionEnded();
  return ok(outcome);
});

// POST /api/v1/staff/auth/logout -> { ok } (this sign-in)
export const logoutRoute = staffRoute(async ({ staff }) => {
  await db.query(`UPDATE staff_sessions SET revoked_at = now(), revoked_reason = 'logout' WHERE family_id = $1 AND revoked_at IS NULL`, [staff.sessionFamily]);
  return ok({ ok: true });
});

// GET /api/v1/staff/me -> { id, employeeId, name, nameAr, jobTitle, phone, lang, company }
export const meRoute = staffRoute(async ({ staff }) => ok(await me(staff.id)));

// GET /api/v1/staff/me/photo (?v= from driver.photo.url) -> the member's own photo (image/webp; after delivery 8: a
// driver's, set by its company) · FILE_NOT_FOUND
export const mePhotoRoute = staffRoute(async ({ staff }) => {
  const file = await staffPhotoFile(db, staff.id);
  const body = file ? await getPrivate(file.storage_key) : null;
  if (!file || !body) throw new AppError("FILE_NOT_FOUND", "There's no photo");
  return fileResponse(file, body);
});

export const availabilityBody = z.object({ available: z.boolean() });

// POST /api/v1/staff/availability { available } -> the member, as GET /staff/me (Mart step 5: a driver says whether it
// can take deliveries now; the shop sees it when giving an order to someone) · NOT_A_DRIVER
export const availabilityRoute = staffRoute(async ({ req, staff }) => {
  const body = await parseBody(req, availabilityBody);
  const r = await queryOne<{ id: string }>(
    `UPDATE company_staff SET available = $2, available_at = CASE WHEN available IS DISTINCT FROM $2 THEN now() ELSE available_at END WHERE id = $1 AND is_driver RETURNING id`,
    [staff.id, body.available],
  );
  if (!r) throw new AppError("NOT_A_DRIVER", "Your company hasn't made you a driver");
  return ok(await me(staff.id));
});

// PUT /api/v1/staff/me/password { currentPassword, newPassword } -> { ok } (other sign-ins end)
export const passwordRoute = staffRoute(async ({ req, staff }) => {
  const body = await parseBody(req, passwordBody, { newPassword: "WEAK_PASSWORD" });
  const row = await queryOne<{ password_hash: string | null }>(`SELECT password_hash FROM company_staff WHERE id = $1`, [staff.id]);
  if (!(await verifyPassword(body.currentPassword, row?.password_hash))) throw Errors.wrongPassword();
  await withTransaction(async (q) => {
    await q.query(`UPDATE company_staff SET password_hash = $2 WHERE id = $1`, [staff.id, await hashPassword(body.newPassword)]);
    await q.query(`UPDATE staff_sessions SET revoked_at = now(), revoked_reason = 'password_changed' WHERE staff_id = $1 AND family_id <> $2 AND revoked_at IS NULL`, [staff.id, staff.sessionFamily]);
  });
  return ok({ ok: true });
});

// ---------------------------------------------------------------- my schedule and my jobs

// GET /api/v1/staff/schedule?from=YYYY-MM-DD&days=7 -> { from, today, days: [{ day, shift, items: [jobs and site visits] }], open }
export const scheduleRoute = staffRoute(async ({ req, staff }) => {
  const all = await teamSchedule(db, staff.companyId, parseQuery(req, scheduleQuery));
  const mine = all.members.find((m) => m.id === staff.id);
  return ok({ from: all.from, today: all.today, open: all.open, days: mine?.days ?? [] });
});

/** What the member does on this booking: its work (assigned), its site visit, or nothing (not theirs) */
async function myPart(q: Queryable, staff: StaffUser, bookingId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return { assigned: false, visit: false };
  const r = (
    await q.query<{ assigned: boolean; visit: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM booking_assignments a JOIN bookings b ON b.id = a.booking_id AND b.company_id = $3
                       WHERE a.booking_id = $1 AND a.staff_id = $2 AND a.removed_at IS NULL) AS assigned,
              EXISTS (SELECT 1 FROM booking_site_visits v JOIN bookings b ON b.id = v.booking_id AND b.company_id = $3
                       WHERE v.booking_id = $1 AND v.staff_id = $2 AND v.status <> 'cancelled') AS visit`,
      [bookingId, staff.id, staff.companyId],
    )
  ).rows[0];
  return r ?? { assigned: false, visit: false };
}

const notMine = () => new AppError("ORDER_NOT_FOUND", "This job isn't yours");

/** The job as the member sees it: no order fee, no customer email, no internal timeline; only their steps */
async function myJob(staff: StaffUser, bookingId: string) {
  const part = await myPart(db, staff, bookingId);
  if (!part.assigned && !part.visit) throw notMine();
  const o = await loadOrder(db, staff.companyId, bookingId);
  const { fee: _fee, feePct: _feePct, ...money } = o.order.money;
  const { email: _email, ...customer } = o.order.customer;
  const work = part.assigned;
  const url = (f: BookingFile) => ({ ...f, url: `/api/v1/staff/jobs/${o.order.id}/files/${f.id}` });
  return {
    order: { ...o.order, money, customer },
    /** What the member does: the work, or the site visit before a quotation */
    role: work ? "work" : "site_visit",
    quotes: o.quotes,
    /** The site visit, with the inspection's photos */
    siteVisit: o.siteVisit ? { ...o.siteVisit, photos: o.siteVisit.photos.map(url) } : null,
    /** A quoted request: VAT and how long the final quotation lasts, for the quotation's preview */
    quoteRules: o.quoteRules,
    /** The customer's photos and videos sent with the request */
    files: o.files.map(url),
    /** The team's photos of the finished work */
    finishPhotos: o.finishPhotos.map(url),
    /**
     * Cleany Shop orders coming with this visit: the team brings them and hands them over (GET /staff/deliveries/{id}
     * and its steps); `can` once Cleany's company accepted them
     */
    shopOrders: work ? o.shopOrders.map((s) => ({ ...s, can: deliverySteps({ status: s.status, deliveryType: "visit", pickedUp: s.pickedUp }) })) : [],
    lines: o.lines,
    team: o.team,
    payments: o.payments,
    can: {
      // On the way and arrived are optional: Start works straight from "assigned" (it records the arrival too)
      onTheWay: work && o.can.onTheWay,
      arrive: work && o.can.arrive,
      start: work && o.can.start,
      checklist: work && o.order.status === "in_progress",
      finish: work && o.can.finish,
      collect: work && o.can.collect,
      // The site visit's technician: the inspection, then the final quotation (sent again to replace it)
      inspect: part.visit && o.can.inspect,
      sendFinal: part.visit && o.can.sendFinal,
    },
  };
}

const actorOf = (staff: StaffUser): OrderActor => ({ type: "staff", id: staff.id, name: staff.name.slice(0, 120) });

/** A step in a transaction, if the job is the member's, answering the job as it is now */
const step = (needs: "work" | "visit", fn: (q: Queryable, staff: StaffUser, id: string, body: unknown) => Promise<unknown>, schema?: z.ZodTypeAny) =>
  staffRoute<{ id: string }>(async ({ req, params, staff }) => {
    const body = schema ? await parseBody(req, schema) : undefined;
    await withTransaction(async (q) => {
      const part = await myPart(q, staff, params.id);
      if (needs === "work" ? !part.assigned : !part.visit) throw notMine();
      await fn(q, staff, params.id, body);
    });
    return ok(await myJob(staff, params.id));
  });

// GET /api/v1/staff/jobs/:id -> { order, role, quotes, siteVisit, lines, team, payments, can } (ORDER_NOT_FOUND when it isn't theirs)
export const jobRoute = staffRoute<{ id: string }>(async ({ params, staff }) => ok(await myJob(staff, params.id)));

// POST /api/v1/staff/jobs/:id/on-the-way · /arrived · /start -> the job
const move = (m: "onTheWay" | "arrive" | "start") => step("work", (q, s, id) => moveOrder(q, s.companyId, id, actorOf(s), m));
export const onTheWayRoute = move("onTheWay");
export const arriveRoute = move("arrive");
export const startRoute = move("start");

// POST /api/v1/staff/jobs/:id/finish (no body, or multipart/form-data with up to 4 `photos` of the work) -> the job
export const finishRoute = staffRoute<{ id: string }>(async ({ req, params, staff }) => {
  const form = await readStepForm(req);
  await withTransaction(async (q) => {
    const part = await myPart(q, staff, params.id);
    if (!part.assigned) throw notMine();
    await moveOrder(q, staff.companyId, params.id, actorOf(staff), "finish", form?.photos.length ? { files: form.photos, putPrivate } : null);
  });
  return ok(await myJob(staff, params.id));
});

// POST /api/v1/staff/jobs/:id/checklist { done: [line ids] } -> the job
export const checklistRoute = step("work", (q, s, id, body) => checklistOrder(q, s.companyId, id, actorOf(s), body as z.infer<typeof checklistBody>), checklistBody);

// POST /api/v1/staff/jobs/:id/payment { method: cash | card_on_site, amount, note? } -> the job (collected)
export const paymentRoute = step("work", (q, s, id, body) => collectPayment(q, s.companyId, id, actorOf(s), body as z.infer<typeof collectBody>), collectBody);

// POST /api/v1/staff/jobs/:id/inspection { issue, findings? } (JSON, or multipart with up to 4 `photos`) -> the job
// (the site visit's inspection, by its technician)
export const inspectionRoute = staffRoute<{ id: string }>(async ({ req, params, staff }) => {
  const { body, photos } = await inspectionInput(req);
  await withTransaction(async (q) => {
    const part = await myPart(q, staff, params.id);
    if (!part.visit) throw notMine();
    await recordInspection(q, staff.companyId, params.id, actorOf(staff), body, { files: photos, putPrivate });
  });
  return ok(await myJob(staff, params.id));
});

// POST /api/v1/staff/jobs/:id/final-quote { issue, work, materials, labour, duration, note? } -> the job (the
// technician who did the site visit; the customer accepts or declines it)
export const finalQuoteRoute = step("visit", (q, s, id, body) => sendFinalQuote(q, s.companyId, id, actorOf(s), body as z.infer<typeof finalQuoteBody>), finalQuoteBody);

export const issueBody = z.object({ note: z.string().trim().min(3).max(1000) });

// POST /api/v1/staff/jobs/:id/issue { note } -> { ok } (an issue reported to the office: the order's timeline and the company's bell)
export const issueRoute = staffRoute<{ id: string }>(async ({ req, params, staff }) => {
  const { note } = await parseBody(req, issueBody);
  await withTransaction(async (q) => {
    const part = await myPart(q, staff, params.id);
    if (!part.assigned && !part.visit) throw notMine();
    const ref = (await q.query<{ ref: string }>(`SELECT ref FROM bookings WHERE id = $1`, [params.id])).rows[0]?.ref ?? "";
    await q.query(`INSERT INTO booking_events (booking_id, kind, actor_type, actor_id, note, data) VALUES ($1, 'staff.issue', 'staff', $2, $3, $4)`, [
      params.id,
      staff.id,
      note,
      JSON.stringify({ by: staff.name }),
    ]);
    await q.query(`INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, 'staff_issue', $2, $3, $4, $5, $6)`, [
      staff.companyId,
      "Issue reported",
      "تم الإبلاغ عن مشكلة",
      `${ref}: ${staff.name} reported: ${note}`.slice(0, 1000),
      `${ref}: أبلغ ${staff.nameAr || staff.name}: ${note}`.slice(0, 1000),
      JSON.stringify({ bookingId: params.id, staffId: staff.id }),
    ]);
  });
  return ok({ ok: true });
});

// GET /api/v1/staff/jobs/:id/files/:fileId -> the customer's photo (WebP) or video, on one of the member's jobs
export const fileRoute = staffRoute<{ id: string; fileId: string }>(async ({ params, staff }) => {
  const part = await myPart(db, staff, params.id);
  if (!part.assigned && !part.visit) throw notMine();
  const file = await bookingFileFor(db, params.id, params.fileId);
  const body = await getPrivate(file.storage_key);
  if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return fileResponse(file, body);
});
