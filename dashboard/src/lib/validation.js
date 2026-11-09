import { z } from "zod";

// Form rules for a person's details, matching dashboard-api and the database checks:
// name 2-100 characters, a valid email, a mobile number of 7-15 digits (spaces, dashes, brackets
// and a leading + are fine). `t` is next-intl's translator for the root namespace.

export const NAME_MAX = 100;
const PHONE_CHARS = /^\+?[\d\s()-]+$/;
const phoneDigits = (value) => value.replace(/[^\d]/g, "").length;

export function nameField(t) {
  return z
    .string()
    .trim()
    .min(2, t("validation.required"))
    .max(NAME_MAX, t("validation.maxLength", { max: NAME_MAX }));
}

export function emailField(t) {
  return z.string().trim().min(1, t("validation.required")).max(254).email(t("validation.email"));
}

/** `optional`: an empty value is allowed (members who signed up in the app may have no phone). */
export function phoneField(t, { optional = false } = {}) {
  const valid = (v) => PHONE_CHARS.test(v) && phoneDigits(v) >= 7 && phoneDigits(v) <= 15;
  const base = z.string().trim();
  return optional
    ? base.refine((v) => v === "" || valid(v), t("validation.phone"))
    : base.min(1, t("validation.required")).refine(valid, t("validation.phone"));
}
