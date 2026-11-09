"use client";

import { useTranslations } from "next-intl";

/**
 * A partner company's errors (the Companies API's `code`): the company's own wording first
 * (messages company.errors.<CODE>), then the shared one (errors.<CODE>), then a generic line.
 */
export function useCompanyErrorMessage() {
  const t = useTranslations();
  return (error) => {
    const code = error?.code;
    if (code && t.has(`company.errors.${code}`)) return t(`company.errors.${code}`);
    if (code && t.has(`errors.${code}`)) return t(`errors.${code}`);
    return t("errors.UNKNOWN_ERROR");
  };
}
