// The website (cleany.qa): companies apply on its partner page (/{locale}/partner), not in this dashboard.
// Baked in at build time (NEXT_PUBLIC_WEBSITE_URL); in development http://localhost:3031 when it isn't set.
const WEBSITE_URL = (process.env.NEXT_PUBLIC_WEBSITE_URL || (process.env.NODE_ENV === "production" ? "https://cleany.qa" : "http://localhost:3031")).replace(/\/$/, "");

/** The website's partner page, in the language given */
export const partnerPageUrl = (locale) => `${WEBSITE_URL}/${locale === "ar" ? "ar" : "en"}/partner`;

/** A page of the website, or one of its pictures (/img/…) */
export const websiteUrl = (path = "/") => `${WEBSITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
