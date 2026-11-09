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
import { controlClass, Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useCreateRole, useUpdateRole } from "../hooks/use-roles";

const EMPTY = { nameEn: "", nameAr: "", descriptionEn: "", descriptionAr: "", isActive: true, copyPermissionsFrom: "" };

/** Add (role = null) or edit a role. A new role can start with another role's permissions. */
export function RoleDialog({ open, role, roles, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const create = useCreateRole();
  const update = useUpdateRole();
  const mutation = role ? update : create;

  const schema = z.object({
    nameEn: z.string().trim().min(2, t("validation.required")).max(60, t("validation.maxLength", { max: 60 })),
    nameAr: z.string().trim().min(2, t("validation.required")).max(60, t("validation.maxLength", { max: 60 })),
    descriptionEn: z.string().trim().max(300, t("validation.maxLength", { max: 300 })),
    descriptionAr: z.string().trim().max(300, t("validation.maxLength", { max: 300 })),
    isActive: z.boolean(),
    copyPermissionsFrom: z.string(),
  });
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (!open) return;
    reset(
      role
        ? { nameEn: role.nameEn, nameAr: role.nameAr, descriptionEn: role.descriptionEn, descriptionAr: role.descriptionAr, isActive: role.isActive, copyPermissionsFrom: "" }
        : EMPTY,
    );
  }, [open, role, reset]);

  const close = () => {
    mutation.reset();
    onClose();
  };

  const onSubmit = ({ copyPermissionsFrom, isActive, ...values }) => {
    const payload = role
      ? { ...values, ...(role.isActive !== isActive ? { isActive } : {}) }
      : { ...values, isActive, ...(copyPermissionsFrom ? { copyPermissionsFrom } : {}) };
    mutation.mutate(role ? { id: role.id, ...payload } : payload, {
      onSuccess: (saved) => {
        toast.success(t(role ? "roles.editDialog.saved" : "roles.add.saved", { name: saved.name }));
        close();
      },
      onError: (error) => setError("root", { message: errorMessage(error) }),
    });
  };

  const textarea = cn(controlClass, "h-auto min-h-16 py-2");

  return (
    <Dialog
      open={open}
      onClose={close}
      title={role ? t("roles.editDialog.title", { name: role.name }) : t("roles.add.title")}
      description={role ? undefined : t("roles.add.description")}
      closeLabel={t("common.close")}
      wide
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("roles.fields.nameEn")} htmlFor="role-name-en" error={errors.nameEn?.message}>
            <Input id="role-name-en" dir="ltr" placeholder="Store Manager" aria-invalid={!!errors.nameEn} {...register("nameEn")} />
          </Field>
          <Field label={t("roles.fields.nameAr")} htmlFor="role-name-ar" error={errors.nameAr?.message}>
            <Input id="role-name-ar" dir="rtl" lang="ar" aria-invalid={!!errors.nameAr} {...register("nameAr")} />
          </Field>
          <Field label={t("roles.fields.descriptionEn")} htmlFor="role-desc-en" error={errors.descriptionEn?.message}>
            <textarea id="role-desc-en" dir="ltr" rows={2} className={textarea} {...register("descriptionEn")} />
          </Field>
          <Field label={t("roles.fields.descriptionAr")} htmlFor="role-desc-ar" error={errors.descriptionAr?.message}>
            <textarea id="role-desc-ar" dir="rtl" lang="ar" rows={2} className={textarea} {...register("descriptionAr")} />
          </Field>
        </div>
        {!role && (
          <Field label={t("roles.fields.copyFrom")} htmlFor="role-copy" hint={t("roles.fields.copyFromHint")}>
            <Select id="role-copy" {...register("copyPermissionsFrom")}>
              <option value="">{t("roles.fields.copyNone")}</option>
              {roles
                .filter((r) => !r.isSystem)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isActive")} />
          {t("roles.fields.isActive")}
        </label>

        {errors.root && (
          <p role="alert" className="text-danger text-sm">
            {errors.root.message}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {role ? t("roles.editDialog.submit") : t("roles.add.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
