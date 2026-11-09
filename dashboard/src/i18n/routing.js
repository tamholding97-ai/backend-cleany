import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["en","ar"],
  defaultLocale: "en",
  localePrefix: "always",
});

export const RTL_LOCALES = ["ar"];

export function getDirection(locale) {
  return RTL_LOCALES.includes(locale) ? "rtl" : "ltr";
}
