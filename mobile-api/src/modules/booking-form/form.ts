import { BOOKING_KIT } from "@cleany/rules/kits";
import type { Locale } from "@/config/constants";
import { ok } from "@/lib/response";
import { publicRoute } from "@/middleware/route";

// The booking form, from the same kit as the website's form and the server's checks (@cleany/rules/kits), in the
// request's language: its steps, each family's questions per step (required, optional, or asked only when an earlier
// answer calls for it), the shared questions (customer, location, review), every question's label, placeholder and
// hint, every list of options and the limits. A new category in a family is booked with that family's questions, with
// no app update. The categories and their services themselves: GET /catalog.

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Short names in the kit, as the API writes them */
const RENAME: Record<string, string> = { k: "key", d: "description", sub: "subtitle", ph: "placeholder" };

/** Every { en, ar } pair, and every x_en / x_ar pair, becomes one value in the language; `k` becomes `key` */
function localize(v: Json, locale: Locale): Json {
  if (Array.isArray(v)) return v.map((x) => localize(x, locale));
  if (!v || typeof v !== "object") return v;
  const out: Record<string, Json> = {};
  const pick = (en: Json, ar: Json) => (locale === "ar" && typeof ar === "string" && ar ? ar : en);
  for (const [key, value] of Object.entries(v)) {
    if (key === "ar" || /_ar$/.test(key) || /^ar_/.test(key)) continue;
    if (key === "en") out[out.name === undefined && !("title" in out) ? "name" : "label"] = pick(value, v.ar);
    else if (/_en$/.test(key)) {
      const base = key.slice(0, -3);
      out[RENAME[base] ?? base] = pick(value, v[`${base}_ar`]);
    } else if (/^en_/.test(key)) {
      const suffix = key.slice(3);
      out[`name_${suffix}`] = pick(value, v[`ar_${suffix}`]);
    } else out[RENAME[key] ?? key] = localize(value, locale);
  }
  return out;
}

/** A step's questions: 1 required, 0 optional, a word: asked (and required) only when that condition holds */
const rules = (step: Record<string, number | string>) =>
  Object.entries(step).map(([key, rule]) => ({ key, required: rule !== 0, when: typeof rule === "string" ? rule : null }));

export function bookingForm(locale: Locale) {
  const kit = BOOKING_KIT as unknown as Record<string, Json> & {
    form: Record<string, Record<string, Record<string, number | string>>>;
    common: Record<string, Record<string, number | string>>;
    families: Record<string, { en: string; ar: string; pricing: string }>;
  };
  return {
    version: kit.version,
    /** The steps, in order: customer, service, property, schedule, extras, review */
    steps: localize(kit.steps, locale),
    families: Object.entries(kit.families).map(([key, f]) => ({ key, name: locale === "ar" ? f.ar : f.en, pricing: f.pricing })),
    /** Each family's questions per step (a category asks its family's) */
    form: Object.fromEntries(Object.entries(kit.form).map(([family, steps]) => [family, Object.fromEntries(Object.entries(steps).map(([step, f]) => [step, rules(f)]))])),
    /** The questions every booking asks: the customer, the location, the review step */
    common: Object.fromEntries(Object.entries(kit.common).map(([step, f]) => [step, rules(f)])),
    /** When a question with `when` is asked */
    conditions: {
      scheduled: { field: "booking_type", in: ["scheduled"] },
      business: { field: "customer_type", in: ["business"] },
      home: { field: "property_type", in: ["apartment", "villa"] },
      size: { field: "property_type", in: ["office", "commercial", "other"] },
    },
    /** Each question's label, placeholder, hint and unit */
    fields: localize(kit.fields, locale),
    /** Every list of options: [{ key, name, subtitle? }] */
    options: localize(kit.options, locale),
    /** Files (photos and videos), sizes in MB, the description's and instructions' characters */
    limits: kit.limits,
    /** The estimate's and the confirmation's sentences ({h}, {n}, {rate} filled in by the app) */
    text: localize(kit.text, locale),
  };
}

// GET /api/v1/booking/form (no sign-in) -> { version, steps, families, form, common, conditions, fields, options, limits, text }
export const bookingFormRoute = publicRoute(async ({ locale }) => ok(bookingForm(locale)), { empty: null });
