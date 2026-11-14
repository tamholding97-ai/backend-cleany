// The customer app's Home, set in the dashboard (Customer app -> Home & pop-up) and read by the app as its config
// (the app spec v1.8, "App config and the Home pop-up"): which categories show and in what order, when the next free
// times pop-up opens and for whom, and the Shop switches.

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
}

export const APP_HOME_DEFAULTS: Omit<AppHome, "categories"> = {
  nextAvailable: { enabled: true, when: "open", who: "no_upcoming", everyDays: 1, aheadDays: 3, max: 4 },
  shop: { enabled: true, homeBanner: true },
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
  };
}

/** Why the settings can't be saved, or null: at least one category must show */
export function appHomeProblem(home: AppHome): "NO_CATEGORY" | null {
  return home.categories.some((c) => c.visible) ? null : "NO_CATEGORY";
}
