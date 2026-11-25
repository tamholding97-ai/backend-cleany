import { createHash, randomInt } from "node:crypto";
import { z } from "zod";
import { INVITE_ALPHABET, INVITE_DAYS, licenceState, normalizeInviteCode, VEHICLES, type Vehicle } from "@cleany/rules/company-roles";
import { DAY_KEYS, type DayKey } from "@cleany/rules/settings";
import { readBooking, type WindowKey } from "@cleany/rules/settings";
import { addDays, dayKey, isDay, openHours, qatarDay, qatarTime, shiftOn, shiftValid, type Busy, type Hold, type Member, type Shift } from "@cleany/rules/team";
import { workHoursOf } from "./work-hours";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { generateTemporaryPassword, hashPassword } from "./password";

// A company's team and its schedule (BUILD-PLAN.md: Team & schedule), the same for Cleany's own team (the
// Dashboard API) and a partner's (the Companies API: its Team and Schedule pages, and the Team app). Team members
// have no login: the office gives them work. The availability rules are in @cleany/rules/team.

// ---------------------------------------------------------------- a team member

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const day = z.string().refine(isDay, "Use YYYY-MM-DD");
const hours = z.object({ from: time, to: time }).refine((h) => h.from < h.to, { message: "The hours end after they start", path: ["to"] });
const dayKeyEnum = z.enum(DAY_KEYS as [DayKey, ...DayKey[]]);
const shift = z
  .object({
    days: z.array(dayKeyEnum).max(7),
    from: time,
    to: time,
    // Other hours on some weekdays, and a date's own hours
    hours: z.record(dayKeyEnum, hours).default({}),
    dates: z
      .record(day, hours)
      .refine((d) => Object.keys(d).length <= 120, "Up to 120 dates")
      .default({}),
  })
  .refine((s) => s.from < s.to, { message: "The shift ends after it starts", path: ["to"] });

const fields = {
  name: z.string().trim().min(1, "Enter the name").max(100),
  nameAr: z.string().trim().max(100),
  phone: z
    .string()
    .trim()
    .max(30)
    .transform((v) => v.replace(/[^\d+]/g, ""))
    .refine((v) => v === "" || /^\+?\d{7,15}$/.test(v), "Invalid phone number"),
  jobTitle: z.string().trim().max(80),
  /** The job title in Arabic (empty: the English one) */
  jobTitleAr: z.string().trim().max(80),
  skills: z.array(z.string().trim().min(1).max(60)).max(60),
  shift,
  daysOff: z.array(day).max(120),
  status: z.enum(["active", "inactive"]),
  notes: z.string().trim().max(1000),
  /** The year they came to live in Qatar (null: not given) */
  qatarSince: z.number().int().min(1950).refine((y) => y <= new Date().getFullYear(), "Not a year to come").nullable(),
  /** Their last job before (empty: none given) */
  lastJob: z.string().trim().max(120),
};

/** A new team member (name and shift required) */
export const memberCreateBody = z.object({
  ...fields,
  nameAr: fields.nameAr.default(""),
  phone: fields.phone.default(""),
  jobTitle: fields.jobTitle.default(""),
  jobTitleAr: fields.jobTitleAr.default(""),
  skills: fields.skills.default([]),
  daysOff: fields.daysOff.default([]),
  status: fields.status.default("active"),
  notes: fields.notes.default(""),
  qatarSince: fields.qatarSince.default(null),
  lastJob: fields.lastJob.default(""),
});
/** Any of a member's fields */
export const memberUpdateBody = z
  .object(fields)
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), "Nothing to change");

interface StaffRow {
  id: string;
  name: string;
  name_ar: string;
  phone: string | null;
  job_title: string;
  job_title_ar: string;
  skills: string[];
  shift: { days?: DayKey[]; from?: string; to?: string; hours?: Shift["hours"]; dates?: Shift["dates"] };
  days_off: string[];
  status: "active" | "inactive" | "removed";
  notes: string;
  qatar_since: number | null;
  last_job: string;
  created_at: Date;
  login_id: string | null;
  login_enabled: boolean;
  last_login_at: Date | null;
  is_driver: boolean;
  vehicle: Vehicle | null;
  plate: string;
  licence_no: string;
  licence_expiry: string | null;
  driver_branch_ids: string[];
  available: boolean;
  available_at: Date | null;
  invite: { createdAt: string; expiresAt: string; usedAt: string | null } | null;
  photo: StaffPhoto | null;
}

/** After delivery 8: a member's photo (a driver's, set by its company): the active attachment and when it was added */
export type StaffPhoto = { id: string; at: Date | string };

/** The member's photo as JSON ({ id, at }; null: none), for a query on company_staff (`alias`) */
export const STAFF_PHOTO_SQL = (alias: string) =>
  `(SELECT json_build_object('id', a.id, 'at', a.created_at) FROM attachments a
     WHERE a.owner_type = 'company_staff' AND a.owner_id = ${alias}.id AND a.purpose = 'photo' AND a.status = 'active' LIMIT 1)`;

const STAFF_COLUMNS = `id, name, name_ar, phone, job_title, job_title_ar, skills, shift, ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(days_off) d ORDER BY d) AS days_off,
  status, notes, qatar_since, last_job, created_at, login_id, login_enabled, last_login_at,
  is_driver, vehicle, plate, licence_no, to_char(licence_expiry, 'YYYY-MM-DD') AS licence_expiry, driver_branch_ids, available, available_at,
  (SELECT json_build_object('createdAt', i.created_at, 'expiresAt', i.expires_at, 'usedAt', i.used_at) FROM staff_invites i
    WHERE i.staff_id = company_staff.id AND i.cancelled_at IS NULL ORDER BY i.created_at DESC LIMIT 1) AS invite,
  ${STAFF_PHOTO_SQL("company_staff")} AS photo`;

const shiftOf = (r: StaffRow) => ({
  days: r.shift?.days ?? [],
  from: r.shift?.from ?? "",
  to: r.shift?.to ?? "",
  // Only the shift days' own hours count; dates from a week ago on are shown (older ones are kept)
  hours: Object.fromEntries(Object.entries(r.shift?.hours ?? {}).filter(([d]) => (r.shift?.days ?? []).includes(d as DayKey))),
  dates: r.shift?.dates ?? {},
});

export const presentMember = (r: StaffRow) => ({
  id: r.id,
  name: r.name,
  nameAr: r.name_ar,
  phone: r.phone ?? "",
  jobTitle: r.job_title,
  jobTitleAr: r.job_title_ar,
  skills: r.skills,
  shift: { ...shiftOf(r), dates: Object.fromEntries(Object.entries(shiftOf(r).dates).filter(([d]) => d >= addDays(new Date().toISOString().slice(0, 10), -7)).sort()) },
  /** Days off from a week ago on (older ones are kept, not shown) */
  daysOff: r.days_off.filter((d) => d >= addDays(new Date().toISOString().slice(0, 10), -7)),
  status: r.status,
  notes: r.notes,
  /** The year they came to live in Qatar (null: not given) */
  qatarSince: r.qatar_since,
  /** Their last job before (empty: none given) */
  lastJob: r.last_job,
  /** Their photo ({ url, updatedAt }: load it with the same token; null: none): GET/POST/DELETE /api/v1/team/:id/photo */
  photo: photoOf(r.photo, `/api/v1/team/${r.id}/photo`),
  /** The Team app sign-in: the employee ID (E1001…), on or off, and the last sign-in */
  login: { employeeId: r.login_id, enabled: r.login_enabled, lastLoginAt: r.last_login_at ? r.last_login_at.toISOString() : null },
  /** Mart step 5: the last Team app invitation (waiting, used or expired); null: none, or cancelled */
  invite: inviteOf(r.invite),
  /** Mart step 5: a driver of the company's shop (its details are kept when it stops driving) */
  driver: driverOf(r, `/api/v1/team/${r.id}/driver/photo`),
  createdAt: r.created_at.toISOString(),
});

const iso = (v: string | null) => (v ? new Date(v).toISOString() : null);

function inviteOf(i: StaffRow["invite"]) {
  if (!i) return null;
  const status = i.usedAt ? "used" : new Date(i.expiresAt) <= new Date() ? "expired" : "waiting";
  return { status: status as "waiting" | "used" | "expired", sentAt: iso(i.createdAt)!, expiresAt: iso(i.expiresAt)!, usedAt: iso(i.usedAt) };
}

/**
 * A photo as the APIs give it (after delivery 8): `url`, the API's own address for it (private: load it with the same
 * token; its `v` changes with each photo, so a cached copy refreshes) and when it was added; null: none
 */
export const photoOf = (p: StaffPhoto | null | undefined, path: string) => (p ? { url: `${path}?v=${p.id}`, updatedAt: new Date(p.at).toISOString() } : null);

/**
 * A member's driver details: in what, its plate and licence (and whether it's still valid), the branches it delivers
 * from (none: every one), available now, and (after delivery 8) its photo, served at `photoPath`
 */
export const driverOf = (
  r: Pick<StaffRow, "is_driver" | "vehicle" | "plate" | "licence_no" | "licence_expiry" | "driver_branch_ids" | "available" | "available_at"> & { photo?: StaffPhoto | null },
  photoPath: string,
) => ({
  isDriver: r.is_driver,
  vehicle: r.vehicle,
  plate: r.plate,
  licenceNo: r.licence_no,
  licenceExpiry: r.licence_expiry,
  licence: licenceState(r.licence_expiry, qatarDay(new Date())),
  branches: r.driver_branch_ids ?? [],
  available: r.available,
  availableAt: r.available_at ? r.available_at.toISOString() : null,
  /** After delivery 8: the driver's photo (the company sets it): { url, updatedAt }; null: none */
  photo: photoOf(r.photo, photoPath),
});
export type TeamMember = ReturnType<typeof presentMember>;

/** As the availability rules read a member */
export const asMember = (r: StaffRow): Member => ({ id: r.id, skills: r.skills, shift: shiftOf(r) as Member["shift"], daysOff: r.days_off, status: r.status });

/** The services a company's team can be trained for: Cleany's, every one; a partner's, those of its categories */
export async function teamServices(q: Queryable, companyId: string) {
  const { rows } = await q.query<{ key: string; category_key: string; name_en: string; name_ar: string; category_en: string; category_ar: string }>(
    `SELECT t.key, c.key AS category_key, t.name_en, t.name_ar, c.name_en AS category_en, c.name_ar AS category_ar
       FROM service_types t
       JOIN service_categories c ON c.id = t.category_id
       JOIN companies co ON co.id = $1
      WHERE t.is_active AND c.is_active AND (co.kind = 'cleany' OR c.key = ANY(co.categories))
      ORDER BY c.sort_order, t.sort_order, t.key`,
    [companyId],
  );
  return rows.map((r) => ({ key: r.key, categoryKey: r.category_key, nameEn: r.name_en, nameAr: r.name_ar, categoryEn: r.category_en, categoryAr: r.category_ar }));
}

export const teamListQuery = z.object({
  /** A name (English or Arabic), Team app ID (E1001), phone or job title */
  q: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().max(100).optional()),
  page: z.coerce.number().int().min(1).default(1),
  /** Leave it out for the whole team */
  pageSize: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number().int().min(1).max(200).optional()),
});

/** The company's team (not the removed ones) and the services they can be trained for; `q` and pages for a big team */
export async function listTeam(q: Queryable, companyId: string, query: Partial<z.infer<typeof teamListQuery>> = {}) {
  const [{ rows }, services] = await Promise.all([
    q.query<StaffRow>(`SELECT ${STAFF_COLUMNS} FROM company_staff WHERE company_id = $1 AND status <> 'removed' ORDER BY status, name`, [companyId]),
    teamServices(q, companyId),
  ]);
  // The services the company sells (switched on) that no active member is trained for: customers can't book them
  const offered = await q.query<{ type_key: string }>(
    `SELECT DISTINCT type_key FROM company_services WHERE company_id = $1 AND type_key IS NOT NULL AND is_active AND deleted_at IS NULL`,
    [companyId],
  );
  const trainedFor = new Set(rows.filter((r) => r.status === "active").flatMap((r) => r.skills));
  const uncovered = services.filter((s) => offered.rows.some((o) => o.type_key === s.key) && !trainedFor.has(s.key));
  // Each member's jobs and site visits today (Qatar), done or still to come: the team's load at a glance
  const today = await q.query<{ staff_id: string; n: number }>(
    `SELECT staff_id, count(*)::int AS n FROM (
       SELECT a.staff_id FROM booking_assignments a JOIN bookings b ON b.id = a.booking_id
        WHERE b.company_id = $1 AND a.removed_at IS NULL AND b.status IN ('assigned', 'in_progress', 'completed')
          AND (b.start_at AT TIME ZONE 'Asia/Qatar')::date = (now() AT TIME ZONE 'Asia/Qatar')::date
       UNION ALL
       SELECT v.staff_id FROM booking_site_visits v JOIN bookings b ON b.id = v.booking_id
        WHERE b.company_id = $1 AND v.staff_id IS NOT NULL AND v.status IN ('scheduled', 'done')
          AND (v.start_at AT TIME ZONE 'Asia/Qatar')::date = (now() AT TIME ZONE 'Asia/Qatar')::date
     ) t GROUP BY staff_id`,
    [companyId],
  );
  const load = new Map(today.rows.map((r) => [r.staff_id, r.n]));
  const needle = query.q?.toLowerCase().replace(/s+/g, "");
  const found = needle
    ? rows.filter((r) => [r.name, r.name_ar, r.login_id, r.phone, r.job_title, r.job_title_ar].some((v) => v && v.toLowerCase().replace(/s+/g, "").includes(needle)))
    : rows;
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? Math.max(1, found.length);
  const shown = found.slice((page - 1) * pageSize, page * pageSize);
  return {
    members: shown.map((r) => ({ ...presentMember(r), jobsToday: load.get(r.id) ?? 0 })),
    total: found.length,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(found.length / pageSize)),
    services,
    days: DAY_KEYS,
    uncovered,
  };
}

async function loadMember(q: Queryable, companyId: string, id: string, lock = false) {
  const row = /^[0-9a-f-]{36}$/i.test(id)
    ? (await q.query<StaffRow>(`SELECT ${STAFF_COLUMNS} FROM company_staff WHERE id = $1 AND company_id = $2 AND status <> 'removed'${lock ? " FOR UPDATE" : ""}`, [id, companyId])).rows[0]
    : null;
  if (!row) throw new AppError("STAFF_NOT_FOUND", "This team member doesn't exist");
  return row;
}

async function assertSkills(q: Queryable, companyId: string, skills: string[]) {
  if (!skills.length) return;
  const allowed = new Set((await teamServices(q, companyId)).map((s) => s.key));
  const wrong = skills.filter((s) => !allowed.has(s));
  if (wrong.length) throw new AppError("SKILL_NOT_OFFERED", `Not a service this company offers: ${wrong.join(", ")}`);
}

const uniq = <T>(list: T[]) => [...new Set(list)];

/** Adds a team member */
export async function createMember(q: Queryable, companyId: string, body: z.infer<typeof memberCreateBody>) {
  if (!shiftValid(body.shift)) throw new AppError("SHIFT_INVALID", "Choose the days and the hours of the shift");
  await assertSkills(q, companyId, body.skills);
  const { rows } = await q.query<StaffRow>(
    `INSERT INTO company_staff (company_id, name, name_ar, phone, job_title, job_title_ar, skills, shift, days_off, status, notes, qatar_since, last_job)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date[], $10, $11, $12, $13)
     RETURNING ${STAFF_COLUMNS}`,
    [companyId, body.name, body.nameAr, body.phone || null, body.jobTitle, body.jobTitleAr, uniq(body.skills), JSON.stringify(body.shift), uniq(body.daysOff), body.status, body.notes, body.qatarSince, body.lastJob],
  );
  return presentMember(rows[0]);
}

/** Changes a team member's details, skills, shift, days off or status */
export async function updateMember(q: Queryable, companyId: string, id: string, body: z.infer<typeof memberUpdateBody>) {
  const before = await loadMember(q, companyId, id, true);
  if (body.shift && !shiftValid(body.shift)) throw new AppError("SHIFT_INVALID", "Choose the days and the hours of the shift");
  if (body.skills) await assertSkills(q, companyId, body.skills);
  const columns: Record<string, [string, unknown]> = {
    name: ["name", body.name],
    nameAr: ["name_ar", body.nameAr],
    phone: ["phone", body.phone === undefined ? undefined : body.phone || null],
    jobTitle: ["job_title", body.jobTitle],
    jobTitleAr: ["job_title_ar", body.jobTitleAr],
    skills: ["skills", body.skills && uniq(body.skills)],
    shift: ["shift", body.shift && JSON.stringify(body.shift)],
    daysOff: ["days_off", body.daysOff && uniq(body.daysOff)],
    status: ["status", body.status],
    notes: ["notes", body.notes],
    qatarSince: ["qatar_since", body.qatarSince],
    lastJob: ["last_job", body.lastJob],
  };
  const sets: string[] = [];
  const values: unknown[] = [before.id];
  for (const [key, [column, value]] of Object.entries(columns)) {
    if ((body as Record<string, unknown>)[key] === undefined) continue;
    values.push(value);
    sets.push(`${column} = $${values.length}${column === "days_off" ? "::date[]" : ""}`);
  }
  const { rows } = await q.query<StaffRow>(`UPDATE company_staff SET ${sets.join(", ")} WHERE id = $1 RETURNING ${STAFF_COLUMNS}`, values);
  return presentMember(rows[0]);
}

/** Jobs still to come or under way that a member is on (not finished, not cancelled) */
const UPCOMING = `
  SELECT b.id FROM booking_assignments a JOIN bookings b ON b.id = a.booking_id
   WHERE a.staff_id = $1 AND a.removed_at IS NULL AND b.status IN ('confirmed', 'assigned', 'in_progress') AND (b.end_at IS NULL OR b.end_at > now())
  UNION ALL
  SELECT v.booking_id FROM booking_site_visits v WHERE v.staff_id = $1 AND v.status = 'scheduled' AND v.end_at > now()`;

/** Removes a team member (kept for the jobs they did); not while they have work to come */
export async function removeMember(q: Queryable, companyId: string, id: string) {
  const m = await loadMember(q, companyId, id, true);
  const { rows } = await q.query(`${UPCOMING} LIMIT 1`, [m.id]);
  if (rows.length) throw new AppError("STAFF_HAS_JOBS", "This team member has jobs to come: give them to someone else first");
  await q.query(`UPDATE company_staff SET status = 'removed' WHERE id = $1`, [m.id]);
  await cancelInvites(q, m.id);
  return { ok: true };
}

// ---------------------------------------------------------------- what they're busy with

/** Booking statuses that no longer take anyone's time */
const NOT_BUSY = `('cancelled', 'unable', 'quote_declined')`;

interface ItemRow {
  kind: "job" | "visit";
  staff_id: string;
  booking_id: string;
  ref: string;
  status: string;
  category_key: string;
  contact_name: string;
  area: string | null;
  start_at: Date;
  end_at: Date;
}

/** Jobs (assignments) and site visits of a company's team between two instants */
async function itemsBetween(q: Queryable, companyId: string, from: Date, to: Date) {
  const { rows } = await q.query<ItemRow>(
    `SELECT 'job' AS kind, a.staff_id, b.id AS booking_id, b.ref, b.status, b.category_key, b.contact_name, b.address->>'area' AS area, b.start_at, b.end_at
       FROM booking_assignments a JOIN bookings b ON b.id = a.booking_id
      WHERE b.company_id = $1 AND a.removed_at IS NULL AND b.status NOT IN ${NOT_BUSY}
        AND b.start_at IS NOT NULL AND b.end_at IS NOT NULL AND b.start_at < $3 AND b.end_at > $2
     UNION ALL
     SELECT 'visit', v.staff_id, b.id, b.ref, v.status, b.category_key, b.contact_name, b.address->>'area', v.start_at, v.end_at
       FROM booking_site_visits v JOIN bookings b ON b.id = v.booking_id
      WHERE b.company_id = $1 AND v.staff_id IS NOT NULL AND v.status IN ('scheduled', 'done') AND v.start_at < $3 AND v.end_at > $2
     ORDER BY start_at`,
    [companyId, from, to],
  );
  return rows;
}

/** What the availability rules need: the active members, and what they're busy with in [from, to) */
export async function availabilityInputs(q: Queryable, companyId: string, from: Date, to: Date, exceptBooking?: string) {
  const [{ rows }, items, waiting, settings] = await Promise.all([
    q.query<StaffRow>(`SELECT ${STAFF_COLUMNS} FROM company_staff WHERE company_id = $1 AND status = 'active'`, [companyId]),
    itemsBetween(q, companyId, from, to),
    // Work waiting for a team: requests to accept (their time of day), confirmed visits without a team (their time)
    q.query<{ status: string; start_at: Date | null; end_at: Date | null; workers: number | null; day: string | null; time_window: WindowKey | null }>(
      `SELECT b.status, b.start_at, b.end_at, b.workers, to_char(b.preferred_date, 'YYYY-MM-DD') AS day, b.time_window
         FROM bookings b
        WHERE b.company_id = $1 AND b.pricing = 'estimate' AND b.id IS DISTINCT FROM $4::uuid
          AND ((b.status IN ('received', 'reviewing') AND b.preferred_date BETWEEN ($2::timestamptz AT TIME ZONE 'Asia/Qatar')::date AND ($3::timestamptz AT TIME ZONE 'Asia/Qatar')::date)
            OR (b.status = 'confirmed' AND b.start_at < $3 AND b.end_at > $2
                AND NOT EXISTS (SELECT 1 FROM booking_assignments a WHERE a.booking_id = b.id AND a.removed_at IS NULL)))`,
      [companyId, from, to, exceptBooking ?? null],
    ),
    q.query<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'booking'`),
  ]);
  const windows = readBooking(settings.rows[0]?.value ?? null).windows;
  const busy: Busy[] = items
    .filter((i) => (i.kind === "job" || i.status === "scheduled") && i.booking_id !== exceptBooking)
    .map((i) => ({ staffId: i.staff_id, start: i.start_at, end: i.end_at, bookingId: i.booking_id }));
  const holds: Hold[] = waiting.rows.flatMap((b) => {
    const workers = b.workers ?? 1;
    if (b.start_at && b.end_at) return [{ start: b.start_at, end: b.end_at, workers }];
    const w = windows.find((x) => x.k === b.time_window);
    return b.day && w ? [{ start: qatarTime(b.day, w.from), end: qatarTime(b.day, w.to), workers }] : [];
  });
  return { members: rows.map(asMember), busy, holds, workHours: await workHoursOf(q, companyId) };
}

// ---------------------------------------------------------------- the schedule

export const scheduleQuery = z.object({
  from: day.optional(),
  days: z.coerce.number().int().min(1).max(31).default(7),
});

/**
 * The team's days from `from` (Qatar days): for each member and day, the shift (or off, or a day off) and the jobs
 * and site visits, in order
 */
export async function teamSchedule(q: Queryable, companyId: string, query: { from?: string; days: number }) {
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const from = query.from ?? today;
  const days = Array.from({ length: query.days }, (_, i) => addDays(from, i));
  const [{ rows }, items, workHours, settings, closed] = await Promise.all([
    q.query<StaffRow>(`SELECT ${STAFF_COLUMNS} FROM company_staff WHERE company_id = $1 AND status <> 'removed' ORDER BY status, name`, [companyId]),
    itemsBetween(q, companyId, qatarTime(from, "00:00"), qatarTime(addDays(from, query.days), "00:00")),
    workHoursOf(q, companyId),
    q.query<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'booking'`),
    q.query<{ day: string }>(`SELECT to_char(day, 'YYYY-MM-DD') AS day FROM service_closed_days WHERE day BETWEEN $1::date AND $2::date`, [from, addDays(from, query.days)]),
  ]);
  const service = readBooking(settings.rows[0]?.value ?? null).hours;
  const holidays = new Set(closed.rows.map((r) => r.day));
  const dayOf = (at: Date) => new Date(at.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
  const present = (i: ItemRow) => ({
    kind: i.kind,
    bookingId: i.booking_id,
    ref: i.ref,
    status: i.status,
    categoryKey: i.category_key,
    customer: i.contact_name,
    area: i.area,
    start: i.start_at.toISOString(),
    end: i.end_at.toISOString(),
  });
  return {
    from,
    days,
    today,
    /** When the company takes visits each day (its hours inside Cleany's service hours), or null when it's closed */
    open: days.map((d) => {
      const h = holidays.has(d) ? null : openHours(service[dayKey(d)], workHours, d);
      return { day: d, hours: h ? { from: h[0], to: h[1] } : null, holiday: holidays.has(d) };
    }),
    members: rows.map((r) => {
      const m = asMember(r);
      const mine = items.filter((i) => i.staff_id === r.id);
      return {
        id: r.id,
        name: r.name,
        nameAr: r.name_ar,
        jobTitle: r.job_title,
        jobTitleAr: r.job_title_ar,
        status: r.status,
        days: days.map((d) => ({ day: d, shift: shiftOn(m, d), items: mine.filter((i) => dayOf(i.start_at) === d).map(present) })),
      };
    }),
  };
}

// ---------------------------------------------------------------- the Team app sign-in (team members)

export const staffLoginBody = z.object({
  /** Empty: a new password is made up and answered once */
  password: z.string().min(8, "At least 8 characters").max(100).optional(),
});

/**
 * Turns a member's Team app sign-in on, with a password (given, or made up and answered once). The employee ID is
 * given the first time and kept. A new password ends the member's sign-ins.
 */
export async function setStaffLogin(q: Queryable, companyId: string, id: string, body: z.infer<typeof staffLoginBody>) {
  const r = /^[0-9a-f-]{36}$/i.test(id)
    ? (await q.query<{ id: string; login_id: string | null; status: string }>(`SELECT id, login_id, status FROM company_staff WHERE id = $1 AND company_id = $2 AND status <> 'removed' FOR UPDATE`, [id, companyId])).rows[0]
    : null;
  if (!r) throw new AppError("STAFF_NOT_FOUND", "This team member doesn't exist");
  const password = body.password ?? generateTemporaryPassword(10);
  const loginId = r.login_id ?? (await q.query<{ id: string }>(`SELECT 'E' || nextval('staff_login_seq') AS id`)).rows[0].id;
  await q.query(
    `UPDATE company_staff SET login_id = $2, login_enabled = true, password_hash = $3, failed_logins = 0, locked_until = NULL WHERE id = $1`,
    [r.id, loginId, await hashPassword(password)],
  );
  await q.query(`UPDATE staff_sessions SET revoked_at = now(), revoked_reason = 'password_changed' WHERE staff_id = $1 AND revoked_at IS NULL`, [r.id]);
  await cancelInvites(q, r.id);
  return { employeeId: loginId, enabled: true, password: body.password ? null : password };
}

/** Turns a member's Team app sign-in off (the employee ID is kept for later) and ends its sign-ins */
export async function disableStaffLogin(q: Queryable, companyId: string, id: string) {
  const r = /^[0-9a-f-]{36}$/i.test(id)
    ? (await q.query<{ id: string; login_id: string | null }>(`UPDATE company_staff SET login_enabled = false WHERE id = $1 AND company_id = $2 AND status <> 'removed' RETURNING id, login_id`, [id, companyId])).rows[0]
    : null;
  if (!r) throw new AppError("STAFF_NOT_FOUND", "This team member doesn't exist");
  await q.query(`UPDATE staff_sessions SET revoked_at = now(), revoked_reason = 'login_disabled' WHERE staff_id = $1 AND revoked_at IS NULL`, [r.id]);
  await cancelInvites(q, r.id);
  return { employeeId: r.login_id, enabled: false, password: null };
}

// ---------------------------------------------------------------- Mart step 5: a member's invitation to the Team app

/** Ends a member's open invitations (a new one, a password set by the company, the sign-in turned off, the member removed) */
const cancelInvites = (q: Queryable, staffId: string) =>
  q.query(`UPDATE staff_invites SET cancelled_at = now() WHERE staff_id = $1 AND used_at IS NULL AND cancelled_at IS NULL`, [staffId]);

export const inviteCodeHash = (code: string) => createHash("sha256").update(normalizeInviteCode(code)).digest("hex");

/** 8 letters and digits, shown as ABCD-EF23 */
export function newInviteCode() {
  const c = Array.from({ length: 8 }, () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)]).join("");
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

/**
 * A new invitation for a member to sign in to the Team app: a code (in a link) the company shares by WhatsApp or SMS;
 * the member chooses their own password with it (INVITE_DAYS days, once). The employee ID is given now if it wasn't;
 * the member's older invitations end. -> { employeeId, code, expiresAt, name, phone }
 */
export async function createStaffInvite(q: Queryable, companyId: string, id: string, by: string | null) {
  const r = /^[0-9a-f-]{36}$/i.test(id)
    ? (
        await q.query<{ id: string; login_id: string | null; status: string; name: string; name_ar: string; phone: string | null }>(
          `SELECT id, login_id, status, name, name_ar, phone FROM company_staff WHERE id = $1 AND company_id = $2 AND status <> 'removed' FOR UPDATE`,
          [id, companyId],
        )
      ).rows[0]
    : null;
  if (!r) throw new AppError("STAFF_NOT_FOUND", "This team member doesn't exist");
  if (r.status !== "active") throw new AppError("STAFF_INACTIVE", "Make this member active first");
  const loginId = r.login_id ?? (await q.query<{ id: string }>(`SELECT 'E' || nextval('staff_login_seq') AS id`)).rows[0].id;
  if (!r.login_id) await q.query(`UPDATE company_staff SET login_id = $2 WHERE id = $1`, [r.id, loginId]);
  await cancelInvites(q, r.id);
  const code = newInviteCode();
  const { rows } = await q.query<{ expires_at: Date }>(
    `INSERT INTO staff_invites (staff_id, company_id, code_hash, created_by, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(days => $5)) RETURNING expires_at`,
    [r.id, companyId, inviteCodeHash(code), by, INVITE_DAYS],
  );
  return { employeeId: loginId, code, expiresAt: rows[0].expires_at.toISOString(), name: r.name, nameAr: r.name_ar || r.name, phone: r.phone };
}

/** Ends a member's waiting invitation (the link stops working) */
export async function cancelStaffInvite(q: Queryable, companyId: string, id: string) {
  const r = /^[0-9a-f-]{36}$/i.test(id)
    ? (await q.query<{ id: string }>(`SELECT id FROM company_staff WHERE id = $1 AND company_id = $2 AND status <> 'removed'`, [id, companyId])).rows[0]
    : null;
  if (!r) throw new AppError("STAFF_NOT_FOUND", "This team member doesn't exist");
  const { rowCount } = await cancelInvites(q, r.id);
  return { ok: true, cancelled: (rowCount ?? 0) > 0 };
}

export type StaffInvite = { inviteId: string; staffId: string; employeeId: string; name: string; nameAr: string; companyEn: string; companyAr: string; kind: string; partnerStatus: string; expiresAt: Date };

/** A waiting invitation by its code (null: wrong, used, expired, ended, or the member or company gone) */
export async function findStaffInvite(q: Queryable, code: string, lock = false): Promise<StaffInvite | null> {
  if (normalizeInviteCode(code).length !== 8) return null;
  const { rows } = await q.query<{ invite_id: string; staff_id: string; login_id: string; name: string; name_ar: string; company_en: string; company_ar: string; kind: string; partner_status: string; expires_at: Date }>(
    `SELECT i.id AS invite_id, s.id AS staff_id, s.login_id, s.name, s.name_ar, COALESCE(NULLIF(c.name_en, ''), c.legal_name) AS company_en, c.name_ar AS company_ar,
            c.kind, c.partner_status, i.expires_at
       FROM staff_invites i JOIN company_staff s ON s.id = i.staff_id JOIN companies c ON c.id = i.company_id AND c.deleted_at IS NULL
      WHERE i.code_hash = $1 AND i.used_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > now() AND s.status = 'active' AND s.login_id IS NOT NULL
      ${lock ? "FOR UPDATE OF i, s" : ""}`,
    [inviteCodeHash(code)],
  );
  const r = rows[0];
  return r
    ? { inviteId: r.invite_id, staffId: r.staff_id, employeeId: r.login_id, name: r.name, nameAr: r.name_ar || r.name, companyEn: r.company_en, companyAr: r.company_ar || r.company_en, kind: r.kind, partnerStatus: r.partner_status, expiresAt: r.expires_at }
    : null;
}

/** Uses an invitation: the member's password is set, its sign-in turned on, other sign-ins ended */
export async function acceptStaffInvite(q: Queryable, invite: StaffInvite, password: string) {
  await q.query(
    `UPDATE company_staff SET password_hash = $2, login_enabled = true, failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = $1`,
    [invite.staffId, await hashPassword(password)],
  );
  await q.query(`UPDATE staff_invites SET used_at = now() WHERE id = $1`, [invite.inviteId]);
  await q.query(`UPDATE staff_sessions SET revoked_at = now(), revoked_reason = 'password_changed' WHERE staff_id = $1 AND revoked_at IS NULL`, [invite.staffId]);
}

// ---------------------------------------------------------------- Mart step 5: a driver's details

export const driverBody = z
  .object({
    /** Delivers the shop's orders (the driver list when giving an order to someone) */
    isDriver: z.boolean().optional(),
    vehicle: z.enum(VEHICLES).nullable().optional(),
    plate: z.string().trim().max(20).optional(),
    licenceNo: z.string().trim().max(40).optional(),
    licenceExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD").nullable().optional(),
    /** The branches it delivers from; none: every branch */
    branches: z.array(z.string().uuid()).max(50).optional(),
    /** Available now (the Team app's switch) */
    available: z.boolean().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), { message: "Nothing to change" });

/**
 * Changes a member's driver details. `scope`: the branches of a login kept to some (a branch manager): it keeps its own
 * drivers' details up to date (a driver of one of its branches, or of every branch), and who drives for which branch
 * stays the owner's or a manager's call (NOT_ALLOWED for isDriver and branches). -> the member
 */
export async function updateDriver(q: Queryable, companyId: string, id: string, body: z.infer<typeof driverBody>, scope: string[] | null) {
  const cur = await loadMember(q, companyId, id, true);
  if (scope) {
    if (body.isDriver !== undefined || body.branches !== undefined) throw new AppError("NOT_ALLOWED", "Who drives for which branch is the owner's or a manager's call");
    const theirs = cur.driver_branch_ids ?? [];
    if (!cur.is_driver || (theirs.length && !theirs.some((b) => scope.includes(b)))) throw new AppError("BRANCH_NOT_YOURS", "This driver doesn't deliver for your branches");
  }
  if (body.branches?.length) {
    const ids = [...new Set(body.branches)];
    const { rows } = await q.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM shop_branches b JOIN shop_stores s ON s.key = b.store_key
        WHERE b.id = ANY($1::uuid[]) AND b.deleted_at IS NULL AND COALESCE(s.company_id, (SELECT id FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL LIMIT 1)) = $2`,
      [ids, companyId],
    );
    if (rows[0].n !== ids.length) throw new AppError("BRANCH_NOT_FOUND", "One of these branches isn't your shop's");
    body = { ...body, branches: ids };
  }
  const sets: string[] = [];
  const values: unknown[] = [cur.id];
  const set = (col: string, v: unknown, cast = "") => {
    values.push(v);
    sets.push(`${col} = $${values.length}${cast}`);
  };
  if (body.isDriver !== undefined) set("is_driver", body.isDriver);
  if (body.vehicle !== undefined) set("vehicle", body.vehicle);
  if (body.plate !== undefined) set("plate", body.plate.toUpperCase());
  if (body.licenceNo !== undefined) set("licence_no", body.licenceNo);
  if (body.licenceExpiry !== undefined) set("licence_expiry", body.licenceExpiry, "::date");
  if (body.branches !== undefined) set("driver_branch_ids", body.branches, "::uuid[]");
  if (body.available !== undefined && body.available !== cur.available) {
    set("available", body.available);
    sets.push("available_at = now()");
  }
  if (!sets.length) return presentMember(cur);
  const { rows } = await q.query<StaffRow>(`UPDATE company_staff SET ${sets.join(", ")} WHERE id = $1 RETURNING ${STAFF_COLUMNS}`, values);
  return presentMember(rows[0]);
}

// ---------------------------------------------------------------- after delivery 8: a driver's photo

/**
 * The member whose photo a login may set or remove: the company's (STAFF_NOT_FOUND), a driver to set one (NOT_A_DRIVER;
 * removing works whatever it is now), and for a login kept to some branches (`scope`: a branch manager) one of its own
 * drivers (BRANCH_NOT_YOURS), as for the other driver details
 */
export async function driverPhotoMember(q: Queryable, companyId: string, id: string, scope: string[] | null, setting: boolean, lock = false) {
  const cur = await loadMember(q, companyId, id, lock);
  if (setting && !cur.is_driver) throw new AppError("NOT_A_DRIVER", "This team member isn't a driver");
  const theirs = cur.driver_branch_ids ?? [];
  if (scope && (!cur.is_driver || (theirs.length && !theirs.some((b) => scope.includes(b))))) throw new AppError("BRANCH_NOT_YOURS", "This driver doesn't deliver for your branches");
  return cur;
}

/**
 * The member whose photo (any member's, 25 November 2026) a login may set or remove: the company's (STAFF_NOT_FOUND); a
 * login kept to some branches (a branch manager) only its own drivers' (BRANCH_NOT_YOURS)
 */
export async function photoMember(q: Queryable, companyId: string, id: string, scope: string[] | null, lock = false) {
  const cur = await loadMember(q, companyId, id, lock);
  const theirs = cur.driver_branch_ids ?? [];
  if (scope && (!cur.is_driver || (theirs.length && !theirs.some((b) => scope.includes(b))))) throw new AppError("BRANCH_NOT_YOURS", "This team member doesn't work for your branches");
  return cur;
}

/** A member's photo (one: a new one replaces it), already kept privately as a square WebP (`key`). -> the member */
export async function setMemberPhoto(
  q: Queryable,
  companyId: string,
  id: string,
  file: { id: string; key: string; size: number; width: number; height: number; name: string; by: string | null },
  scope: string[] | null,
) {
  const cur = await photoMember(q, companyId, id, scope, true);
  await savePhoto(q, cur.id, file);
  return presentMember(await loadMember(q, companyId, id));
}

/** Removes a member's photo (PICTURE_NOT_FOUND: none). -> the member */
export async function removeMemberPhoto(q: Queryable, companyId: string, id: string, scope: string[] | null) {
  const cur = await photoMember(q, companyId, id, scope, true);
  const { rowCount } = await q.query(
    `UPDATE attachments SET status = 'removed', removed_at = now() WHERE owner_type = 'company_staff' AND owner_id = $1 AND purpose = 'photo' AND status = 'active'`,
    [cur.id],
  );
  if (!rowCount) throw new AppError("PICTURE_NOT_FOUND", "There's no photo to remove");
  return presentMember(await loadMember(q, companyId, id));
}

/** The member's photo attachment: the active one replaced */
async function savePhoto(q: Queryable, staffId: string, file: { id: string; key: string; size: number; width: number; height: number; name: string; by: string | null }) {
  await q.query(`UPDATE attachments SET status = 'removed', removed_at = now() WHERE owner_type = 'company_staff' AND owner_id = $1 AND purpose = 'photo' AND status = 'active'`, [staffId]);
  await q.query(
    `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants, company_user_id)
     VALUES ($1, 'company_staff', $2, 'photo', $3, 'image/webp', $4, $5, $6, 'private_local', $7, '{}', $8)`,
    [file.id, staffId, file.name.slice(0, 255), file.size, file.width, file.height, file.key, file.by],
  );
}

/**
 * Sets a driver's photo (one: the new one replaces it): the file, already kept privately (a square WebP, `key`), as the
 * member's attachment (company_staff, photo). -> the member
 */
export async function setDriverPhoto(
  q: Queryable,
  companyId: string,
  id: string,
  file: { id: string; key: string; size: number; width: number; height: number; name: string; by: string | null },
  scope: string[] | null,
) {
  const cur = await driverPhotoMember(q, companyId, id, scope, true, true);
  await q.query(`UPDATE attachments SET status = 'removed', removed_at = now() WHERE owner_type = 'company_staff' AND owner_id = $1 AND purpose = 'photo' AND status = 'active'`, [cur.id]);
  await q.query(
    `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants, company_user_id)
     VALUES ($1, 'company_staff', $2, 'photo', $3, 'image/webp', $4, $5, $6, 'private_local', $7, '{}', $8)`,
    [file.id, cur.id, file.name.slice(0, 255), file.size, file.width, file.height, file.key, file.by],
  );
  return presentMember(await loadMember(q, companyId, id));
}

/** Removes a member's photo (PICTURE_NOT_FOUND: none). -> the member */
export async function removeDriverPhoto(q: Queryable, companyId: string, id: string, scope: string[] | null) {
  const cur = await driverPhotoMember(q, companyId, id, scope, false, true);
  const { rowCount } = await q.query(
    `UPDATE attachments SET status = 'removed', removed_at = now() WHERE owner_type = 'company_staff' AND owner_id = $1 AND purpose = 'photo' AND status = 'active'`,
    [cur.id],
  );
  if (!rowCount) throw new AppError("PICTURE_NOT_FOUND", "There's no photo to remove");
  return presentMember(await loadMember(q, companyId, id));
}

/** Members' photos by member id (the ones that have one) */
export async function staffPhotos(q: Queryable, ids: Array<string | null | undefined>) {
  const list = [...new Set(ids.filter((v): v is string => Boolean(v)))];
  const out = new Map<string, StaffPhoto>();
  if (!list.length) return out;
  const { rows } = await q.query<{ owner_id: string; id: string; created_at: Date }>(
    `SELECT owner_id, id, created_at FROM attachments WHERE owner_type = 'company_staff' AND purpose = 'photo' AND status = 'active' AND owner_id = ANY($1::uuid[])`,
    [list],
  );
  for (const r of rows) out.set(r.owner_id, { id: r.id, at: r.created_at });
  return out;
}

/** A member's photo file, to send (null: none); `companyId`: only a member of this company */
export async function staffPhotoFile(q: Queryable, staffId: string, companyId?: string) {
  if (!/^[0-9a-f-]{36}$/i.test(staffId)) return null;
  const { rows } = await q.query<{ storage_key: string; mime_type: string; original_name: string }>(
    `SELECT a.storage_key, a.mime_type, a.original_name FROM attachments a JOIN company_staff s ON s.id = a.owner_id
      WHERE a.owner_type = 'company_staff' AND a.owner_id = $1 AND a.purpose = 'photo' AND a.status = 'active' AND s.status <> 'removed'
        AND ($2::uuid IS NULL OR s.company_id = $2)`,
    [staffId, companyId ?? null],
  );
  return rows[0] ?? null;
}
