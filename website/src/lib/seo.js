import { getTranslations } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { hrefOf } from "./links";

export const SITE_URL = (process.env.SITE_URL || "http://localhost:3031").replace(/\/$/, "");

/** The address of a page in a language, e.g. https://example.com/ar/about */
export const urlOf = (locale, key) => `${SITE_URL}/${locale}${key === "home" ? "" : hrefOf(key)}`;

/**
 * A page's title, description, its address in each language (search engines show the right one) and
 * the sharing preview. `title` / `description` default to the page's texts in messages.
 */
export async function pageMetadata(locale, key, { title, description } = {}) {
  const t = await getTranslations({ locale });
  const name = t("meta.title");
  return {
    title: key === "home" ? { absolute: name } : title,
    description: description ?? t("meta.description"),
    alternates: {
      canonical: urlOf(locale, key),
      languages: Object.fromEntries(routing.locales.map((l) => [l, urlOf(l, key)])),
    },
    openGraph: {
      type: "website",
      siteName: name,
      title: key === "home" ? name : `${title} · ${name}`,
      description: description ?? t("meta.description"),
      url: urlOf(locale, key),
      locale: locale === "ar" ? "ar_QA" : "en_US",
    },
  };
}
