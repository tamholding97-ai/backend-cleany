"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAuth } from "../auth-provider";
import { newPasswordField, PasswordRules } from "./password-rules";

const FIELD_ERRORS = {
  CURRENT_PASSWORD_INCORRECT: "currentPassword",
  PASSWORD_UNCHANGED: "newPassword",
  WEAK_PASSWORD: "newPassword",
};

/** The signed-in admin changes their own password. This session continues; others end. */
export function ChangePasswordDialog({ open, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const { changePassword, user } = useAuth();
  const change = useMutation({ mutationFn: ({ currentPassword, newPassword }) => changePassword(currentPassword, newPassword) });

  const schema = z
    .object({
      currentPassword: z.string().min(1, t("validation.required")),
      newPassword: newPasswordField(t),
      confirmPassword: z.string(),
    })
    .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: t("validation.passwordMismatch") })
    .refine((v) => !v.currentPassword || v.newPassword !== v.currentPassword, {
      path: ["newPassword"],
      message: t("errors.PASSWORD_UNCHANGED"),
    });
  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" } });

  const close = () => {
    reset();
    change.reset();
    onClose();
  };

  const onSubmit = (values) =>
    change.mutate(values, {
      onSuccess: () => {
        toast.success(t("auth.changePassword.done"));
        close();
      },
      onError: (error) => setError(FIELD_ERRORS[error.code] ?? "root", { message: errorMessage(error) }),
    });

  return (
    <Dialog open={open} onClose={close} title={t("auth.changePassword.title")} description={t("auth.changePassword.description")} closeLabel={t("common.close")}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        {/* Lets password managers pair the new password with this account */}
        <input type="text" name="username" autoComplete="username" value={user?.email ?? ""} readOnly hidden />
        <Field label={t("auth.changePassword.current")} htmlFor="cp-current" error={errors.currentPassword?.message}>
          <Input
            id="cp-current"
            type="password"
            dir="ltr"
            autoComplete="current-password"
            aria-invalid={!!errors.currentPassword}
            {...register("currentPassword")}
          />
        </Field>
        <Field label={t("auth.newPassword")} htmlFor="cp-new" error={errors.newPassword?.message}>
          <Input
            id="cp-new"
            type="password"
            dir="ltr"
            autoComplete="new-password"
            aria-invalid={!!errors.newPassword}
            aria-describedby="cp-rules"
            {...register("newPassword")}
          />
        </Field>
        <PasswordRules id="cp-rules" value={watch("newPassword")} />
        <Field label={t("auth.confirmPassword")} htmlFor="cp-confirm" error={errors.confirmPassword?.message}>
          <Input
            id="cp-confirm"
            type="password"
            dir="ltr"
            autoComplete="new-password"
            aria-invalid={!!errors.confirmPassword}
            {...register("confirmPassword")}
          />
        </Field>
        {errors.root && (
          <p role="alert" className="text-sm text-danger">
            {errors.root.message}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close} disabled={change.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={change.isPending}>
            {t("auth.changePassword.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
