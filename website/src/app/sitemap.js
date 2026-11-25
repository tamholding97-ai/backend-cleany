import { routing } from "@/i18n/routing";
import { LEGAL, MENU } from "@/lib/links";
import { urlOf } from "@/lib/seo";

// /sitemap.xml: every page that's on, in each language (with its other-language address)
export default function sitemap() {
  return [...MENU, "book", ...LEGAL, ...(MENU.includes("partner") ? ["partner/terms"] : [])].flatMap((key) =>
    routing.locales.map((locale) => ({
      url: urlOf(locale, key),
      changeFrequency: key === "home" ? "weekly" : "monthly",
      priority: key === "home" ? 1 : LEGAL.includes(key) ? 0.3 : 0.7,
      alternates: { languages: Object.fromEntries(routing.locales.map((l) => [l, urlOf(l, key)])) },
    })),
  );
}
