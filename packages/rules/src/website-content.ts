// The website's content (cleany.qa), edited in the dashboard (Website -> Website content) as a draft and made live with
// Publish. website-content.json holds the approved design's texts, services, social links, partner logos and contact
// details; what the team saves is only what differs from it (texts and service texts), or a whole list (contact,
// social links, partners). The website reads the published version (App API GET /api/v1/website/content) over the
// defaults, so a text the team never touched follows the design.

import DEFAULTS from "./website-content.json";

export const WEBSITE_LOCALES = ["en", "ar"] as const;
export type WebsiteLocale = (typeof WEBSITE_LOCALES)[number];
export const SOCIAL_NETWORKS = ["instagram", "facebook", "snapchat", "tiktok", "youtube"] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];
export const MAX_PARTNERS = 30;
export const MAX_TEXT = 2000;

export interface ServiceTexts {
  title: string;
  text: string;
  points: string[];
}
export interface WebsiteService {
  k: string;
  img: string;
  w: number;
  h: number;
  pos: string;
  en: ServiceTexts;
  ar: ServiceTexts;
  book?: string;
}
export interface WebsiteContact {
  phone: string;
  /** Digits only, with the country code (wa.me) */
  whatsapp: string;
  email: string;
}
export interface WebsiteSocial {
  k: SocialNetwork;
  url: string;
  handle: string;
}
export interface WebsitePartner {
  name: string;
  /** /img/… (the design's) or the uploaded logo's address */
  img: string;
  /** The uploaded logo (website_logos), when it isn't one of the design's */
  logoId?: string | null;
}
export interface WebsiteContent {
  texts: Record<WebsiteLocale, Record<string, string>>;
  services: Record<"c" | "a" | "m", WebsiteService[]>;
  social: WebsiteSocial[];
  partners: WebsitePartner[];
  contact: WebsiteContact;
}

/** What the team changed: only differences for texts and service texts, whole lists for the rest */
export interface WebsiteChanges {
  texts: Record<WebsiteLocale, Record<string, string>>;
  services: Record<string, Partial<Record<WebsiteLocale, { title?: string; text?: string }>>>;
  contact: WebsiteContact | null;
  social: WebsiteSocial[] | null;
  partners: WebsitePartner[] | null;
}

export const WEBSITE_DEFAULTS = DEFAULTS as unknown as WebsiteContent;
export const SERVICE_GROUPS = ["c", "a", "m"] as const;

/** The editor's sections: each text key in one (in this order); a key not listed goes to "general" */
export const TEXT_SECTIONS: Array<[string, Array<string | RegExp>]> = [
  ["hero", [/^hero_/, "chk1", "chk2", "chk3", "cta_request", "cta_view", "badge"]],
  ["about", [/^about_/, "st1", "st2", "st3", "st4"]],
  ["services", [/^svc_/, "tab_c", "tab_m", "c_intro", "m_intro", "c_scope", "m_scope", "a_scope", "m_eyebrow", /^extra_/, "free", "book", "book_short"]],
  ["products", [/^prod_/, "concept", "soon", /^pr\d/, "no"]],
  ["app", [/^app_/, "ios", "android", /^af\d/, /^dl_/, /^soon_/]],
  ["partners", [/^part_/, "slot"]],
  ["request", [/^req_/, /^c_(phone|email|addr|hours)$/, "address", "hours", "copy", "copied", "form_title", /^f_/, /^ph_/, "choose", /^g_[cam]$/, /^d\d$/, "dm", "send", "hint", /^e_/, /^wa_/, "yes"]],
  ["footer", ["foot_text", "quick", "touch", "copyright", "made_by", "made_aria", "official", /^soc_/]],
  ["menu", [/^nav_/, "menu", "book_now", "lang_other", "tagline", "fab", "skip", "home_aria", "cue", "prev", "next"]],
];
export const SECTION_KEYS = [...TEXT_SECTIONS.map(([s]) => s), "general"];

/** The editor's section for a text key */
export function sectionOf(key: string) {
  for (const [section, rules] of TEXT_SECTIONS) if (rules.some((r) => (typeof r === "string" ? r === key : r.test(key)))) return section;
  return "general";
}

const str = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** A link the website may open: http(s) only */
export const safeUrl = (v: unknown) => {
  const s = str(v, 500);
  return /^https?:\/\/[^\s]+$/i.test(s) ? s : "";
};
/** A picture the website may show: the design's /img/… or an uploaded file's https address */
const safeImg = (v: unknown) => {
  const s = str(v, 500);
  return /^\/img\/[a-z0-9-]+\.webp$/i.test(s) || /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : "";
};

/**
 * Saved changes (anything, or nothing yet) cleaned against the defaults: unknown text keys and services dropped, a text
 * the same as the design's dropped, blanks dropped (the design's text shows), lists checked item by item
 */
export function readWebsiteChanges(saved: unknown, defaults: WebsiteContent = WEBSITE_DEFAULTS): WebsiteChanges {
  const v = obj(saved);
  const texts = { en: {}, ar: {} } as WebsiteChanges["texts"];
  for (const l of WEBSITE_LOCALES) {
    const given = obj(obj(v.texts)[l]);
    for (const key of Object.keys(defaults.texts.en)) {
      const t = str(given[key]);
      if (t && t !== (defaults.texts[l][key] ?? "")) texts[l][key] = t;
    }
  }
  const services: WebsiteChanges["services"] = {};
  const givenSvc = obj(v.services);
  for (const g of SERVICE_GROUPS)
    for (const s of defaults.services[g]) {
      const own = obj(givenSvc[s.k]);
      for (const l of WEBSITE_LOCALES) {
        const o = obj(own[l]);
        for (const f of ["title", "text"] as const) {
          const t = str(o[f]);
          if (t && t !== s[l][f]) ((services[s.k] ??= {})[l] ??= {})[f] = t;
        }
      }
    }
  let contact: WebsiteContact | null = null;
  if (v.contact) {
    const c = obj(v.contact);
    contact = { phone: str(c.phone, 40), whatsapp: str(c.whatsapp, 20).replace(/\D/g, ""), email: str(c.email, 120) };
  }
  const social = Array.isArray(v.social)
    ? v.social
        .map((x) => obj(x))
        .filter((x) => SOCIAL_NETWORKS.includes(x.k as SocialNetwork))
        .map((x) => ({ k: x.k as SocialNetwork, url: safeUrl(x.url), handle: str(x.handle, 60) }))
        .filter((x) => x.url)
        .filter((x, i, all) => all.findIndex((y) => y.k === x.k) === i)
    : null;
  const partners = Array.isArray(v.partners)
    ? v.partners
        .map((x) => obj(x))
        .map((x) => ({ name: str(x.name, 80), img: safeImg(x.img), logoId: typeof x.logoId === "string" && /^[0-9a-f-]{36}$/i.test(x.logoId) ? x.logoId : null }))
        .filter((x) => x.name && x.img)
        .slice(0, MAX_PARTNERS)
    : null;
  return { texts, services, contact, social, partners };
}

/** Why the changes can't be published (or null): the contact details have to work */
export function websiteProblem(c: WebsiteChanges): { code: string; field: string } | null {
  if (c.contact) {
    if (!/^\+?[\d\s-]{7,20}$/.test(c.contact.phone)) return { code: "BAD_PHONE", field: "contact.phone" };
    if (!/^\d{8,15}$/.test(c.contact.whatsapp)) return { code: "BAD_WHATSAPP", field: "contact.whatsapp" };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.contact.email)) return { code: "BAD_EMAIL", field: "contact.email" };
  }
  return null;
}

/** The website's content: the changes over the defaults */
export function applyWebsiteChanges(changes: WebsiteChanges | null, defaults: WebsiteContent = WEBSITE_DEFAULTS): WebsiteContent {
  if (!changes) return defaults;
  const svc = (s: WebsiteService): WebsiteService => {
    const own = changes.services[s.k];
    if (!own) return s;
    return { ...s, en: { ...s.en, ...own.en }, ar: { ...s.ar, ...own.ar } };
  };
  return {
    texts: { en: { ...defaults.texts.en, ...changes.texts.en }, ar: { ...defaults.texts.ar, ...changes.texts.ar } },
    services: { c: defaults.services.c.map(svc), a: defaults.services.a.map(svc), m: defaults.services.m.map(svc) },
    social: changes.social ?? defaults.social,
    partners: changes.partners ?? defaults.partners,
    contact: changes.contact ?? defaults.contact,
  };
}

/** How many things differ from the design (for the editor's summary) */
export function countChanges(c: WebsiteChanges) {
  return (
    Object.keys(c.texts.en).length +
    Object.keys(c.texts.ar).length +
    Object.values(c.services).reduce((n, s) => n + Object.values(s).reduce((m, l) => m + Object.keys(l ?? {}).length, 0), 0) +
    (c.contact ? 1 : 0) +
    (c.social ? 1 : 0) +
    (c.partners ? 1 : 0)
  );
}
