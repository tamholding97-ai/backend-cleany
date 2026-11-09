"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { newPasswordField, PasswordRules } from "@/features/company-auth/components/password-rules";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { companyAuthService } from "@/services/company-auth.service";

/** Password & sign-in: change the password (every other sign-in ends), or sign out everywhere. */
export function SecurityView() {
  const t = useTranslations();
  const errorMessage = useCompanyErrorMessage();
  const { logout, user } = useCompanyAuth();
  const [leaving, setLeaving] = useState(false);
  const change = useMutation({ mutationFn: ({ currentPassword, newPassword }) => companyAuthService.changePassword(currentPassword, newPassword) });

  const schema = z
    .object({ currentPassword: z.string().min(1, t("validation.required")), newPassword: newPasswordField(t), confirmPassword: z.string() })
    .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: t("validation.passwordMismatch") });
  const {
    register,
    handleSubmit,
    setError,
    watch,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" } });

  const onSubmit = (values) =>
    change.mutate(values, {
      onSuccess: () => {
        reset();
        toast.success(t("company.security.changed"));
      },
      onError: (error) => {
        if (error.code === "WRONG_PASSWORD") setError("currentPassword", { message: errorMessage(error) });
        else if (error.code === "WEAK_PASSWORD") setError("newPassword", { message: t("company.validation.weakPassword") });
        else setError("root", { message: errorMessage(error) });
      },
    });

  return (
    <>
      <PageHeader title={t("company.nav.items.security")} description={t("company.security.description", { email: user.email })} />
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel>
          <PanelHeader title={t("company.security.changeTitle")} description={t("company.security.changeSub")} />
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4 p-5">
            <Field label={t("company.security.current")} htmlFor="sec-current" error={errors.currentPassword?.message}>
              <Input id="sec-current" type="password" dir="ltr" autoComplete="current-password" {...register("currentPassword")} />
            </Field>
            <Field label={t("company.auth.newPassword")} htmlFor="sec-new" error={errors.newPassword?.message}>
              <Input id="sec-new" type="password" dir="ltr" autoComplete="new-password" aria-describedby="sec-rules" {...register("newPassword")} />
            </Field>
            <PasswordRules id="sec-rules" value={watch("newPassword")} />
            <Field label={t("company.auth.confirmPassword")} htmlFor="sec-confirm" error={errors.confirmPassword?.message}>
              <Input id="sec-confirm" type="password" dir="ltr" autoComplete="new-password" {...register("confirmPassword")} />
            </Field>
            {errors.root && (
              <p role="alert" className="rounded-[var(--radius-control)] bg-danger-soft px-3 py-2 text-sm text-danger">
                {errors.root.message}
              </p>
            )}
            <Button type="submit" loading={change.isPending} className="self-start">
              {t("company.security.save")}
            </Button>
          </form>
        </Panel>
        <Panel>
          <PanelHeader title={t("company.security.everywhereTitle")} description={t("company.security.everywhereSub")} />
          <div className="p-5">
            <Button
              variant="secondary"
              loading={leaving}
              onClick={async () => {
                setLeaving(true);
                await logout(true);
              }}
            >
              {t("company.security.everywhere")}
            </Button>
          </div>
        </Panel>
      </div>
    </>
  );
}
