"use client";

import { Check, Circle } from "lucide-react";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { cn } from "@/lib/cn";

// A company login's password: the same rules as the Companies API (and the Team app): 8–200 characters, a
// letter and a number. Cleany's team has stricter ones (features/auth/components/password-rules.js).
const RULES = [
  ["length", (v) => v.length >= 8 && v.length <= 200],
  ["letter", (v) => /[A-Za-z؀-ۿ]/.test(v)],
  ["number", (v) => /\d/.test(v)],
];

export const isGoodPassword = (value) => RULES.every(([, test]) => test(value));

/** zod rule for a new password; `t` is the root translator. */
export const newPasswordField = (t) => z.string().min(1, t("validation.required")).refine(isGoodPassword, t("company.validation.weakPassword"));

/** Live checklist under a new-password box. */
export function PasswordRules({ value = "", id }) {
  const t = useTranslations("company.auth.rules");
  return (
    <ul id={id} className="grid gap-1 text-[13px] sm:grid-cols-3" aria-live="polite">
      {RULES.map(([key, test]) => {
        const met = test(value);
        const Icon = met ? Check : Circle;
        return (
          <li key={key} className={cn("flex items-center gap-1.5", met ? "text-success" : "text-muted")}>
            <Icon className={cn("shrink-0", met ? "size-3.5" : "size-2.5")} aria-hidden />
            <span>{t(key)}</span>
            <span className="sr-only">{met ? t("met") : t("notMet")}</span>
          </li>
        );
      })}
    </ul>
  );
}
