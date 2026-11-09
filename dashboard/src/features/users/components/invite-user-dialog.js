"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRoles } from "@/features/roles/hooks/use-roles";
import { useInviteUser } from "../hooks/use-users";
import { inviteToast } from "./invite-toast";

const FIELD_ERRORS = { EMAIL_ALREADY_EXISTS: "email", INVALID_EMAIL: "email", ROLE_NOT_FOUND: "roleId" };

export function InviteUserDialog({ open, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const { data: roles = [] } = useRoles();
  const invite = useInviteUser();

  const schema = z.object({
    name: z.string().trim().min(2, t("validation.required")),
    email: z.string().trim().min(1, t("validation.required")).email(t("validation.email")),
    roleId: z.string().min(1, t("validation.required")),
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { name: "", email: "", roleId: "" } });

  const close = () => {
    reset();
    invite.reset();
    onClose();
  };

  const onSubmit = (values) =>
    invite.mutate(values, {
      onSuccess: (user) => {
        inviteToast(t, user);
        close();
      },
      onError: (error) => {
        const field = FIELD_ERRORS[error.code];
        setError(field ?? "root", { message: errorMessage(error) });
      },
    });

  return (
    <Dialog open={open} onClose={close} title={t("users.invite.title")} description={t("users.invite.description")} closeLabel={t("common.close")}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <Field label={t("users.fields.name")} htmlFor="invite-name" error={errors.name?.message}>
          <Input id="invite-name" autoComplete="off" aria-invalid={!!errors.name} {...register("name")} />
        </Field>
        <Field label={t("users.fields.email")} htmlFor="invite-email" error={errors.email?.message}>
          <Input id="invite-email" type="email" dir="ltr" autoComplete="off" aria-invalid={!!errors.email} {...register("email")} />
        </Field>
        <Field label={t("users.fields.role")} htmlFor="invite-role" error={errors.roleId?.message}>
          <Select id="invite-role" aria-invalid={!!errors.roleId} {...register("roleId")}>
            <option value="">{t("users.invite.chooseRole")}</option>
            {roles.filter((role) => role.isActive).map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </Select>
        </Field>

        {errors.root && <p role="alert" className="text-sm text-danger">{errors.root.message}</p>}

        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={invite.isPending}>
            {t("users.invite.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
