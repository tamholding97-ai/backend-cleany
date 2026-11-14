import { DEFAULT_CONTENT } from "./site-content";

// The website's content as published from the dashboard (Website content), over the defaults in site-content.js.
// Part 2 of the Website section reads the published version from the Dashboard API; until then, the defaults.

export async function getContent() {
  return DEFAULT_CONTENT;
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
