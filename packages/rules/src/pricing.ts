import { round2 } from "./money";

// The price calculator, the same for the dashboard's preview, the App API (the customer app and the website's
// booking form) and, later, the order engine. Ported rule for rule from the Cleany app prototype v1.8
// (`P.estimate` in its booking form and `Ve` in its server engine), with one change: prices are each
// company's own (Cleany is company no. 1), not one price list in the kit.
//
//  - Worker-hours per service = the larger of base + per room + per bathroom and the size ÷ m² per worker-hour
//    (the catalogue's time model, the same for every company); 0 → the service's minimum hours.
//  - The team size comes from the total worker-hours (the auto-workers table), unless the customer picks 1–5.
//  - Hours per service = worker-hours ÷ team, rounded up to half hours, at least 1; or the customer's own 1–8.
//    The visit's minimum (the largest minimum of its services) is made up on the service that sets it.
//  - Each service: hours × team × the company's price per worker-hour, or the company's fixed price.
//  - Cleaning materials: the company's price per worker-hour, unless the customer brings them.
//  - VAT (a percentage, 0 for now). Then one discount on the services (never on materials): the largest of
//    first booking, the morning time of day on its days, and the company's own offer on the services it names.
//  - Only cleaning is estimated. Other families, services the company prices by quotation or "from" a price,
//    and visits over the longest visit are priced by quotation instead (`quote` says why).

/** How long a catalogue service takes. The same for every company, so their prices compare. */
export interface TimeModel {
  /** worker-hours for any visit */
  base: number;
  /** + worker-hours per room */
  room: number;
  /** + worker-hours per bathroom */
  bath: number;
  /** or the size ÷ this many m² per worker-hour, when larger (0: size doesn't count) */
  sqm: number;
  /** the service's minimum hours */
  minHours: number;
}

/**
 * How a company prices one of its services: hourly (QAR per worker-hour, estimated by the form) · fixed (one
 * price for the visit) · from (a starting price shown on its page; the request is priced by quotation) ·
 * quote (free inspection, then a quotation).
 */
export const PRICE_TYPES = ["hourly", "fixed", "from", "quote"] as const;
export type PriceType = (typeof PRICE_TYPES)[number];

export interface CompanyPrice {
  priceType: PriceType;
  price: number | null;
  /** The company's own minimum hours for the service, instead of the catalogue's */
  minHours?: number | null;
}

/** The platform's estimate settings (platform_settings › booking) */
export interface EstimateRules {
  /** hours are rounded up to this (0.5) */
  roundTo: number;
  /** longer visits are priced by quotation (10) */
  maxVisitHours: number;
  /** [up to this many worker-hours, team size] in order; more than the last → 5 */
  autoWorkers: Array<[number, number]>;
  /** VAT in percent (0) */
  vatRate: number;
}

export interface EstimateRequest {
  /** The category's family: only cleaning is estimated */
  family: string;
  /** The services (catalogue type keys) the customer chose, in order */
  types: string[];
  /** Each type's time model, or null for a type the catalogue prices by quotation */
  models: Record<string, TimeModel | null | undefined>;
  /** The company's prices, by type */
  prices: Record<string, CompanyPrice | undefined>;
  rooms?: unknown;
  bathrooms?: unknown;
  size?: unknown;
  /** "auto" or 1–5 */
  workers?: unknown;
  /** The customer's own hours per type (1–8); otherwise estimated */
  hours?: Record<string, unknown>;
  /** Who brings the cleaning materials (the company by default) */
  materials?: "company" | "customer";
  /** The company's price for materials, per worker-hour */
  materialsPerHour: number;
  /** The biggest team the company can send for these services (its members trained for every one): "auto" never
   *  picks more. Unknown: up to 5 */
  maxTeam?: number;
}

/** Why a request is priced by quotation instead */
export type QuoteReason = "family" | "empty" | "type" | "mixed" | "big";

export interface EstimateLine {
  /** the type */
  k: string;
  /** hours */
  h: number;
  /** team size */
  n: number;
  /** QAR per worker-hour (hourly), or null (fixed) */
  rate: number | null;
  /** the company's fixed price for the visit, or null */
  fixed: number | null;
  /** hours estimated (not the customer's own) */
  auto: boolean;
  /** the minimum hours that applied */
  min: number;
  amount: number;
}

export interface Estimate {
  quote: QuoteReason | null;
  lines: EstimateLine[];
  workers: number;
  hours: number;
  workerHours: number;
  materials: number;
  vat: number;
  subtotal: number;
  total: number;
}

/** A number from a form field ("3", " 120 m²"); anything else is 0 */
export const formNumber = (value: unknown) => {
  const n = Number(String(value ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** Round up to a multiple of `step` (0.5 → half hours) */
export const ceilTo = (value: number, step: number) => Math.ceil(value / step - 1e-9) * step;

/** Whether the company's price for a service can be estimated: hourly or fixed, with a price */
const estimablePrice = (p: CompanyPrice | undefined) =>
  Boolean(p && (p.priceType === "hourly" || p.priceType === "fixed") && p.price !== null && p.price !== undefined);

/** The team size for this many worker-hours */
export function autoWorkers(workerHours: number, rules: Pick<EstimateRules, "autoWorkers">) {
  return (rules.autoWorkers.find(([upTo]) => workerHours <= upTo) ?? [0, 5])[1];
}

export function estimate(req: EstimateRequest, rules: EstimateRules): Estimate {
  const out: Estimate = { quote: null, lines: [], workers: 0, hours: 0, workerHours: 0, materials: 0, vat: 0, subtotal: 0, total: 0 };
  if (req.family !== "cleaning") return { ...out, quote: "family" };
  if (!req.types.length) return { ...out, quote: "empty" };

  const usable = req.types.map((k) => {
    const model = req.models[k];
    const price = req.prices[k];
    return model && estimablePrice(price) ? { model, price: price as CompanyPrice } : null;
  });
  if (usable.every((u) => !u)) return { ...out, quote: "type" };

  const rooms = Math.max(0, Math.floor(formNumber(req.rooms)));
  const baths = Math.max(0, Math.floor(formNumber(req.bathrooms)));
  const size = Math.max(0, formNumber(req.size));

  const parts: Array<{ k: string; model: TimeModel; price: CompanyPrice; workerHours: number; min: number }> = [];
  req.types.forEach((k, i) => {
    const u = usable[i];
    if (!u) return;
    const min = u.price.minHours ?? u.model.minHours;
    let workerHours = Math.max(u.model.base + u.model.room * rooms + u.model.bath * baths, u.model.sqm && size ? size / u.model.sqm : 0);
    if (!(workerHours > 0)) workerHours = min;
    parts.push({ k, model: u.model, price: u.price, workerHours, min });
  });

  const totalWorkerHours = parts.reduce((sum, p) => sum + p.workerHours, 0);
  const picked = String(req.workers ?? "auto");
  const team = /^[1-5]$/.test(picked) ? Number(picked) : Math.min(autoWorkers(totalWorkerHours, rules), Math.max(1, Math.min(5, req.maxTeam ?? 5)));

  const lines: EstimateLine[] = parts.map((p) => {
    const own = formNumber(req.hours?.[p.k]);
    const chosen = own >= 1 && own <= 8;
    const hourly = p.price.priceType === "hourly";
    return {
      k: p.k,
      h: chosen ? own : Math.max(1, ceilTo(p.workerHours / team, rules.roundTo)),
      n: team,
      rate: hourly ? Number(p.price.price) : null,
      fixed: hourly ? null : Number(p.price.price),
      auto: !chosen,
      min: p.min,
      amount: 0,
    };
  });

  // The visit's minimum (the largest minimum of its services), made up on the service that sets it
  const shortfall = Math.max(...lines.map((l) => l.min)) - lines.reduce((sum, l) => sum + l.h, 0);
  if (shortfall > 0) {
    const setter = lines.reduce((best, l) => (l.min > best.min ? l : best));
    setter.h += shortfall;
  }

  let hours = 0;
  let services = 0;
  for (const line of lines) {
    line.amount = line.rate !== null ? round2(line.h * team * line.rate) : round2(line.fixed ?? 0);
    hours += line.h;
    services += line.amount;
  }

  out.lines = lines;
  out.workers = team;
  out.hours = hours;
  out.workerHours = hours * team;
  out.materials = req.materials === "customer" ? 0 : round2(req.materialsPerHour * hours * team);
  out.subtotal = round2(services + out.materials);
  out.vat = Math.round(out.subtotal * (rules.vatRate || 0)) / 100;
  out.total = round2(out.subtotal + out.vat);
  if (usable.some((u) => !u)) out.quote = "mixed";
  else if (hours > rules.maxVisitHours) out.quote = "big";
  return out;
}

// ---------------------------------------------------------------- discounts

/** The platform's discounts (platform_settings › discounts) */
export interface DiscountSettings {
  firstBooking: { enabled: boolean; pct: number };
  morning: { enabled: boolean; pct: number; days: string[]; window: string };
}

/** A company's own offer: a percentage off the services it names */
export interface CompanyOffer {
  pct: number;
  types: string[];
}

export interface Discount {
  kind: "first" | "morning" | "company";
  pct: number;
  amount: number;
}

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** The day of the week of a date (YYYY-MM-DD): sun … sat */
export const dayOfWeek = (date: string) => DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

export interface DiscountContext {
  /** The customer has no booking yet (signed-in customers only) */
  firstBooking?: boolean;
  /** The preferred date (YYYY-MM-DD) and time of day */
  date?: string | null;
  window?: string | null;
  companyOffer?: CompanyOffer | null;
}

/** The one discount on the services: the largest amount among those that apply; never two */
export function bestDiscount(lines: Array<Pick<EstimateLine, "k" | "amount">>, settings: DiscountSettings, ctx: DiscountContext): Discount | null {
  const services = round2(lines.reduce((sum, l) => sum + l.amount, 0));
  const candidates: Array<{ kind: Discount["kind"]; pct: number; base: number }> = [];
  if (ctx.firstBooking && settings.firstBooking.enabled) candidates.push({ kind: "first", pct: settings.firstBooking.pct, base: services });
  const m = settings.morning;
  if (m.enabled && ctx.date && ctx.window === m.window && m.days.includes(dayOfWeek(ctx.date))) candidates.push({ kind: "morning", pct: m.pct, base: services });
  if (ctx.companyOffer) {
    const base = round2(lines.filter((l) => ctx.companyOffer!.types.includes(l.k)).reduce((sum, l) => sum + l.amount, 0));
    if (base > 0) candidates.push({ kind: "company", pct: ctx.companyOffer.pct, base });
  }
  let best: Discount | null = null;
  for (const c of candidates) {
    const amount = round2((c.base * c.pct) / 100);
    if (!best || amount > best.amount) best = { kind: c.kind, pct: c.pct, amount };
  }
  return best && best.amount > 0 ? best : null;
}

export interface VisitPrice {
  pricing: "estimate" | "quote";
  quote: QuoteReason | null;
  lines: EstimateLine[];
  workers: number;
  hours: number;
  /** the services, before the discount */
  services: number;
  materials: number;
  discount: Discount | null;
  vat: number;
  total: number;
}

/**
 * A visit's price: the estimate, then the one discount, then VAT on what is left. A request the estimate
 * can't price (or one the customer wants quoted) is priced by quotation and has no total.
 */
export function priceVisit(req: EstimateRequest, rules: EstimateRules, discounts: DiscountSettings, ctx: DiscountContext & { wantsQuote?: boolean } = {}): VisitPrice {
  const est = estimate(req, rules);
  const services = round2(est.lines.reduce((sum, l) => sum + l.amount, 0));
  if (est.quote || ctx.wantsQuote) {
    return { pricing: "quote", quote: est.quote, lines: est.lines, workers: est.workers, hours: est.hours, services, materials: est.materials, discount: null, vat: 0, total: 0 };
  }
  const discount = bestDiscount(est.lines, discounts, ctx);
  const net = round2(services + est.materials - (discount?.amount ?? 0));
  const vat = round2((net * (rules.vatRate || 0)) / 100);
  return { pricing: "estimate", quote: null, lines: est.lines, workers: est.workers, hours: est.hours, services, materials: est.materials, discount, vat, total: round2(net + vat) };
}
