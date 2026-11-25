// How companies and services show in the customer app, in one place for the App API, the dashboard and their docs:
// a company's badges, the languages its team speaks and its listing level, and who a catalogue service is for.

type Named = { key: string; en: string; ar: string };

export const COMPANY_BADGES = ["verified", "top_rated", "insured", "eco", "fast_response", "women_team"] as const;
export type CompanyBadge = (typeof COMPANY_BADGES)[number];
export const COMPANY_BADGE_NAMES: Array<Named & { key: CompanyBadge; icon: string }> = [
  { key: "verified", en: "Verified by Cleany", ar: "موثّقة من كليني", icon: "shield-check" },
  { key: "top_rated", en: "Top rated", ar: "الأعلى تقييمًا", icon: "star" },
  { key: "insured", en: "Insured", ar: "مؤمَّن عليها", icon: "umbrella" },
  { key: "eco", en: "Eco-friendly products", ar: "منتجات صديقة للبيئة", icon: "leaf" },
  { key: "fast_response", en: "Quick to respond", ar: "سريعة الاستجابة", icon: "zap" },
  { key: "women_team", en: "Women's teams", ar: "فرق نسائية", icon: "users" },
];

export const LANGUAGES: Named[] = [
  { key: "en", en: "English", ar: "الإنجليزية" },
  { key: "ar", en: "Arabic", ar: "العربية" },
  { key: "hi", en: "Hindi", ar: "الهندية" },
  { key: "ur", en: "Urdu", ar: "الأردية" },
  { key: "ml", en: "Malayalam", ar: "المالايالامية" },
  { key: "tl", en: "Filipino", ar: "الفلبينية" },
  { key: "ne", en: "Nepali", ar: "النيبالية" },
  { key: "bn", en: "Bengali", ar: "البنغالية" },
  { key: "si", en: "Sinhala", ar: "السنهالية" },
  { key: "fr", en: "French", ar: "الفرنسية" },
  { key: "sw", en: "Swahili", ar: "السواحيلية" },
  { key: "am", en: "Amharic", ar: "الأمهرية" },
];
export const LANGUAGE_KEYS = LANGUAGES.map((l) => l.key);

/** standard · featured (shown first) · premium (shown first, above featured) */
export const LISTING_LEVELS = ["standard", "featured", "premium"] as const;
export type ListingLevel = (typeof LISTING_LEVELS)[number];
export const listingRank = (level: string) => (level === "premium" ? 0 : level === "featured" ? 1 : 2);

// ---------------------------------------------------------------- paid promotion (25 November 2026)

/** What a company can buy: Featured or Premium, for a week or a month (Cleany's team can also give one for some days) */
export const PROMOTION_LEVELS = ["featured", "premium"] as const;
export type PromotionLevel = (typeof PROMOTION_LEVELS)[number];
export const PROMOTION_PERIODS = { week: 7, month: 30 } as const;
export type PromotionPeriod = keyof typeof PROMOTION_PERIODS;
export type PromotionPrices = Record<PromotionLevel, Record<PromotionPeriod, number>>;

/** The prices before Cleany's team sets its own (platform_settings 'promotions'), in QAR */
export const PROMOTION_DEFAULT_PRICES: PromotionPrices = { featured: { week: 150, month: 450 }, premium: { week: 300, month: 900 } };

/** The prices as saved (anything missing or wrong: the default) */
export function readPromotionPrices(value: unknown): PromotionPrices {
  const v = (value ?? {}) as Partial<Record<string, Partial<Record<string, unknown>>>>;
  const price = (level: PromotionLevel, period: PromotionPeriod) => {
    const n = Number(v[level]?.[period]);
    return Number.isFinite(n) && n >= 0 && n <= 100_000 ? Math.round(n * 100) / 100 : PROMOTION_DEFAULT_PRICES[level][period];
  };
  return {
    featured: { week: price("featured", "week"), month: price("featured", "month") },
    premium: { week: price("premium", "week"), month: price("premium", "month") },
  };
}

/** A promotion running now, for a company (`alias`: the companies row), in SQL */
const promotedSql = (alias: string, level: PromotionLevel) =>
  `EXISTS (SELECT 1 FROM company_promotions p WHERE p.company_id = ${alias}.id AND p.level = '${level}' AND p.cancelled_at IS NULL AND p.starts_at <= now() AND p.ends_at > now())`;

/** The listing the app shows now, in SQL: the higher of the one Cleany's team set (companies.listing) and a promotion running */
export const listingSql = (alias: string) =>
  `(CASE WHEN ${alias}.listing = 'premium' OR ${promotedSql(alias, "premium")} THEN 'premium'
         WHEN ${alias}.listing = 'featured' OR ${promotedSql(alias, "featured")} THEN 'featured' ELSE 'standard' END)`;

/** The same as a rank to sort by (0: premium first) */
export const listingRankSql = (alias: string) => `(CASE ${listingSql(alias)} WHEN 'premium' THEN 0 WHEN 'featured' THEN 1 ELSE 2 END)`;

/** Who a catalogue service is for */
export const AUDIENCES = ["home", "business", "both"] as const;
export const AUDIENCE_NAMES: Named[] = [
  { key: "home", en: "Homes", ar: "المنازل" },
  { key: "business", en: "Businesses", ar: "الشركات" },
  { key: "both", en: "Homes and businesses", ar: "المنازل والشركات" },
];
