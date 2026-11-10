import type { DiscountSettings, EstimateRules } from "./pricing";

// The platform settings the three APIs read (platform_settings rows, JSON), with the prototype's values as
// defaults: a missing or broken value never stops a page or a price from working.

export type DayKey = "sat" | "sun" | "mon" | "tue" | "wed" | "thu" | "fri";
export const DAY_KEYS: DayKey[] = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];
export const WINDOW_KEYS = ["morning", "afternoon", "evening"] as const;
export type WindowKey = (typeof WINDOW_KEYS)[number];

/** The booking form and the visits (platform_settings › booking) */
export interface BookingSettings {
  /** Service hours per day: [from, to] ("08:00"), or null when closed that day */
  hours: Record<DayKey, [string, string] | null>;
  /** The times of day the customer picks from */
  windows: Array<{ k: WindowKey; from: string; to: string }>;
  /** The earliest booking: this many minutes from now */
  leadMinutes: number;
  /** Bookings up to this many days ahead */
  daysAhead: number;
  /** Up to this many services of one category in a visit */
  maxTypes: number;
  /** Each service 1 to this many hours */
  maxTypeHours: number;
  /** Longer visits are priced by quotation */
  maxVisitHours: number;
  /** Hours are rounded up to this */
  roundTo: number;
  /** VAT in percent */
  vatRate: number;
  /** [up to this many worker-hours, team size] */
  autoWorkers: Array<[number, number]>;
  /** A new company's price for cleaning materials, per worker-hour */
  materialsPerHour: number;
  /** Everything else the setting holds (quotation, cancellation and reminder values…), kept as it is */
  other: Record<string, unknown>;
}

export const BOOKING_DEFAULTS: BookingSettings = {
  hours: { sat: ["08:00", "20:00"], sun: ["08:00", "20:00"], mon: ["08:00", "20:00"], tue: ["08:00", "20:00"], wed: ["08:00", "20:00"], thu: ["08:00", "20:00"], fri: ["13:00", "20:00"] },
  windows: [
    { k: "morning", from: "08:00", to: "12:00" },
    { k: "afternoon", from: "12:00", to: "16:00" },
    { k: "evening", from: "16:00", to: "20:00" },
  ],
  leadMinutes: 120,
  daysAhead: 30,
  maxTypes: 4,
  maxTypeHours: 8,
  maxVisitHours: 10,
  roundTo: 0.5,
  vatRate: 0,
  autoWorkers: [[4, 1], [10, 2], [18, 3], [28, 4], [9999, 5]],
  materialsPerHour: 10,
  other: {},
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const isTime = (v: unknown): v is string => typeof v === "string" && TIME.test(v);
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const KNOWN = ["hours", "windows", "lead_minutes", "days_ahead", "max_types", "max_type_hours", "max_visit_hours", "round_to", "vat_rate", "auto_workers", "materials_per_hour"];

/** platform_settings › booking, as typed values (defaults where missing) */
export function readBooking(value: unknown): BookingSettings {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const rawHours = (v.hours && typeof v.hours === "object" ? v.hours : {}) as Record<string, unknown>;
  const hours = Object.fromEntries(
    DAY_KEYS.map((d) => {
      const h = rawHours[d];
      if (h === null) return [d, null];
      return [d, Array.isArray(h) && isTime(h[0]) && isTime(h[1]) ? [h[0], h[1]] : BOOKING_DEFAULTS.hours[d]];
    }),
  ) as BookingSettings["hours"];
  const rawWindows = Array.isArray(v.windows) ? (v.windows as Array<Record<string, unknown>>) : [];
  const windows = BOOKING_DEFAULTS.windows.map((d) => {
    const w = rawWindows.find((x) => x && x.k === d.k);
    return w && isTime(w.from) && isTime(w.to) ? { k: d.k, from: w.from, to: w.to } : d;
  });
  const autoWorkers = Array.isArray(v.auto_workers) && v.auto_workers.every((r) => Array.isArray(r) && r.length === 2 && r.every((n) => typeof n === "number"))
    ? (v.auto_workers as Array<[number, number]>)
    : BOOKING_DEFAULTS.autoWorkers;
  return {
    hours,
    windows,
    leadMinutes: num(v.lead_minutes, BOOKING_DEFAULTS.leadMinutes),
    daysAhead: num(v.days_ahead, BOOKING_DEFAULTS.daysAhead),
    maxTypes: num(v.max_types, BOOKING_DEFAULTS.maxTypes),
    maxTypeHours: num(v.max_type_hours, BOOKING_DEFAULTS.maxTypeHours),
    maxVisitHours: num(v.max_visit_hours, BOOKING_DEFAULTS.maxVisitHours),
    roundTo: num(v.round_to, BOOKING_DEFAULTS.roundTo),
    vatRate: num(v.vat_rate, BOOKING_DEFAULTS.vatRate),
    autoWorkers,
    materialsPerHour: num(v.materials_per_hour, BOOKING_DEFAULTS.materialsPerHour),
    other: Object.fromEntries(Object.entries(v).filter(([k]) => !KNOWN.includes(k))),
  };
}

/** Back to the stored shape (snake_case keys), keeping the values this file doesn't know */
export function writeBooking(b: BookingSettings) {
  return {
    ...b.other,
    hours: b.hours,
    windows: b.windows,
    lead_minutes: b.leadMinutes,
    days_ahead: b.daysAhead,
    max_types: b.maxTypes,
    max_type_hours: b.maxTypeHours,
    max_visit_hours: b.maxVisitHours,
    round_to: b.roundTo,
    vat_rate: b.vatRate,
    auto_workers: b.autoWorkers,
    materials_per_hour: b.materialsPerHour,
  };
}

/** What the price calculator needs from the booking settings */
export const estimateRules = (b: BookingSettings): EstimateRules => ({ roundTo: b.roundTo, maxVisitHours: b.maxVisitHours, autoWorkers: b.autoWorkers, vatRate: b.vatRate });

export const DISCOUNT_DEFAULTS: DiscountSettings = {
  firstBooking: { enabled: true, pct: 15 },
  morning: { enabled: true, pct: 10, days: ["sun", "mon", "tue", "wed"], window: "morning" },
};

/** platform_settings › discounts, as typed values (defaults where missing) */
export function readDiscounts(value: unknown): DiscountSettings {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, Record<string, unknown> | undefined>;
  const f = v.first_booking ?? {};
  const m = v.morning ?? {};
  return {
    firstBooking: { enabled: f.enabled !== false, pct: num(f.pct, DISCOUNT_DEFAULTS.firstBooking.pct) },
    morning: {
      enabled: m.enabled !== false,
      pct: num(m.pct, DISCOUNT_DEFAULTS.morning.pct),
      days: Array.isArray(m.days) ? (m.days as unknown[]).filter((d): d is string => typeof d === "string" && (DAY_KEYS as string[]).includes(d)) : DISCOUNT_DEFAULTS.morning.days,
      window: typeof m.window === "string" && (WINDOW_KEYS as readonly string[]).includes(m.window) ? m.window : "morning",
    },
  };
}

export const writeDiscounts = (d: DiscountSettings) => ({
  first_booking: { enabled: d.firstBooking.enabled, pct: d.firstBooking.pct },
  morning: { enabled: d.morning.enabled, pct: d.morning.pct, days: d.morning.days, window: d.morning.window },
});
