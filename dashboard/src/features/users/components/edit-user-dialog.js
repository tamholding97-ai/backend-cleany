"use client";

import { useEffect } from "react";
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
import { useUpdateUser } from "../hooks/use-users";
import { inviteToast } from "./invite-toast";

const FIELD_ERRORS = { EMAIL_ALREADY_EXISTS: "email", INVALID_EMAIL: "email" };

/** Correct an admin's name or email. An invited admin with a new email gets the invite there. */
export function EditUserDialog({ user, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const update = useUpdateUser();

  const schema = z.object({
    name: z.string().trim().min(2, t("validation.required")),
    email: z.string().trim().min(1, t("validation.required")).email(t("validation.email")),
  });
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { name: "", email: "" } });

  useEffect(() => {
    if (user) reset({ name: user.name, email: user.email });
  }, [user, reset]);

  const close = () => {
    update.reset();
    onClose();
  };

  const onSubmit = (values) => {
    const changes = {
      ...(values.name !== user.name ? { name: values.name } : {}),
      ...(values.email.toLowerCase() !== user.email.toLowerCase() ? { email: values.email } : {}),
    };
    if (!Object.keys(changes).length) return close();
    update.mutate(
      { id: user.id, ...changes },
      {
        onSuccess: (saved) => {
          if (saved.inviteDelivery) inviteToast(t, saved);
          else toast.success(t("users.edit.saved", { name: saved.name }));
          close();
        },
        onError: (error) => setError(FIELD_ERRORS[error.code] ?? "root", { message: errorMessage(error) }),
      },
    );
  };

  return (
    <Dialog
      open={Boolean(user)}
      onClose={close}
      title={t("users.edit.title")}
      description={user?.status === "invited" ? t("users.edit.invitedHint") : t("users.edit.description")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <Field label={t("users.fields.name")} htmlFor="edit-user-name" error={errors.name?.message}>
          <Input id="edit-user-name" autoComplete="off" aria-invalid={!!errors.name} {...register("name")} />
        </Field>
        <Field label={t("users.fields.email")} htmlFor="edit-user-email" error={errors.email?.message}>
          <Input id="edit-user-email" type="email" dir="ltr" autoComplete="off" aria-invalid={!!errors.email} {...register("email")} />
        </Field>
        {errors.root && (
          <p role="alert" className="text-sm text-danger">
            {errors.root.message}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={update.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={update.isPending} disabled={!isDirty}>
            {t("common.saveChanges")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
