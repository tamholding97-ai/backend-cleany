"use client";

import { useTranslations } from "next-intl";

/**
 * Turns an ApiError into a translated message using its `code`
 * (messages/*.json -> errors.<CODE>), falling back to a generic line.
 */
export function useErrorMessage() {
  const t = useTranslations("errors");
  return (error) => {
    const code = error?.code;
    if (code && t.has(code)) return t(code);
    return t("UNKNOWN_ERROR");
  };
}
