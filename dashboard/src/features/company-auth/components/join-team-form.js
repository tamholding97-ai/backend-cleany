"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheck, LinkIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { staffJoinService } from "@/services/team.service";
import { newPasswordField, PasswordRules } from "./password-rules";

/**
 * A team member's invitation to the Team app (Cleany Mart step 5): their company sent them this link (or its code)
 * by WhatsApp or SMS. They see who it's for, choose their own password, then sign in to the Team app with their
 * employee ID and that password. The link works 7 days, once.
 */
export function JoinTeamForm({ code: initial }) {
  const t = useTranslations();
  const k = "company.auth.join";
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const [code, setCode] = useState(initial);
  const [typed, setTyped] = useState("");
  const [done, setDone] = useState(null);
  const invitation = useQuery({ queryKey: ["staff-invitation", code], queryFn: () => staffJoinService.invitation(code), enabled: Boolean(code), retry: false });
  const join = useMutation({ mutationFn: staffJoinService.join });

  const schema = z
    .object({ password: newPasswordField(t), confirmPassword: z.string() })
    .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: t("validation.passwordMismatch") });
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { password: "", confirmPassword: "" } });

  const onSubmit = (values) =>
    join.mutate(
      { code, password: values.password },
      {
        onSuccess: (r) => setDone(r),
        onError: (error) => {
          if (error.code === "WEAK_PASSWORD") setError("password", { message: t("company.validation.weakPassword") });
          else setError("root", { message: errorMessage(error) });
        },
      },
    );

  if (done)
    return (
      <div className="flex flex-col gap-4">
        <div className="border-line bg-paper/60 flex gap-3 rounded-[var(--radius-control)] border p-4 text-sm">
          <CircleCheck className="text-success mt-0.5 size-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">{t(`${k}.doneTitle`)}</p>
            <p className="text-muted mt-1">{t(`${k}.done`, { id: done.employeeId })}</p>
          </div>
        </div>
        <p className="bg-brand-soft/50 rounded-[var(--radius-control)] px-4 py-3 text-center">
          <span className="text-muted block text-[12px]">{t(`${k}.employeeId`)}</span>
          <span className="font-mono text-xl font-bold tracking-wider" dir="ltr">
            {done.employeeId}
          </span>
        </p>
      </div>
    );

  // No code in the link (or a wrong one): type it as it was sent
  if (!code || invitation.isError)
    return (
      <form onSubmit={(e) => (e.preventDefault(), typed.trim() && setCode(typed.trim()))} noValidate className="flex flex-col gap-4">
        {code && (
          <div className="border-line bg-paper/60 flex gap-3 rounded-[var(--radius-control)] border p-4 text-sm">
            <LinkIcon className="text-danger mt-0.5 size-5 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">{t(`${k}.invalidTitle`)}</p>
              <p className="text-muted mt-1">{invitation.error?.code === "INVITE_INVALID" || !invitation.error ? t(`${k}.invalid`) : errorMessage(invitation.error)}</p>
            </div>
          </div>
        )}
        <Field label={t(`${k}.code`)} htmlFor="join-code" hint={t(`${k}.codeHint`)}>
          <Input id="join-code" dir="ltr" autoComplete="off" autoCapitalize="characters" maxLength={20} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </Field>
        <Button type="submit" disabled={!typed.trim()} className="w-full">
          {t(`${k}.check`)}
        </Button>
      </form>
    );
  if (invitation.isPending)
    return (
      <div className="grid h-32 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );

  const inv = invitation.data;
  const name = locale === "ar" ? inv.nameAr || inv.name : inv.name;
  const company = locale === "ar" ? inv.company.nameAr || inv.company.nameEn : inv.company.nameEn;
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <p className="bg-brand-soft/50 rounded-[var(--radius-control)] px-4 py-3 text-sm">{t(`${k}.who`, { name, company })}</p>
      <Field label={t(`${k}.employeeId`)} htmlFor="join-id">
        <Input id="join-id" dir="ltr" value={inv.employeeId} readOnly disabled />
      </Field>
      <Field label={t(`${k}.password`)} htmlFor="join-password" error={errors.password?.message}>
        <Input id="join-password" type="password" dir="ltr" autoComplete="new-password" aria-invalid={!!errors.password} aria-describedby="join-rules" {...register("password")} />
      </Field>
      <PasswordRules id="join-rules" value={watch("password")} />
      <Field label={t(`${k}.confirm`)} htmlFor="join-confirm" error={errors.confirmPassword?.message}>
        <Input id="join-confirm" type="password" dir="ltr" autoComplete="new-password" aria-invalid={!!errors.confirmPassword} {...register("confirmPassword")} />
      </Field>
      {errors.root && (
        <p role="alert" className="bg-danger-soft text-danger rounded-[var(--radius-control)] px-3 py-2 text-sm">
          {errors.root.message}
        </p>
      )}
      <Button type="submit" loading={join.isPending} className="mt-2 w-full">
        {t(`${k}.submit`)}
      </Button>
    </form>
  );
}
