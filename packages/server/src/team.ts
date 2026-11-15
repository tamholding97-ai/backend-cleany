import { z } from "zod";
import { DAY_KEYS, type DayKey } from "@cleany/rules/settings";
import { readBooking, type WindowKey } from "@cleany/rules/settings";
import { addDays, dayKey, isDay, openHours, qatarTime, shiftOn, shiftValid, type Busy, type Hold, type Member, type Shift } from "@cleany/rules/team";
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
  created_at: Date;
  login_id: string | null;
  login_enabled: boolean;
  last_login_at: Date | null;
}

const STAFF_COLUMNS = `id, name, name_ar, phone, job_title, job_title_ar, skills, shift, ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(days_off) d ORDER BY d) AS days_off,
  status, notes, created_at, login_id, login_enabled, last_login_at`;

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
  /** The Team app sign-in: the employee ID (E1001…), on or off, and the last sign-in */
  login: { employeeId: r.login_id, enabled: r.login_enabled, lastLoginAt: r.last_login_at ? r.last_login_at.toISOString() : null },
  createdAt: r.created_at.toISOString(),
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
    `INSERT INTO company_staff (company_id, name, name_ar, phone, job_title, job_title_ar, skills, shift, days_off, status, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date[], $10, $11)
     RETURNING ${STAFF_COLUMNS}`,
    [companyId, body.name, body.nameAr, body.phone || null, body.jobTitle, body.jobTitleAr, uniq(body.skills), JSON.stringify(body.shift), uniq(body.daysOff), body.status, body.notes],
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
  return { employeeId: loginId, enabled: true, password: body.password ? null : password };
}

/** Turns a member's Team app sign-in off (the employee ID is kept for later) and ends its sign-ins */
export async function disableStaffLogin(q: Queryable, companyId: string, id: string) {
  const r = /^[0-9a-f-]{36}$/i.test(id)
    ? (await q.query<{ id: string; login_id: string | null }>(`UPDATE company_staff SET login_enabled = false WHERE id = $1 AND company_id = $2 AND status <> 'removed' RETURNING id, login_id`, [id, companyId])).rows[0]
    : null;
  if (!r) throw new AppError("STAFF_NOT_FOUND", "This team member doesn't exist");
  await q.query(`UPDATE staff_sessions SET revoked_at = now(), revoked_reason = 'login_disabled' WHERE staff_id = $1 AND revoked_at IS NULL`, [r.id]);
  return { employeeId: r.login_id, enabled: false, password: null };
}
