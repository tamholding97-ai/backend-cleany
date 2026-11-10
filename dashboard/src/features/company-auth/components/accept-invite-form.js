"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { LinkIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { Link, useRouter } from "@/i18n/navigation";
import { companyPartnerService } from "@/services/company-partner.service";
import { COMPANY_SIGN_IN, companyHomePath, useCompanyAuth } from "../company-auth-provider";
import { newPasswordField, PasswordRules } from "./password-rules";

/**
 * A colleague's invitation (Account -> Users), or the owner's welcome when Cleany approved the company (its first
 * login): who it's for, then the name and a password. The link proves the email; once accepted they are signed in
 * (the same login works in the Team app).
 */
export function AcceptInviteForm({ token }) {
  const t = useTranslations();
  const k = "company.auth.invite";
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const router = useRouter();
  const { signedIn } = useCompanyAuth();
  const [bad, setBad] = useState(!token);
  const invitation = useQuery({ queryKey: ["company-invitation", token], queryFn: () => companyPartnerService.invitation(token), enabled: Boolean(token), retry: false });
  const accept = useMutation({ mutationFn: companyPartnerService.acceptInvite });

  const schema = z
    .object({ name: z.string().trim().min(2, t("validation.required")).max(100), password: newPasswordField(t), confirmPassword: z.string() })
    .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: t("validation.passwordMismatch") });
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), values: { name: invitation.data?.name ?? "", password: "", confirmPassword: "" }, resetOptions: { keepDirtyValues: true } });

  const onSubmit = (values) =>
    accept.mutate(
      { token, name: values.name.trim(), password: values.password },
      {
        onSuccess: (result) => router.replace(companyHomePath(signedIn(result))),
        onError: (error) => {
          if (error.code === "BAD_LINK") setBad(true);
          else if (error.code === "WEAK_PASSWORD") setError("password", { message: t("company.validation.weakPassword") });
          else setError("root", { message: errorMessage(error) });
        },
      },
    );

  if (bad || invitation.isError)
    return (
      <div className="flex flex-col gap-4">
        <div className="border-line bg-paper/60 flex gap-3 rounded-[var(--radius-control)] border p-4 text-sm">
          <LinkIcon className="text-danger mt-0.5 size-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">{t(`${k}.invalidTitle`)}</p>
            <p className="text-muted mt-1">{t(`${k}.invalid`)}</p>
          </div>
        </div>
        <Link href={COMPANY_SIGN_IN} className="text-brand text-center text-sm font-medium hover:underline">
          {t("company.auth.backToSignIn")}
        </Link>
      </div>
    );
  if (invitation.isPending)
    return (
      <div className="grid h-32 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );

  const inv = invitation.data;
  const company = (locale === "ar" ? inv.company.nameAr || inv.company.nameEn : inv.company.nameEn) || inv.company.ref;
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <p className="bg-brand-soft/50 rounded-[var(--radius-control)] px-4 py-3 text-sm">
        {inv.welcome ? t(`${k}.welcome`, { company }) : t(`${k}.who`, { inviter: inv.invitedBy || company, company, role: t(`company.users.roles.${inv.role}`) })}
      </p>
      <Field label={t("company.auth.email")} htmlFor="inv-email">
        <Input id="inv-email" dir="ltr" value={inv.email} readOnly disabled />
      </Field>
      <Field label={t(`${k}.name`)} htmlFor="inv-name" error={errors.name?.message}>
        <Input id="inv-name" autoComplete="name" aria-invalid={!!errors.name} {...register("name")} />
      </Field>
      <Field label={t(`${k}.password`)} htmlFor="inv-password" error={errors.password?.message}>
        <Input id="inv-password" type="password" dir="ltr" autoComplete="new-password" aria-invalid={!!errors.password} aria-describedby="inv-rules" {...register("password")} />
      </Field>
      <PasswordRules id="inv-rules" value={watch("password")} />
      <Field label={t(`${k}.confirm`)} htmlFor="inv-confirm" error={errors.confirmPassword?.message}>
        <Input id="inv-confirm" type="password" dir="ltr" autoComplete="new-password" aria-invalid={!!errors.confirmPassword} {...register("confirmPassword")} />
      </Field>
      {errors.root && (
        <p role="alert" className="bg-danger-soft text-danger rounded-[var(--radius-control)] px-3 py-2 text-sm">
          {errors.root.message}
        </p>
      )}
      <Button type="submit" loading={accept.isPending} className="mt-2 w-full">
        {t(inv.welcome ? `${k}.submitWelcome` : `${k}.submit`)}
      </Button>
    </form>
  );
}
