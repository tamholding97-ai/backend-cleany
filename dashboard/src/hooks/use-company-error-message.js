"use client";

import { useTranslations } from "next-intl";

/**
 * A partner company's errors (the Companies API's `code`): the company's own wording first
 * (messages company.errors.<CODE>), then the shared one (errors.<CODE>), then the API's own message (it answers
 * in the dashboard's language), then a generic line. A VALIDATION_ERROR keeps the API's message: it names the field.
 */
export function useCompanyErrorMessage() {
  const t = useTranslations();
  return (error) => {
    const code = error?.code;
    if (code === "VALIDATION_ERROR" && error?.message) return error.message;
    if (code && t.has(`company.errors.${code}`)) return t(`company.errors.${code}`);
    if (code && t.has(`errors.${code}`)) return t(`errors.${code}`);
    if (error?.message && error?.status) return error.message;
    return t("errors.UNKNOWN_ERROR");
  };
}
