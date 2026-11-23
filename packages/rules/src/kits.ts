import bookingKitJson from "./booking-kit.json";
import partnerKitJson from "./partner-kit.json";

// The two kits the whole platform shares, taken from the Cleany app prototype v1.8 (which copied them from
// the earlier cleany.qa site's api/booking-kit.json and api/partner-kit.json):
//  - the booking kit: the six-step booking form's steps, the service families and their 11 categories with
//    their types and estimate rates, the questions per family, the options (areas, times of day, payment…),
//    the estimate's settings, service hours, limits, statuses and texts;
//  - the partner kit: the partner program's stages and statuses, the categories a company applies for, the
//    application's lists (company types, cities, areas, employees, days, emergency, documents), the default
//    agreement terms and the agreement's text.
// What Cleany's team edits (names, rates, minimum hours, on/off, order) lives in the database
// (service_categories, service_types, service_areas, platform_settings), seeded from here; the kit keeps the
// form's structure: its questions, options and rules.

export type Lang = "en" | "ar";
export interface Bilingual {
  en: string;
  ar: string;
}

export type Family = "cleaning" | "maintenance" | "repair" | "facility" | "other";
export type Pricing = "estimate" | "quote";

export interface EstimateRule {
  /** QAR per worker-hour */
  rate: number;
  /** the type's minimum hours */
  min_h: number;
  /** worker-hours: base + per room + per bathroom, or the size ÷ m² per worker-hour (the larger) */
  base: number;
  room: number;
  bath: number;
  sqm: number;
}

export interface KitType {
  k: string;
  en: string;
  ar: string;
  /** Only types Cleany can estimate have it; the others are priced by quotation */
  est?: EstimateRule;
}

export interface KitCategory {
  k: string;
  en: string;
  ar: string;
  family: Family;
  icon: string;
  d_en: string;
  d_ar: string;
  types: KitType[];
}

export interface KitOption {
  k: string;
  en: string;
  ar: string;
  [extra: string]: unknown;
}

export interface BookingKit {
  version: number;
  note: string;
  steps: Array<{ k: string; en: string; ar: string }>;
  families: Record<Family, { en: string; ar: string; pricing: Pricing }>;
  categories: KitCategory[];
  form: Record<string, unknown>;
  common: Record<string, unknown>;
  fields: Record<string, unknown>;
  options: Record<string, KitOption[]>;
  estimate: {
    materials_per_hour: number;
    vat_rate: number;
    round_to: number;
    max_visit_hours: number;
    max_types: number;
    /** [up to worker-hours, team size] */
    auto_workers: Array<[number, number]>;
    how_en: string;
    how_ar: string;
  };
  hours: { days: Record<string, [string, string]>; lead_minutes: number; days_ahead: number };
  limits: Record<string, unknown>;
  statuses: Record<string, { en: string; ar: string; tone: string; step: number; info_en: string; info_ar: string }>;
  stages: unknown;
  emails: unknown;
  text: unknown;
}

export interface PartnerKit {
  version: number;
  stages: Array<{ n: number; en: string; ar: string }>;
  statuses: Record<string, { stage: number; tone: string; en: string; ar: string; info_en: string; info_ar: string }>;
  categories: KitOption[];
  company_types: KitOption[];
  cities: KitOption[];
  areas: KitOption[];
  employees: KitOption[];
  days: KitOption[];
  emergency: KitOption[];
  doc_kinds: Array<KitOption & { required: boolean; multiple: boolean }>;
  upload: { max_mb: number; max_files: number; types: string[] };
  terms_default: { commission_pct: number; payment_days: number; notice_days: number; term_months: number };
  team: { email: string; phone: string };
  cleany_party: Bilingual;
  contract: { version: number; title: Bilingual; parties: Bilingual; clauses: unknown[]; sign_note: unknown; shop_purpose: { h: Bilingual; p: Bilingual } };
  /** Cleany Mart step 6: the annex a company that runs a shop signs with its agreement (`draft`: its wording waits for Cleany's approval) */
  mart_annex: { version: number; draft: boolean; title: Bilingual; intro: Bilingual; clauses: Array<{ h: Bilingual; p: Bilingual }> };
}

export const BOOKING_KIT = bookingKitJson as unknown as BookingKit;
export const PARTNER_KIT = partnerKitJson as unknown as PartnerKit;

/** A category of the booking form by its key (residential_cleaning…) */
export const kitCategory = (key: string) => BOOKING_KIT.categories.find((c) => c.k === key) ?? null;

/** A service type by its key (res_regular…), with its category */
export function kitType(key: string) {
  for (const category of BOOKING_KIT.categories) {
    const type = category.types.find((t) => t.k === key);
    if (type) return { category, type };
  }
  return null;
}

/** How a type is priced: an estimate when it has estimate rules and its family is estimated, else a quotation */
export function typePricing(category: KitCategory, type: KitType): Pricing {
  return BOOKING_KIT.families[category.family].pricing === "estimate" && type.est ? "estimate" : "quote";
}

/** The service areas customers and companies pick from */
export const SERVICE_AREAS = BOOKING_KIT.options.areas ?? [];

/** The text of a bilingual value in one language (Arabic falls back to English when empty) */
export const say = (value: { en: string; ar?: string | null }, lang: Lang) => (lang === "ar" && value.ar ? value.ar : value.en);
