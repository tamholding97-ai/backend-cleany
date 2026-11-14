import assert from "node:assert/strict";
import { test } from "node:test";
import { BOOKING_DEFAULTS } from "../src/settings";
import { addDays, availableMembers, dayKey, dayWindows, free, nextFreeTimes, onShift, qatarDay, qatarTime, shiftOn, shiftValid, type Member } from "../src/team";

// 2026-11-22 is a Sunday; 2026-11-27 a Friday (service hours from 13:00)
const SUN = "2026-11-22";
const FRI = "2026-11-27";
const maria: Member = { id: "m", skills: ["res_regular", "deep_home"], shift: { days: ["sat", "sun", "mon", "tue", "wed", "thu"], from: "08:00", to: "17:00" }, daysOff: [] };
const joy: Member = { id: "j", skills: ["res_regular"], shift: { days: ["sun", "mon", "tue", "wed", "thu", "fri"], from: "12:00", to: "20:00" }, daysOff: [] };
const at = (day: string, time: string) => qatarTime(day, time);
const settings = { hours: BOOKING_DEFAULTS.hours, windows: BOOKING_DEFAULTS.windows, leadMinutes: 120 };
const earlyMorning = at(SUN, "05:00");

test("Qatar days and times", () => {
  assert.equal(at(SUN, "08:00").toISOString(), "2026-11-22T05:00:00.000Z");
  assert.equal(qatarDay(new Date("2026-11-22T22:30:00Z")), "2026-11-23", "after 21:00 UTC it's the next day in Qatar");
  assert.equal(dayKey(SUN), "sun");
  assert.equal(dayKey(FRI), "fri");
  assert.equal(addDays("2026-11-30", 1), "2026-12-01");
});

test("a shift: days, hours, days off", () => {
  assert.equal(shiftValid(maria.shift), true);
  assert.equal(shiftValid({ days: [], from: "08:00", to: "17:00" }), false);
  assert.equal(shiftValid({ days: ["sun"], from: "17:00", to: "08:00" }), false);
  assert.equal(onShift(maria, at(SUN, "08:00"), at(SUN, "12:00")), true);
  assert.equal(onShift(maria, at(SUN, "15:00"), at(SUN, "17:30")), false, "runs past the shift");
  assert.equal(onShift(maria, at(FRI, "13:00"), at(FRI, "15:00")), false, "not a shift day");
  assert.equal(onShift({ ...maria, daysOff: [SUN] }, at(SUN, "08:00"), at(SUN, "10:00")), false, "a day off");
  assert.deepEqual(shiftOn(maria, SUN), { from: "08:00", to: "17:00", special: false });
  assert.equal(shiftOn(maria, FRI), "off");
  assert.equal(shiftOn({ ...maria, daysOff: [SUN] }, SUN), "day_off");
});

test("free: other jobs and 30 minutes of travel either side", () => {
  const busy = [{ staffId: "m", start: at(SUN, "10:00"), end: at(SUN, "12:00") }];
  assert.equal(free(maria, busy, at(SUN, "08:00"), at(SUN, "09:30")), true, "ends 30 minutes before");
  assert.equal(free(maria, busy, at(SUN, "08:00"), at(SUN, "09:45")), false);
  assert.equal(free(maria, busy, at(SUN, "12:30"), at(SUN, "14:00")), true);
  assert.equal(free(maria, busy, at(SUN, "12:15"), at(SUN, "14:00")), false);
  assert.equal(free(joy, busy, at(SUN, "10:00"), at(SUN, "12:00")), true, "someone else's job");
});

test("who can take a visit: trained for every service, active, on shift, free", () => {
  const visit = { start: at(SUN, "13:00"), end: at(SUN, "15:00"), types: ["res_regular", "deep_home"] };
  assert.deepEqual(availableMembers([maria, joy], [], visit).map((m) => m.id), ["m"], "only Maria is trained for both");
  assert.deepEqual(availableMembers([maria, joy], [], { ...visit, types: ["res_regular"] }).map((m) => m.id), ["m", "j"]);
  assert.deepEqual(availableMembers([{ ...maria, status: "inactive" }, joy], [], { ...visit, types: ["res_regular"] }).map((m) => m.id), ["j"]);
});

test("times of day: past, closed, full, and the earliest start", () => {
  const need = { types: ["res_regular"], hours: 2, teamSize: 1 };
  const day = (over: Partial<Parameters<typeof dayWindows>[0]> = {}) =>
    Object.fromEntries(dayWindows({ day: SUN, settings, closedDays: [], members: [maria, joy], busy: [], need, now: earlyMorning, ...over }).map((w) => [w.k, w]));

  const open = day();
  assert.equal(open.morning.ok, true);
  assert.equal(open.morning.start, at(SUN, "08:00").toISOString());
  assert.equal(open.evening.ok, true, "Joy works until 20:00");
  assert.equal(open.evening.start, at(SUN, "16:00").toISOString());

  // At 10:45 with 2 hours' notice: the morning is over, the afternoon starts at 13:00 (on the half hour)
  const late = day({ now: at(SUN, "10:45") });
  assert.equal(late.morning.reason, "past");
  assert.equal(late.afternoon.start, at(SUN, "13:00").toISOString());

  // A 4-hour visit in the evening doesn't fit before 20:00
  assert.equal(day({ need: { ...need, hours: 4.5 } }).evening.reason, "full");
  // Two people for the evening: only Joy works then (the shifts can't make the team: no_team)
  assert.equal(day({ need: { ...need, teamSize: 2 } }).evening.reason, "no_team");
  assert.equal(day({ need: { ...need, teamSize: 2 } }).afternoon.ok, true);
  // Busy all morning
  const busy = [{ staffId: "m", start: at(SUN, "08:00"), end: at(SUN, "12:00") }];
  assert.equal(day({ busy, members: [maria] }).morning.reason, "full");
  // A public holiday
  assert.equal(day({ closedDays: [SUN] }).afternoon.reason, "closed");
  // Nobody trained for it works in the morning: no_team, not full (Joy alone, who starts later)
  assert.equal(day({ members: [joy] }).morning.reason, "no_team");
  // Not enough of them on shift for the team size: no_team too; enough, but busy: full
  assert.equal(day({ members: [maria], need: { types: ["res_regular"], hours: 2, teamSize: 2 } }).morning.reason, "no_team");
});

test("Fridays start at 13:00: no morning, the afternoon from 13:00", () => {
  const w = Object.fromEntries(dayWindows({ day: FRI, settings, closedDays: [], members: [joy], busy: [], need: { types: [], hours: 2, teamSize: 1 }, now: earlyMorning }).map((x) => [x.k, x]));
  assert.equal(w.morning.reason, "closed");
  assert.equal(w.afternoon.start, at(FRI, "13:00").toISOString());
});

test("the next free times: up to four, in order", () => {
  const next = nextFreeTimes({ fromDay: SUN, days: 7, settings, closedDays: [], members: [maria], busy: [], need: { types: ["deep_home"], hours: 3, teamSize: 1 }, now: earlyMorning });
  assert.equal(next.length, 4);
  assert.deepEqual(next.slice(0, 3).map((x) => [x.day, x.k]), [
    [SUN, "morning"],
    [SUN, "afternoon"],
    [addDays(SUN, 1), "morning"],
  ]);
  assert.deepEqual(nextFreeTimes({ fromDay: SUN, days: 7, settings, closedDays: [], members: [joy], busy: [], need: { types: ["deep_home"], hours: 2, teamSize: 1 }, now: earlyMorning }), [], "nobody trained");
});

test("other hours on some weekdays, and a date's own hours", () => {
  const MON = addDays(SUN, 1);
  const lina: Member = {
    id: "l",
    skills: ["res_regular"],
    // Sun–Thu 08:00–17:00, Mondays 12:00–16:00; one Friday 09:00–13:00; a Sunday 14:00–18:00
    shift: { days: ["sun", "mon", "tue", "wed", "thu"], from: "08:00", to: "17:00", hours: { mon: { from: "12:00", to: "16:00" } }, dates: { [FRI]: { from: "09:00", to: "13:00" }, [SUN]: { from: "14:00", to: "18:00" } } },
    daysOff: [],
  };
  assert.deepEqual(shiftOn(lina, MON), { from: "12:00", to: "16:00", special: false });
  assert.deepEqual(shiftOn(lina, FRI), { from: "09:00", to: "13:00", special: true }, "works a Friday that date");
  assert.deepEqual(shiftOn(lina, SUN), { from: "14:00", to: "18:00", special: true }, "the date replaces the week's hours");
  assert.equal(onShift(lina, at(MON, "09:00"), at(MON, "11:00")), false);
  assert.equal(onShift(lina, at(MON, "12:00"), at(MON, "16:00")), true);
  assert.equal(onShift(lina, at(SUN, "08:00"), at(SUN, "10:00")), false);
  assert.equal(onShift({ ...lina, daysOff: [FRI] }, at(FRI, "09:00"), at(FRI, "11:00")), false, "a day off still wins");
  assert.equal(shiftValid({ ...lina.shift, hours: { mon: { from: "16:00", to: "12:00" } } }), false);
  assert.equal(shiftValid({ ...lina.shift, dates: { "2026-13-40": { from: "09:00", to: "12:00" } } }), false);
});

test("the company's own working hours, inside Cleany's service hours", async () => {
  const { companyHoursOn, openHours, profileHours, workHoursValid } = await import("../src/team");
  const MON = addDays(SUN, 1);
  const THU = addDays(SUN, 4);
  const w = { week: { sun: { from: "09:00", to: "18:00" }, thu: { from: "08:00", to: "14:00" }, fri: null }, dates: { [MON]: null, [FRI]: { from: "14:00", to: "22:00" } } };
  assert.equal(workHoursValid(w), true);
  assert.equal(workHoursValid({ week: { sun: { from: "18:00", to: "09:00" } } }), false);
  assert.deepEqual(companyHoursOn(w, THU), { from: "08:00", to: "14:00" });
  assert.equal(companyHoursOn(w, MON), null, "a closed date");
  assert.equal(companyHoursOn(w, addDays(SUN, 2)), undefined, "Tuesday: none of its own");
  assert.deepEqual(openHours(["08:00", "20:00"], w, SUN), ["09:00", "18:00"]);
  assert.deepEqual(openHours(["13:00", "20:00"], w, FRI), ["14:00", "20:00"], "open that Friday, until Cleany's 20:00");
  assert.equal(openHours(["08:00", "20:00"], w, MON), null);
  assert.deepEqual(openHours(["08:00", "20:00"], null, MON), ["08:00", "20:00"]);
  assert.deepEqual(profileHours(w), { days: "sun_thu", from: "08:00", to: "18:00" });

  // The times of day follow: closed on the closed date, the morning starts at 09:00 on Sundays
  const sunday = Object.fromEntries(dayWindows({ day: SUN, settings, closedDays: [], members: [maria, joy], busy: [], need: { types: [], hours: 2, teamSize: 1 }, now: earlyMorning, workHours: w }).map((x) => [x.k, x]));
  assert.equal(sunday.morning.start, at(SUN, "09:00").toISOString());
  assert.equal(sunday.evening.start, at(SUN, "16:00").toISOString(), "a 2-hour visit ends at 18:00, when it closes");
  const long = Object.fromEntries(dayWindows({ day: SUN, settings, closedDays: [], members: [maria, joy], busy: [], need: { types: [], hours: 3, teamSize: 1 }, now: earlyMorning, workHours: w }).map((x) => [x.k, x]));
  assert.equal(long.evening.reason, "full", "3 hours from 16:00 would end after 18:00");
  const monday = dayWindows({ day: MON, settings, closedDays: [], members: [maria, joy], busy: [], need: { types: [], hours: 2, teamSize: 1 }, now: earlyMorning, workHours: w });
  assert.ok(monday.every((x) => x.reason === "closed"));
});

test("work waiting for a team takes people out of what's free", () => {
  const need = { types: ["res_regular"], hours: 2, teamSize: 1 };
  // The afternoon: Maria and Joy both work
  const afternoon = (holds: Array<{ start: Date; end: Date; workers: number }>) =>
    dayWindows({ day: SUN, settings, closedDays: [], members: [maria, joy], busy: [], need, now: earlyMorning, holds })[1];
  assert.equal(afternoon([]).ok, true);
  assert.equal(afternoon([{ start: at(SUN, "12:00"), end: at(SUN, "17:00"), workers: 1 }]).ok, true, "one of two is held");
  assert.equal(afternoon([{ start: at(SUN, "12:00"), end: at(SUN, "17:00"), workers: 2 }]).reason, "full");
});
