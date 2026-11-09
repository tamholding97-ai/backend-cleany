"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { newPasswordField, PasswordRules } from "@/features/auth/components/password-rules";
import { useRoles } from "@/features/roles/hooks/use-roles";
import { useAddUser } from "../hooks/use-users";

const FIELD_ERRORS = { EMAIL_ALREADY_EXISTS: "email", INVALID_EMAIL: "email", ROLE_NOT_FOUND: "roleId", WEAK_PASSWORD: "password" };
const EMPTY = { name: "", email: "", roleId: "", password: "", confirmPassword: "" };

/** Super admin: add an admin who can sign in right away with the password set here (no invitation email). */
export function AddUserDialog({ open, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const { data: roles = [] } = useRoles({ enabled: open });
  const add = useAddUser();

  const schema = z
    .object({
      name: z.string().trim().min(2, t("validation.required")),
      email: z.string().trim().min(1, t("validation.required")).email(t("validation.email")),
      roleId: z.string().min(1, t("validation.required")),
      password: newPasswordField(t),
      confirmPassword: z.string(),
    })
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
    add.reset();
    onClose();
  };

  const onSubmit = ({ confirmPassword: _confirm, ...values }) =>
    add.mutate(values, {
      onSuccess: (user) => {
        toast.success(t("users.add.done", { name: user.name, email: user.email }), { duration: 8000 });
        close();
      },
      onError: (error) => setError(FIELD_ERRORS[error.code] ?? "root", { message: errorMessage(error) }),
    });

  return (
    <Dialog open={open} onClose={close} title={t("users.add.title")} description={t("users.add.description")} closeLabel={t("common.close")}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <Field label={t("users.fields.name")} htmlFor="add-user-name" error={errors.name?.message}>
          <Input id="add-user-name" autoComplete="off" aria-invalid={!!errors.name} {...register("name")} />
        </Field>
        <Field label={t("users.fields.email")} htmlFor="add-user-email" error={errors.email?.message}>
          <Input id="add-user-email" type="email" dir="ltr" autoComplete="off" aria-invalid={!!errors.email} {...register("email")} />
        </Field>
        <Field label={t("users.fields.role")} htmlFor="add-user-role" error={errors.roleId?.message}>
          <Select id="add-user-role" aria-invalid={!!errors.roleId} {...register("roleId")}>
            <option value="">{t("users.invite.chooseRole")}</option>
            {roles.filter((role) => role.isActive).map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("auth.password")} htmlFor="add-user-password" error={errors.password?.message}>
          <Input
            id="add-user-password"
            type="password"
            dir="ltr"
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            aria-describedby="add-user-rules"
            {...register("password")}
          />
        </Field>
        <PasswordRules id="add-user-rules" value={watch("password")} />
        <Field label={t("auth.confirmPassword")} htmlFor="add-user-confirm" error={errors.confirmPassword?.message}>
          <Input
            id="add-user-confirm"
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
          <Button variant="secondary" onClick={close} disabled={add.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={add.isPending}>
            {t("users.add.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
