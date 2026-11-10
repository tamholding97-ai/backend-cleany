"use client";

import {
  AppWindow,
  Baby,
  Bath,
  BedDouble,
  Briefcase,
  BrushCleaning,
  Bug,
  Building,
  Building2,
  Car,
  CircleDot,
  Coffee,
  CookingPot,
  Droplet,
  Ellipsis,
  Grid2x2,
  Hammer,
  Handshake,
  HardHat,
  House,
  LampCeiling,
  Lightbulb,
  Package,
  PaintRoller,
  Shield,
  Snowflake,
  Sofa,
  Sparkles,
  SprayCan,
  SquareParking,
  Store,
  Thermometer,
  TowerControl,
  Waves,
  Wind,
  Wrench,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";

// Small pieces the Services & pricing pages share (the team's and the companies').

/** The app's icon names (the prototype's icon set) and the dashboard's look-alike */
export const ICONS = {
  home: House,
  store: Store,
  sparkle: Sparkles,
  briefcase: Briefcase,
  buildings: Building2,
  snowflake: Snowflake,
  lightning: Zap,
  drop: Droplet,
  wrench: Wrench,
  bug: Bug,
  handshake: Handshake,
  baby: Baby,
  bath: Bath,
  bed: BedDouble,
  broom: BrushCleaning,
  bulb: Lightbulb,
  car: Car,
  ceiling: LampCeiling,
  coffee: Coffee,
  couch: Sofa,
  dots: Ellipsis,
  hammer: Hammer,
  hardhat: HardHat,
  kitchen: CookingPot,
  office: Building,
  package: Package,
  paint: PaintRoller,
  parking: SquareParking,
  parquet: Grid2x2,
  pipe: Wrench,
  pool: Waves,
  shield: Shield,
  spray: SprayCan,
  thermo: Thermometer,
  toolbox: Briefcase,
  tower: TowerControl,
  waves: Waves,
  wind: Wind,
  window: AppWindow,
};
export const ICON_KEYS = Object.keys(ICONS);
export const iconFor = (name) => ICONS[name] ?? CircleDot;

/** English or Arabic, whichever the page shows (the other when one is empty) */
export const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en || ar);
/** [the page's language, the other one]: a name shown in both */
export const bothNames = (locale, en, ar) => (locale === "ar" ? [ar || en, en] : [en || ar, ar]);

/** A category's photo, cropped the way the app crops it (its photo position) */
export function CategoryPhoto({ photo, position, tint, icon, className }) {
  const Icon = iconFor(icon);
  const src = photo?.urls?.small ?? photo?.urls?.medium ?? null;
  return (
    <span className={cn("relative block shrink-0 overflow-hidden rounded-lg bg-paper", className)} style={{ backgroundColor: src ? undefined : `${tint}22` }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
        <img src={src} alt="" className="absolute inset-0 size-full object-cover" style={{ objectPosition: position }} />
      ) : (
        <span className="absolute inset-0 grid place-items-center" style={{ color: tint }}>
          <Icon className="size-5" aria-hidden />
        </span>
      )}
    </span>
  );
}

/** The app's round icon chip, in the category's tint */
export function IconChip({ icon, tint, className }) {
  const Icon = iconFor(icon);
  return (
    <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", className)} style={{ backgroundColor: `${tint}1f`, color: tint }}>
      <Icon className="size-4" aria-hidden />
    </span>
  );
}

/** "QAR 40.00 an hour" · "QAR 500.00 a visit" · "From QAR 150.00" · "By quotation" (t: the "prices" messages) */
export function priceText(t, locale, service) {
  if (!service) return null;
  const price = formatMoney(service.price ?? 0, locale);
  return t(service.priceType, { price });
}

/** A number for an input (empty for null) */
export const toField = (v) => (v === null || v === undefined ? "" : String(v));
/** An input's text as a number, or null when empty */
export const fromField = (v) => {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

/** Worker-hours for a home of this size with a service's time model (the price calculator's first step) */
export function workerHours(model, { rooms = 3, bathrooms = 2, size = 150 } = {}) {
  const sum = (model.baseHours ?? 0) + (model.roomHours ?? 0) * rooms + (model.bathHours ?? 0) * bathrooms;
  const bySize = model.sqmPerHour ? size / model.sqmPerHour : 0;
  const hours = Math.max(sum, bySize);
  return Math.round((hours > 0 ? hours : (model.minHours ?? 0)) * 100) / 100;
}
