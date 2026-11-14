// Website -> Inquiries & leads and Visitors: the settings (who gets an email about a new lead; the office's own
// connections, whose visits aren't counted), and how a page view is read (the page, the device, where it came from).

export const LEAD_KINDS = ["inquiry", "profile"] as const;
export type LeadKind = (typeof LEAD_KINDS)[number];
export const LEAD_STATUSES = ["new", "contacted", "closed"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const MAX_ALERT_EMAILS = 10;
export const MAX_OFFICE_IPS = 20;
/** Page views are kept this many days (the Visitors page goes back 90) */
export const VISITS_KEEP_DAYS = 400;

export interface LeadSettings {
  alertEmails: string[];
  officeIps: Array<{ ip: string; label: string }>;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IP = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]{2,39})$/i;

/** The saved settings (anything, or nothing yet) made whole */
export function readLeadSettings(saved: unknown): LeadSettings {
  const v = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
  const emails = Array.isArray(v.alertEmails) ? v.alertEmails : [];
  const ips = Array.isArray(v.officeIps) ? v.officeIps : [];
  return {
    alertEmails: [...new Set(emails.map((e) => String(e ?? "").trim().toLowerCase()).filter((e) => EMAIL.test(e) && e.length <= 254))].slice(0, MAX_ALERT_EMAILS),
    officeIps: ips
      .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
      .map((x) => ({ ip: String(x.ip ?? "").trim().toLowerCase(), label: String(x.label ?? "").trim().slice(0, 60) }))
      .filter((x, i, all) => IP.test(x.ip) && all.findIndex((y) => y.ip === x.ip) === i)
      .slice(0, MAX_OFFICE_IPS),
  };
}

export const isIp = (v: string) => IP.test(v.trim());

/** A browser's device from its user agent */
export function deviceOf(userAgent: string | null | undefined): "mobile" | "tablet" | "desktop" {
  const ua = userAgent ?? "";
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return "mobile";
  return "desktop";
}

/** Crawlers and link previews aren't visitors */
export const isBot = (userAgent: string | null | undefined) =>
  !userAgent || /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|headless|lighthouse|curl|wget|python|node-fetch|axios/i.test(userAgent);

/** The page without the language, the query or the hash: /en/book?x=1 -> /book, /ar -> / */
export function cleanPath(path: unknown) {
  const p = String(path ?? "/").split(/[?#]/)[0].slice(0, 200);
  if (!p.startsWith("/")) return "/";
  const rest = p.replace(/^\/(en|ar)(?=\/|$)/, "") || "/";
  return rest.length > 1 ? rest.replace(/\/+$/, "") : rest;
}

/** Where a visit came from: the other site's name (www. dropped), "" for none or the website itself */
export function referrerHost(referrer: unknown, ownHosts: string[] = ["cleany.qa", "localhost"]) {
  try {
    const host = new URL(String(referrer ?? "")).hostname.toLowerCase().replace(/^www\./, "");
    if (!host || ownHosts.some((h) => host === h || host.endsWith(`.${h}`))) return "";
    return host.slice(0, 100);
  } catch {
    return "";
  }
}

/** A campaign word (utm_source, utm_campaign…): lower case, plain */
export const utmValue = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}._ -]/gu, "")
    .slice(0, 100);
