import { applyWebsiteChanges, readWebsiteChanges } from "@cleany/rules/website-content";
import { APP_API_URL } from "@/lib/app-api";
import { DEFAULT_CONTENT } from "./site-content";

// The website's content as published from the dashboard (Website -> Website content), laid over the design's
// (site-content.js). Read from the App API and kept a minute, so a publish shows within a minute; when the App API
// can't be reached, the last content read, or the design's.

/** Which company profile PDFs can be downloaded (uploaded in the dashboard: Inquiries & leads -> Settings) */
const NO_PROFILES = { en: false, ar: false };

export async function getContent() {
  try {
    const res = await fetch(APP_API_URL + "/api/v1/website/content", { next: { revalidate: 60, tags: ["website-content"] } });
    const body = await res.json();
    if (!body?.success) return { ...DEFAULT_CONTENT, profiles: NO_PROFILES };
    return { ...applyWebsiteChanges(readWebsiteChanges(body.data?.changes), DEFAULT_CONTENT), profiles: { ...NO_PROFILES, ...body.data?.profiles } };
  } catch {
    return { ...DEFAULT_CONTENT, profiles: NO_PROFILES };
  }
}

/** The texts in one language; a text missing in Arabic falls back to English */
export function textsFor(content, locale) {
  const own = Object.fromEntries(Object.entries(content.texts[locale] ?? {}).filter(([, v]) => v !== "" && v != null));
  return { ...content.texts.en, ...own };
}

/** A service's texts in one language */
export const serviceText = (service, locale) => service[locale] ?? service.en;

/** The /book link for a service ("category/type" or "category") */
export function bookHref(locale, book) {
  if (!book) return `/${locale}/book`;
  const [category, type] = book.split("/");
  return `/${locale}/book?category=${encodeURIComponent(category)}${type ? `&service=${encodeURIComponent(type)}` : ""}`;
}

/** A wa.me link with a message ready */
export const waLink = (number, message) => `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ""}`;

/** The text key of a social network's name (soc_ig, soc_fb, …) */
export const socialKey = (k) => `soc_${{ instagram: "ig", facebook: "fb", snapchat: "sc", tiktok: "tt", youtube: "yt" }[k] ?? k}`;
