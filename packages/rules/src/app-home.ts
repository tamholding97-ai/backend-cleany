// The customer app's Home, set in the dashboard (Customer app -> Home & pop-up) and read by the app as its config
// (the app spec v1.8, "App config and the Home pop-up"): which categories show and in what order, when the next free
// times pop-up opens and for whom, the Shop switches, and Home's brand line and welcome texts (decided 15 November).

export const POPUP_WHEN = ["open", "browse"] as const;
export const POPUP_WHO = ["all", "no_upcoming"] as const;
export const POPUP_EVERY = [1, 3, 7] as const;
export const POPUP_AHEAD = [3, 7, 14] as const;
/** How many free times the pop-up shows */
export const POPUP_MAX = [2, 3, 4, 6] as const;

export interface AppHome {
  categories: Array<{ key: string; visible: boolean }>;
  nextAvailable: {
    enabled: boolean;
    when: (typeof POPUP_WHEN)[number];
    who: (typeof POPUP_WHO)[number];
    everyDays: (typeof POPUP_EVERY)[number];
    aheadDays: (typeof POPUP_AHEAD)[number];
    max: (typeof POPUP_MAX)[number];
  };
  shop: { enabled: boolean; homeBanner: boolean };
  /** Home's brand line (under the logo) and the welcome screen's title and text, in English and Arabic */
  texts: Record<AppText, { en: string; ar: string }>;
}

/** Home's brand line and welcome texts; Cleany Mart's page title and introduction (GET /shop/mart, Mart step 1) */
export const APP_TEXTS = ["brandLine", "welcomeTitle", "welcomeText", "martTitle", "martIntro"] as const;
export type AppText = (typeof APP_TEXTS)[number];
/** Each text's most characters */
export const APP_TEXT_MAX: Record<AppText, number> = { brandLine: 80, welcomeTitle: 60, welcomeText: 200, martTitle: 40, martIntro: 160 };

export const APP_HOME_DEFAULTS: Omit<AppHome, "categories"> = {
  nextAvailable: { enabled: true, when: "open", who: "no_upcoming", everyDays: 1, aheadDays: 3, max: 4 },
  shop: { enabled: true, homeBanner: true },
  texts: {
    brandLine: { en: "Cleaning and home services in Qatar", ar: "خدمات التنظيف والمنزل في قطر" },
    welcomeTitle: { en: "Welcome to Cleany", ar: "مرحبًا بك في كليني" },
    welcomeText: { en: "Book trusted teams for your home or business, at a time that suits you.", ar: "احجز فرقًا موثوقة لمنزلك أو عملك، في الوقت الذي يناسبك." },
    martTitle: { en: "Cleany Mart", ar: "كليني مارت" },
    martIntro: { en: "Cleaning products, tools and equipment from Cleany and trusted stores.", ar: "منتجات وأدوات ومعدات التنظيف من كليني ومتاجر موثوقة." },
  },
};

const oneOf = <T>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/**
 * The saved settings (anything, or nothing yet) made whole against the catalogue's categories (in their order): unknown
 * keys are dropped, missing ones added at the end, shown; anything else falls back to the default
 */
export function readAppHome(saved: unknown, categoryKeys: string[]): AppHome {
  const v = (saved && typeof saved === "object" ? saved : {}) as Record<string, any>;
  const listed: Array<{ key: string; visible: boolean }> = [];
  for (const c of Array.isArray(v.categories) ? v.categories : []) {
    const key = typeof c?.key === "string" ? c.key : null;
    if (key && categoryKeys.includes(key) && !listed.some((x) => x.key === key)) listed.push({ key, visible: c.visible !== false });
  }
  for (const key of categoryKeys) if (!listed.some((x) => x.key === key)) listed.push({ key, visible: true });
  const n = v.nextAvailable ?? {};
  const d = APP_HOME_DEFAULTS.nextAvailable;
  return {
    categories: listed,
    nextAvailable: {
      enabled: typeof n.enabled === "boolean" ? n.enabled : d.enabled,
      when: oneOf(POPUP_WHEN, n.when, d.when),
      who: oneOf(POPUP_WHO, n.who, d.who),
      everyDays: oneOf(POPUP_EVERY, n.everyDays, d.everyDays),
      aheadDays: oneOf(POPUP_AHEAD, n.aheadDays, d.aheadDays),
      max: oneOf(POPUP_MAX, n.max, d.max),
    },
    shop: { enabled: v.shop?.enabled !== false, homeBanner: v.shop?.homeBanner !== false },
    texts: Object.fromEntries(
      APP_TEXTS.map((k) => {
        const d = APP_HOME_DEFAULTS.texts[k];
        const saved = v.texts?.[k] ?? {};
        const text = (s: unknown, fallback: string) => (typeof s === "string" && s.trim() ? s.trim().slice(0, APP_TEXT_MAX[k]) : fallback);
        return [k, { en: text(saved.en, d.en), ar: text(saved.ar, d.ar) }];
      }),
    ) as AppHome["texts"],
  };
}

/** Why the settings can't be saved, or null: at least one category must show */
export function appHomeProblem(home: AppHome): "NO_CATEGORY" | null {
  return home.categories.some((c) => c.visible) ? null : "NO_CATEGORY";
}
