import { DAY_KEYS, type BookingSettings, type DayKey, type WindowKey } from "./settings";

// The teams and their availability (BUILD-PLAN.md: Team & schedule), for Cleany's team and each company's:
//  - a team member works a weekly shift (days, from, to, Qatar time) except on their days off, and is trained for
//    some of the catalogue's service types (service_types.key);
//  - a visit needs a team of its size, every member trained for every service in it, on shift for all of it, and
//    free: no other job or site visit within 30 minutes either side (the travel between them);
//  - a time of day (morning, afternoon, evening) is offered while at least one hour of it is left after the lead
//    time, the visit fits inside the day's service hours, and the company has a team free for all of it.
// Pure functions: the APIs load the members and what they're busy with, these decide.

/** Minutes kept free between two jobs of one team member (the travel) */
export const TRAVEL_MINUTES = 30;
/** Start times are tried every this many minutes */
export const STEP_MINUTES = 30;
/** A time of day is offered while at least this many minutes of it are left */
export const MIN_WINDOW_MINUTES = 60;

/** Qatar is UTC+3 all year (no daylight saving) */
const QATAR_OFFSET_MS = 3 * 3600_000;

export interface Hours {
  /** "08:00" */
  from: string;
  to: string;
}

export interface Shift {
  /** The days of the week worked */
  days: DayKey[];
  /** The usual hours: "08:00" */
  from: string;
  to: string;
  /** Other hours on some of those days (a shorter Thursday) */
  hours?: Partial<Record<DayKey, Hours>>;
  /** Hours on a date ("2026-11-20"), worked or not that weekday: they replace the week's */
  dates?: Record<string, Hours>;
}

export interface Member {
  id: string;
  /** service_types.key they're trained for */
  skills: string[];
  shift: Shift;
  /** "2026-11-20" */
  daysOff: string[];
  /** Only active members are given work */
  status?: "active" | "inactive" | "removed";
}

/** A job or a site visit a member is on */
export interface Busy {
  staffId: string;
  start: Date;
  end: Date;
  /** The booking it is (so a booking's own team can be changed) */
  bookingId?: string;
}

/**
 * Work that needs people but has none yet: a request waiting to be accepted (its whole time of day) or a confirmed
 * visit without its team (its exact time). It takes that many people out of what's free when it overlaps.
 */
export interface Hold {
  start: Date;
  end: Date;
  workers: number;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isTime = (v: unknown): v is string => typeof v === "string" && TIME.test(v);
export const isDay = (v: unknown): v is string => typeof v === "string" && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

const hoursValid = (h: Partial<Hours> | null | undefined): h is Hours => Boolean(h && isTime(h.from) && isTime(h.to) && h.from < h.to);

/** A shift that can be worked: at least one day, a start before its end, and so for its other hours and dates */
export const shiftValid = (s: Partial<Shift> | null | undefined): s is Shift =>
  Boolean(
    s &&
      Array.isArray(s.days) &&
      s.days.length > 0 &&
      s.days.every((d) => DAY_KEYS.includes(d)) &&
      hoursValid(s as Hours) &&
      Object.entries(s.hours ?? {}).every(([d, h]) => DAY_KEYS.includes(d as DayKey) && hoursValid(h)) &&
      Object.entries(s.dates ?? {}).every(([d, h]) => isDay(d) && hoursValid(h)),
  );

/**
 * The hours a member works on a day, or null: a day off, else the date's own hours, else the weekday's (its own
 * hours, or the usual ones) when it is a shift day
 */
export function hoursOn(m: Member, day: string): (Hours & { special: boolean }) | null {
  if (m.daysOff.includes(day) || !shiftValid(m.shift)) return null;
  const date = m.shift.dates?.[day];
  if (date) return { ...date, special: true };
  const key = dayKey(day);
  if (!m.shift.days.includes(key)) return null;
  const own = m.shift.hours?.[key];
  return own ? { ...own, special: false } : { from: m.shift.from, to: m.shift.to, special: false };
}

// ---------------------------------------------------------------- Qatar days and times

/** The Qatar day of an instant: "2026-11-20" */
export const qatarDay = (at: Date) => new Date(at.getTime() + QATAR_OFFSET_MS).toISOString().slice(0, 10);
/** The instant of a Qatar day's time ("2026-11-20", "08:00") */
export const qatarTime = (day: string, time: string) => new Date(Date.parse(`${day}T${time}:00Z`) - QATAR_OFFSET_MS);
/** Minutes since midnight, Qatar time */
const qatarMinutes = (at: Date) => {
  const local = new Date(at.getTime() + QATAR_OFFSET_MS);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
};
/** The day of the week of a day: "fri" */
export function dayKey(day: string): DayKey {
  const js = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 Sunday … 6 Saturday
  return (["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const)[js];
}
/** The day `n` days after `day` */
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- one member

/** Works the whole of [start, end): a shift day, not a day off, inside the shift's hours, one Qatar day */
export function onShift(m: Member, start: Date, end: Date) {
  if (!shiftValid(m.shift) || end <= start) return false;
  const day = qatarDay(start);
  if (qatarDay(new Date(end.getTime() - 1)) !== day) return false;
  const hours = hoursOn(m, day);
  if (!hours) return false;
  const from = qatarMinutes(start);
  const to = from + Math.round((end.getTime() - start.getTime()) / 60_000);
  return from >= minutes(hours.from) && to <= minutes(hours.to);
}

/** Trained for every service in the visit */
export const trained = (m: Member, types: string[]) => types.every((t) => m.skills.includes(t));

/** Nothing else within the travel time either side */
export function free(m: Member, busy: Busy[], start: Date, end: Date, travel = TRAVEL_MINUTES) {
  const gap = travel * 60_000;
  return !busy.some((b) => b.staffId === m.id && b.start.getTime() < end.getTime() + gap && b.end.getTime() > start.getTime() - gap);
}

/** The members who can take a visit: active, trained for all of it, on shift and free for all of it */
export function availableMembers(members: Member[], busy: Busy[], visit: { start: Date; end: Date; types: string[] }) {
  return members.filter((m) => (m.status ?? "active") === "active" && trained(m, visit.types) && onShift(m, visit.start, visit.end) && free(m, busy, visit.start, visit.end));
}

// ---------------------------------------------------------------- times of day

export interface VisitNeed {
  /** The services in the visit (service_types.key); none: anyone can take it */
  types: string[];
  /** The visit's length */
  hours: number;
  /** How many team members it takes */
  teamSize: number;
}

export interface WindowAnswer {
  k: WindowKey;
  from: string;
  to: string;
  /** A team can take it */
  ok: boolean;
  /**
   * Why not: the day or the time of day is over (past), the company or Cleany is closed then (closed), not enough
   * people trained for these services work then, even with no other visits (no_team), or they're busy (full)
   */
  reason: "past" | "closed" | "full" | "no_team" | null;
  /** The earliest start a team is free for (ISO), when ok */
  start: string | null;
}

export interface DayInput {
  day: string;
  settings: Pick<BookingSettings, "hours" | "windows" | "leadMinutes">;
  /** Public holidays (service_closed_days) */
  closedDays: string[];
  members: Member[];
  busy: Busy[];
  need: VisitNeed;
  now: Date;
  /** The company's own working hours (none: Cleany's service hours only) */
  workHours?: WorkHours | null;
  /** Work waiting for a team (Hold) */
  holds?: Hold[];
}

/** The day's times of day, each with whether a team can take the visit and the earliest start */
export function dayWindows(input: DayInput): WindowAnswer[] {
  const { day, settings, need, now } = input;
  // Cleany's service hours that day, inside the company's own
  const hours = openHours(settings.hours[dayKey(day)], input.workHours, day);
  const closed = !hours || input.closedDays.includes(day);
  const length = Math.max(15, Math.round(need.hours * 60));
  const earliest = now.getTime() + settings.leadMinutes * 60_000;
  return settings.windows.map((w) => {
    const answer = (ok: boolean, reason: WindowAnswer["reason"], start: Date | null = null): WindowAnswer => ({
      k: w.k,
      from: w.from,
      to: w.to,
      ok,
      reason,
      start: start ? start.toISOString() : null,
    });
    if (closed) return answer(false, "closed");
    // The time of day inside the day's service hours
    const from = Math.max(minutes(w.from), minutes(hours[0]));
    const to = Math.min(minutes(w.to), minutes(hours[1]));
    if (to - from < MIN_WINDOW_MINUTES) return answer(false, "closed");
    const windowEnd = qatarTime(day, hhmm(to)).getTime();
    let first = Math.max(qatarTime(day, hhmm(from)).getTime(), earliest);
    if (windowEnd - first < MIN_WINDOW_MINUTES * 60_000) return answer(false, "past");
    // Starts on the step (08:00, 08:30…), inside the time of day, the whole visit inside the service hours
    const step = STEP_MINUTES * 60_000;
    first = Math.ceil(first / step) * step;
    const lastEnd = qatarTime(day, hours[1]).getTime();
    // Whether enough people trained for the services are on shift at some start, busy or not: if never, it's no_team
    // (the shifts can't make the team then); if so, the team is busy with other visits (full)
    let tried = false;
    let staffed = false;
    for (let t = first; t < windowEnd; t += step) {
      const start = new Date(t);
      const end = new Date(t + length * 60_000);
      if (end.getTime() > lastEnd) break;
      tried = true;
      if (!staffed && availableMembers(input.members, [], { start, end, types: need.types }).length >= need.teamSize) staffed = true;
      const gap = TRAVEL_MINUTES * 60_000;
      const held = (input.holds ?? []).filter((h) => h.start.getTime() < end.getTime() + gap && h.end.getTime() > start.getTime() - gap).reduce((n, h) => n + h.workers, 0);
      if (availableMembers(input.members, input.busy, { start, end, types: need.types }).length >= need.teamSize + held) return answer(true, null, start);
    }
    return answer(false, tried && !staffed ? "no_team" : "full");
  });
}

export interface FreeTime {
  day: string;
  k: WindowKey;
  start: string;
}

/** The next times of day a team can take the visit, from `fromDay` for `days` days (up to `limit`) */
export function nextFreeTimes(input: Omit<DayInput, "day"> & { fromDay: string; days: number; limit?: number }): FreeTime[] {
  const out: FreeTime[] = [];
  const limit = input.limit ?? 4;
  for (let i = 0; i < input.days && out.length < limit; i++) {
    const day = addDays(input.fromDay, i);
    for (const w of dayWindows({ ...input, day })) {
      if (w.ok && w.start) out.push({ day, k: w.k, start: w.start });
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** A member's shift on a day, for the schedule: its hours (special: that date's own), or why there's none */
export function shiftOn(m: Member, day: string): { from: string; to: string; special: boolean } | "off" | "day_off" {
  if (m.daysOff.includes(day)) return "day_off";
  return hoursOn(m, day) ?? "off";
}

// ---------------------------------------------------------------- the company's own working hours

/**
 * A company's working hours (companies.work_hours): each weekday open from–to or closed (null), and dates with
 * other hours or closed (holidays). A weekday that isn't in `week` follows Cleany's service hours.
 */
export interface WorkHours {
  week?: Partial<Record<DayKey, Hours | null>>;
  dates?: Record<string, Hours | null>;
}

/** Working hours that can be saved: real days, real times, each start before its end */
export const workHoursValid = (w: WorkHours | null | undefined): w is WorkHours =>
  Boolean(
    w &&
      Object.entries(w.week ?? {}).every(([d, h]) => DAY_KEYS.includes(d as DayKey) && (h === null || hoursValid(h))) &&
      Object.entries(w.dates ?? {}).every(([d, h]) => isDay(d) && (h === null || hoursValid(h))),
  );

/**
 * The company's hours on a day: the date's own, else the weekday's; null when it's closed, undefined when it has
 * none of its own (then only Cleany's service hours count)
 */
export function companyHoursOn(w: WorkHours | null | undefined, day: string): Hours | null | undefined {
  if (!w) return undefined;
  if (w.dates && day in w.dates) return w.dates[day];
  const key = dayKey(day);
  if (w.week && key in w.week) return w.week[key] ?? null;
  return undefined;
}

/** Cleany's service hours that day inside the company's own: [from, to], or null when either is closed */
export function openHours(service: [string, string] | null | undefined, w: WorkHours | null | undefined, day: string): [string, string] | null {
  if (!service) return null;
  const own = companyHoursOn(w, day);
  if (own === undefined) return service;
  if (own === null) return null;
  const from = own.from > service[0] ? own.from : service[0];
  const to = own.to < service[1] ? own.to : service[1];
  return from < to ? [from, to] : null;
}

/**
 * The profile's simple hours (what customers read: the partner kit's days and one from–to) from the working hours:
 * the days it opens and its earliest opening and latest closing
 */
export function profileHours(w: WorkHours): { days: "sun_thu" | "sat_thu" | "all_week"; from: string; to: string } | null {
  const open = DAY_KEYS.map((d) => [d, w.week?.[d]] as const).filter(([, h]) => h) as Array<[DayKey, Hours]>;
  if (!open.length) return null;
  const has = (d: DayKey) => open.some(([x]) => x === d);
  const days = has("fri") && has("sat") ? "all_week" : has("sat") ? "sat_thu" : "sun_thu";
  return { days, from: open.map(([, h]) => h.from).sort()[0], to: open.map(([, h]) => h.to).sort().at(-1)! };
}
