"use client";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { emailField, NAME_MAX, nameField, phoneField } from "@/lib/validation";
import { useUpdateMember } from "../hooks/use-members";

// Errors the API ties to one field
const FIELD_ERRORS = {
  INVALID_EMAIL: "email",
  MEMBER_EMAIL_EXISTS: "email",
  EMAIL_OR_PHONE_REQUIRED: "email",
  MEMBER_PHONE_EXISTS: "phone",
};

/** Edits a member's name, email and mobile number. Status changes are separate (Change status). */
export function MemberDialog({ member, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const open = Boolean(member);
  const update = useUpdateMember();

  // App sign-ups may have only an email or only a mobile number; at least one is needed
  const schema = z
    .object({
      name: nameField(t),
      email: z.union([z.literal(""), emailField(t)]),
      phone: phoneField(t, { optional: true }),
    })
    .refine((v) => v.email || v.phone, { path: ["email"], message: t("members.emailOrPhone") });

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (!member) return;
    reset({ name: member.name, email: member.email ?? "", phone: member.phone ?? "" });
  }, [member, reset]);

  const close = () => {
    update.reset();
    onClose();
  };

  const onSubmit = (values) =>
    update.mutate(
      { id: member.id, ...values },
      {
        onSuccess: (saved) => {
          toast.success(t("members.edit.saved", { name: saved.name }));
          close();
        },
        onError: (error) => setError(FIELD_ERRORS[error.code] ?? "root", { message: errorMessage(error) }),
      },
    );

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("members.edit.title")}
      description={t("members.edit.description")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <Field label={t("members.fields.name")} htmlFor="m-name" error={errors.name?.message}>
          <Input id="m-name" autoComplete="off" maxLength={NAME_MAX} aria-invalid={!!errors.name} {...register("name")} />
        </Field>
        <Field label={t("members.fields.email")} htmlFor="m-email" error={errors.email?.message}>
          <Input id="m-email" type="email" dir="ltr" autoComplete="off" aria-invalid={!!errors.email} {...register("email")} />
        </Field>
        <Field label={t("members.fields.phone")} htmlFor="m-phone" error={errors.phone?.message}>
          <Controller
            name="phone"
            control={control}
            render={({ field }) => (
              <PhoneInput
                id="m-phone"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                invalid={!!errors.phone}
              />
            )}
          />
        </Field>

        {errors.root && <p role="alert" className="text-sm text-danger">{errors.root.message}</p>}

        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={update.isPending}>
            {t("members.edit.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
