"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { CircleCheck, LinkIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { clearToken } from "@/lib/token";
import { authService } from "@/services/auth.service";
import { newPasswordField, PasswordRules } from "./password-rules";
import { TEAM_SIGN_IN } from "../auth-provider";

function Notice({ icon: Icon, tone, title, children }) {
  return (
    <div className="flex gap-3 rounded-[var(--radius-control)] border border-line bg-paper/60 p-4 text-sm">
      <Icon className={`mt-0.5 size-5 shrink-0 ${tone}`} aria-hidden />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mt-1 text-muted">{children}</p>
      </div>
    </div>
  );
}

/**
 * Opened from an emailed link (?token=…): "forgot password" (mode "reset"), or an invitation to
 * set the first password (mode "invite").
 */
export function ResetPasswordForm({ token, mode = "reset" }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const k = mode === "invite" ? "auth.invite" : "auth.reset"; // texts for this mode
  const [state, setState] = useState(token ? "form" : "invalid"); // form | done | invalid
  const reset = useMutation({
    mutationFn: ({ newPassword }) => (mode === "invite" ? authService.acceptInvite(token, newPassword) : authService.resetPassword(token, newPassword)),
  });

  const schema = z
    .object({ newPassword: newPasswordField(t), confirmPassword: z.string() })
    .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: t("validation.passwordMismatch") });
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { newPassword: "", confirmPassword: "" } });

  const onSubmit = (values) =>
    reset.mutate(values, {
      onSuccess: () => {
        clearToken(); // every session of that admin ended, including one in this browser
        setState("done");
      },
      onError: (error) => {
        if (error.code === "RESET_LINK_INVALID" || error.code === "INVITE_LINK_INVALID") setState("invalid");
        else if (error.code === "WEAK_PASSWORD") setError("newPassword", { message: t("validation.weakPassword") });
        else setError("root", { message: errorMessage(error) });
      },
    });

  if (state === "done") {
    return (
      <div className="flex flex-col gap-4">
        <Notice icon={CircleCheck} tone="text-success" title={t(`${k}.doneTitle`)}>
          {t(`${k}.done`)}
        </Notice>
        <Link href={TEAM_SIGN_IN} className="inline-flex h-10 items-center justify-center rounded-[var(--radius-control)] btn-champ text-sm font-semibold text-[#1e1914]">
          {t("auth.signIn")}
        </Link>
      </div>
    );
  }

  if (state === "invalid") {
    return (
      <div className="flex flex-col gap-4">
        <Notice icon={LinkIcon} tone="text-danger" title={t(`${k}.invalidTitle`)}>
          {t(`${k}.invalid`)}
        </Notice>
        <Link href="/forgot-password" className="inline-flex h-10 items-center justify-center rounded-[var(--radius-control)] btn-champ text-sm font-semibold text-[#1e1914]">
          {t("auth.reset.requestNew")}
        </Link>
        <Link href={TEAM_SIGN_IN} className="text-center text-sm font-medium text-brand hover:underline">
          {t("auth.backToSignIn")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <Field label={t("auth.newPassword")} htmlFor="reset-new" error={errors.newPassword?.message}>
        <Input
          id="reset-new"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          aria-invalid={!!errors.newPassword}
          aria-describedby="reset-rules"
          {...register("newPassword")}
        />
      </Field>
      <PasswordRules id="reset-rules" value={watch("newPassword")} />
      <Field label={t("auth.confirmPassword")} htmlFor="reset-confirm" error={errors.confirmPassword?.message}>
        <Input
          id="reset-confirm"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          aria-invalid={!!errors.confirmPassword}
          {...register("confirmPassword")}
        />
      </Field>
      {errors.root && (
        <p role="alert" className="rounded-[var(--radius-control)] bg-danger-soft px-3 py-2 text-sm text-danger">
          {errors.root.message}
        </p>
      )}
      <Button type="submit" loading={reset.isPending} className="mt-2 w-full">
        {t(`${k}.submit`)}
      </Button>
    </form>
  );
}
