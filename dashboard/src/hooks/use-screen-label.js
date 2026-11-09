"use client";

import { useTranslations } from "next-intl";

/**
 * An app screen's name as the app reports it (POST /app/activity, e.g. "my-redemptions") in words
 * ("My Redemptions"); a name not in messages appScreens is shown as it is.
 */
export function useScreenLabel() {
  const t = useTranslations("appScreens");
  return (screen) => (screen && t.has(screen) ? t(screen) : screen);
}
