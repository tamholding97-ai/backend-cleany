"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { MailCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { Link } from "@/i18n/navigation";
import { companyAuthService } from "@/services/company-auth.service";
import { COMPANY_SIGN_IN } from "../company-auth-provider";

export function CompanyForgotPasswordForm() {
  const t = useTranslations();
  const errorMessage = useCompanyErrorMessage();
  const [sentTo, setSentTo] = useState(null);
  const [devLink, setDevLink] = useState(null);
  const send = useMutation({ mutationFn: ({ email }) => companyAuthService.forgotPassword(email) });

  const schema = z.object({ email: z.string().trim().min(1, t("validation.required")).email(t("validation.email")) });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { email: "" } });

  const onSubmit = (values) =>
    send.mutate(values, {
      onSuccess: (result) => {
        setSentTo(values.email);
        setDevLink(result?.devLink ?? null);
      },
      onError: (error) => setError("root", { message: errorMessage(error) }),
    });

  if (sentTo) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex gap-3 rounded-[var(--radius-control)] border border-line bg-paper/60 p-4 text-sm">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden />
          <div>
            <p className="font-semibold">{t("company.auth.forgot.sentTitle")}</p>
            <p className="mt-1 text-muted">{t("company.auth.forgot.sent", { email: sentTo })}</p>
          </div>
        </div>
        {devLink && (
          <a href={devLink} className="rounded-[var(--radius-control)] border border-dashed border-gold bg-gold-soft px-3 py-2 text-[13px]">
            {t("company.auth.forgot.devHint")}
          </a>
        )}
        <Link href={COMPANY_SIGN_IN} className="text-center text-sm font-medium text-brand hover:underline">
          {t("company.auth.backToSignIn")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <Field label={t("company.auth.email")} htmlFor="forgot-email" error={errors.email?.message}>
        <Input id="forgot-email" type="email" dir="ltr" autoComplete="email" aria-invalid={!!errors.email} {...register("email")} />
      </Field>
      {errors.root && (
        <p role="alert" className="rounded-[var(--radius-control)] bg-danger-soft px-3 py-2 text-sm text-danger">
          {errors.root.message}
        </p>
      )}
      <Button type="submit" loading={send.isPending} className="mt-2 w-full">
        {t("company.auth.forgot.submit")}
      </Button>
      <Link href={COMPANY_SIGN_IN} className="text-center text-sm font-medium text-brand hover:underline">
        {t("company.auth.backToSignIn")}
      </Link>
    </form>
  );
}
