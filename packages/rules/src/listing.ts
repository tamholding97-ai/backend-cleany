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

/** Who a catalogue service is for */
export const AUDIENCES = ["home", "business", "both"] as const;
export const AUDIENCE_NAMES: Named[] = [
  { key: "home", en: "Homes", ar: "المنازل" },
  { key: "business", en: "Businesses", ar: "الشركات" },
  { key: "both", en: "Homes and businesses", ar: "المنازل والشركات" },
];
