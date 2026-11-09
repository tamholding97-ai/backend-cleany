"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { MailCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useRouter } from "@/i18n/navigation";
import { companyAuthService } from "@/services/company-auth.service";
import { companyHomePath, useCompanyAuth } from "../company-auth-provider";

/**
 * The 6-digit code sent to the email (after sign-up, or a sign-in before the code was entered).
 * `pending` is { email, signup, devCode? }: the handle stays in memory only, so only this browser can finish.
 */
export function VerifyCodeStep({ pending, onRestart }) {
  const t = useTranslations();
  const errorMessage = useCompanyErrorMessage();
  const router = useRouter();
  const { signedIn } = useCompanyAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState(null);
  const [devCode, setDevCode] = useState(pending.devCode ?? null);
  const [resent, setResent] = useState(false);

  const verify = useMutation({ mutationFn: () => companyAuthService.verify({ email: pending.email, code, signup: pending.signup }) });
  const resend = useMutation({ mutationFn: () => companyAuthService.resend({ email: pending.email, signup: pending.signup }) });

  const submit = (event) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) return setError(t("company.auth.verify.sixDigits"));
    setError(null);
    verify.mutate(undefined, {
      onSuccess: (result) => {
        router.replace(companyHomePath(signedIn(result)));
      },
      onError: (e) => setError(errorMessage(e)),
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex gap-3 rounded-[var(--radius-control)] border border-line bg-paper/60 p-4 text-sm">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden />
        <p className="text-muted">{t("company.auth.verify.sent", { email: pending.email, minutes: pending.expiresInMinutes ?? 15 })}</p>
      </div>
      <Field label={t("company.auth.verify.code")} htmlFor="verify-code" error={error}>
        <Input
          id="verify-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          dir="ltr"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          className="text-center text-xl font-semibold tracking-[0.5em]"
          aria-invalid={!!error}
        />
      </Field>
      {devCode && (
        <button type="button" onClick={() => setCode(devCode)} className="rounded-[var(--radius-control)] border border-dashed border-gold bg-gold-soft px-3 py-2 text-start text-[13px]">
          {t("company.auth.verify.devHint", { code: devCode })}
        </button>
      )}
      <Button type="submit" loading={verify.isPending} className="mt-1 w-full">
        {t("company.auth.verify.submit")}
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" onClick={onRestart} className="font-medium text-muted hover:text-ink">
          {t("company.auth.verify.otherEmail")}
        </button>
        <button
          type="button"
          disabled={resend.isPending}
          onClick={() =>
            resend.mutate(undefined, {
              onSuccess: (r) => {
                setResent(true);
                if (r?.devCode) setDevCode(r.devCode);
              },
              onError: (e) => setError(errorMessage(e)),
            })
          }
          className="font-medium text-brand hover:underline"
        >
          {resent ? t("company.auth.verify.resent") : t("company.auth.verify.resend")}
        </button>
      </div>
    </form>
  );
}
