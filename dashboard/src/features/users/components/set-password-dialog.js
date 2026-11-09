"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { newPasswordField, PasswordRules } from "@/features/auth/components/password-rules";
import { useSetUserPassword } from "../hooks/use-users";

const EMPTY = { password: "", confirmPassword: "" };

/** Super admin sets a new password for another admin; they're signed out everywhere. */
export function SetPasswordDialog({ user, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const setPassword = useSetUserPassword();

  const schema = z
    .object({ password: newPasswordField(t), confirmPassword: z.string() })
    .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: t("validation.passwordMismatch") });
  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  const close = () => {
    reset(EMPTY);
    setPassword.reset();
    onClose();
  };

  const onSubmit = ({ password }) =>
    setPassword.mutate(
      { id: user.id, password },
      {
        onSuccess: (saved) => {
          toast.success(t(user.status === "invited" ? "users.setPassword.doneActivated" : "users.setPassword.done", { name: saved.name }), {
            duration: 8000,
          });
          close();
        },
        onError: (error) => setError(error.code === "WEAK_PASSWORD" ? "password" : "root", { message: errorMessage(error) }),
      },
    );

  return (
    <Dialog
      open={Boolean(user)}
      onClose={close}
      title={t("users.setPassword.title", { name: user?.name ?? "" })}
      description={t("users.setPassword.description")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        {/* Lets password managers file the new password under that admin */}
        <input type="text" name="username" autoComplete="username" value={user?.email ?? ""} readOnly hidden />
        <Field label={t("auth.newPassword")} htmlFor="set-password" error={errors.password?.message}>
          <Input
            id="set-password"
            type="password"
            dir="ltr"
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            aria-describedby="set-password-rules"
            {...register("password")}
          />
        </Field>
        <PasswordRules id="set-password-rules" value={watch("password")} />
        <Field label={t("auth.confirmPassword")} htmlFor="set-password-confirm" error={errors.confirmPassword?.message}>
          <Input
            id="set-password-confirm"
            type="password"
            dir="ltr"
            autoComplete="new-password"
            aria-invalid={!!errors.confirmPassword}
            {...register("confirmPassword")}
          />
        </Field>
        <p className="rounded-[var(--radius-control)] border border-line bg-paper/60 px-3 py-2 text-[13px] text-muted">{t("users.add.shareHint")}</p>
        {errors.root && (
          <p role="alert" className="text-sm text-danger">
            {errors.root.message}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={setPassword.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={setPassword.isPending}>
            {t("users.setPassword.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
