import { PRICE_TYPES, type PriceType } from "./pricing";

// The catalogue and who shows where. Cleany's team keeps one catalogue: the categories and their services
// (catalogue "types"), with how long each job takes. Each company, Cleany included (company no. 1), picks the
// services it offers and sets its own prices (company_services).

/** A company's service waits for Cleany's approval when it is new or its name, description or photo changed */
export const SERVICE_REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;
export type ServiceReviewStatus = (typeof SERVICE_REVIEW_STATUSES)[number];

/** What a company can change on a service without Cleany's approval (they go live at once) */
export const LIVE_SERVICE_FIELDS = ["priceType", "price", "minHours", "isActive", "sortOrder"] as const;
/** What waits for Cleany's approval on a service that is already live */
export const REVIEWED_SERVICE_FIELDS = ["nameEn", "nameAr", "descriptionEn", "descriptionAr"] as const;

/**
 * A company's category is open while its wallet for that category holds money: its services show in the app
 * and can be switched on in its Services & prices. Cleany's own categories need no wallet.
 */
export const categoryOpen = (c: { companyKind: string; categoryBalance: number }) => c.companyKind === "cleany" || c.categoryBalance > 0;

/**
 * A service shows to customers when the catalogue has its category and type on, the company offers it
 * (approved by Cleany, switched on), the category is open for the company, and the company itself shows
 * (Cleany always; a partner: an active partner with an active account).
 */
export function serviceShows(s: {
  categoryActive: boolean;
  typeActive: boolean;
  reviewStatus: ServiceReviewStatus;
  isActive: boolean;
  companyKind: string;
  partnerStatus: string;
  accountStatus: string;
  categoryBalance: number;
}) {
  const company = s.companyKind === "cleany" || (s.partnerStatus === "active" && s.accountStatus === "active");
  return s.categoryActive && s.typeActive && s.reviewStatus === "approved" && s.isActive && company && categoryOpen(s);
}

/**
 * serviceShows in SQL, for queries over many services: add SERVICE_JOINS to a query FROM company_services s,
 * and SERVICE_SHOWS to its WHERE. Aliases: s (the service), co (its company), t (its catalogue type),
 * c (its category), w (the company's wallet for the category; none yet counts as empty). In a subquery they
 * hide the outer query's tables of the same names: refer to the outer query by other aliases.
 */
export const SERVICE_JOINS = `JOIN companies co ON co.id = s.company_id
  JOIN service_types t ON t.key = s.type_key
  JOIN service_categories c ON c.key = s.category_key
  LEFT JOIN company_wallets w ON w.company_id = s.company_id AND w.category_key = s.category_key`;
export const SERVICE_SHOWS = `(s.deleted_at IS NULL AND s.is_active AND s.review_status = 'approved' AND t.is_active AND c.is_active
  AND co.deleted_at IS NULL
  AND (co.kind = 'cleany' OR (co.partner_status = 'active' AND co.account_status = 'active' AND COALESCE(w.balance, 0) > 0)))`;

/**
 * A service waits for Cleany's team (Partners -> Services to review): new, turned down and changed again, a new
 * name or description on a live one, or a new photo (an attachment company_service / photo_pending). For a query
 * FROM company_services s.
 */
export const SERVICE_WAITING = `(s.review_status = 'pending' OR s.pending_changes IS NOT NULL
  OR EXISTS (SELECT 1 FROM attachments pa WHERE pa.owner_type = 'company_service' AND pa.owner_id = s.id AND pa.purpose = 'photo_pending' AND pa.status = 'active'))`;

// ---------------------------------------------------------------- a service's name and description

export interface ServiceText {
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
}

/**
 * A company changed the name or description of a live service: what now waits for Cleany's approval. The
 * change joins what was already waiting; a field back to its live value no longer waits. null: nothing waits.
 */
export function pendingText(live: ServiceText, waiting: Partial<ServiceText> | null, change: Partial<ServiceText>): Partial<ServiceText> | null {
  const next: Partial<ServiceText> = { ...(waiting ?? {}), ...change };
  const out: Partial<ServiceText> = {};
  for (const k of REVIEWED_SERVICE_FIELDS) {
    const value = next[k];
    if (value !== undefined && value !== live[k]) out[k] = value;
  }
  return Object.keys(out).length ? out : null;
}

// ---------------------------------------------------------------- a company's price for a service

export interface PriceInput {
  priceType: PriceType;
  price?: number | null;
  minHours?: number | null;
}

/** Why a price can't be saved (the APIs answer these codes) */
export type PriceProblem = "PRICE_TYPE_NOT_AVAILABLE" | "PRICE_REQUIRED" | "PRICE_RANGE" | "MIN_HOURS_RANGE";

/**
 * The ways a company can price a catalogue service. The booking form estimates only the catalogue's estimated
 * services (cleaning, with a time model): those can be hourly or fixed too. The others always go to a
 * quotation, so a company shows a starting price ("from QAR 150") or none.
 */
export const priceTypesFor = (pricing: "estimate" | "quote"): readonly PriceType[] => (pricing === "estimate" ? PRICE_TYPES : ["from", "quote"]);

/** Whole cents (37.55 is, 37.555 isn't), safe from floating point (37.55 × 100 = 3754.9999…) */
export const wholeCents = (value: number) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

/**
 * A company's price for one of its services, cleaned up: hourly / fixed / from need a price (QAR 1–100,000);
 * quote has none. Minimum hours (0.5–12, in quarter hours) only for hourly and fixed prices, where the
 * booking form estimates the visit; empty means the catalogue's own minimum.
 */
export function cleanPrice(
  input: PriceInput,
  /** The catalogue service's pricing (estimate / quote); left out, any price type */
  pricing?: "estimate" | "quote",
): { ok: true; value: { priceType: PriceType; price: number | null; minHours: number | null } } | { ok: false; problem: PriceProblem } {
  if (pricing && !priceTypesFor(pricing).includes(input.priceType)) return { ok: false, problem: "PRICE_TYPE_NOT_AVAILABLE" };
  if (input.priceType === "quote") return { ok: true, value: { priceType: "quote", price: null, minHours: null } };
  const price = input.price === undefined || input.price === null ? null : Number(input.price);
  if (price === null || !Number.isFinite(price)) return { ok: false, problem: "PRICE_REQUIRED" };
  if (price < 1 || price > 100_000 || !wholeCents(price)) return { ok: false, problem: "PRICE_RANGE" };
  const timed = input.priceType === "hourly" || input.priceType === "fixed";
  const minHours = timed && input.minHours !== undefined && input.minHours !== null ? Number(input.minHours) : null;
  if (minHours !== null && (!(minHours >= 0.5 && minHours <= 12) || Math.round(minHours * 4) !== minHours * 4)) return { ok: false, problem: "MIN_HOURS_RANGE" };
  return { ok: true, value: { priceType: input.priceType, price, minHours } };
}
