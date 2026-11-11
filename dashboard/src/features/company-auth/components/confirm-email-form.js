"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CircleCheck, LinkIcon, MailCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { Link } from "@/i18n/navigation";
import { partnerPageUrl } from "@/lib/website";
import { companyAuthService } from "@/services/company-auth.service";
import { COMPANY_SIGN_IN } from "../company-auth-provider";

function Notice({ icon: Icon, tone, title, children }) {
  return (
    <div className="border-line bg-paper/60 flex gap-3 rounded-[var(--radius-control)] border p-4 text-sm">
      <Icon className={`mt-0.5 size-5 shrink-0 ${tone}`} aria-hidden />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-muted mt-1">{children}</p>
      </div>
    </div>
  );
}

const buttonClass = "btn-champ inline-flex h-10 items-center justify-center rounded-[var(--radius-control)] text-sm font-semibold text-[#1e1914]";

/**
 * Opened from the emailed link (?token=…): the company's new contact email, set by Cleany's team, is confirmed with
 * one press (never on opening the page, so a mail scanner that opens links can't confirm it).
 */
export function ConfirmEmailForm({ token }) {
  const t = useTranslations("company.auth.confirmEmail");
  const ta = useTranslations("company.auth");
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const [state, setState] = useState(token ? "ready" : "invalid"); // ready | done | invalid
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const confirm = useMutation({ mutationFn: () => companyAuthService.confirmEmail(token) });

  const press = () =>
    confirm.mutate(undefined, {
      onSuccess: (data) => {
        setResult(data);
        setState("done");
      },
      onError: (err) => {
        if (err.code === "BAD_LINK") setState("invalid");
        else setError(errorMessage(err));
      },
    });

  if (state === "done") {
    return (
      <div className="flex flex-col gap-4">
        <Notice icon={CircleCheck} tone="text-success" title={t("doneTitle")}>
          {t(result?.applying ? "doneApplying" : "done", { email: result?.email ?? "", company: result?.company ?? "" })}
        </Notice>
        {result?.applying ? (
          <a href={partnerPageUrl(locale)} className={buttonClass}>
            {t("openApplication")}
          </a>
        ) : (
          <Link href={COMPANY_SIGN_IN} className={buttonClass}>
            {ta("signIn")}
          </Link>
        )}
      </div>
    );
  }

  if (state === "invalid") {
    return (
      <div className="flex flex-col gap-4">
        <Notice icon={LinkIcon} tone="text-danger" title={t("invalidTitle")}>
          {t("invalid")}
        </Notice>
        <Link href={COMPANY_SIGN_IN} className="text-brand text-center text-sm font-medium hover:underline">
          {ta("backToSignIn")}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Notice icon={MailCheck} tone="text-brand" title={t("readyTitle")}>
        {t("ready")}
      </Notice>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <Button onClick={press} loading={confirm.isPending} className="w-full">
        {t("confirm")}
      </Button>
    </div>
  );
}
