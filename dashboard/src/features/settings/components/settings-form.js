"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAuth } from "@/features/auth/auth-provider";
import { cn } from "@/lib/cn";
import { FEATURES } from "@/lib/features";
import { useUpdateSettings } from "../hooks/use-settings";

export function SettingsForm({ settings }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const update = useUpdateSettings();
  const { can, isSuperAdmin } = useAuth();
  const canManage = can("settings.manage");
  const [confirm, confirmDialog] = useConfirm();

  const schema = z.object({
    organizationName: z.string().trim().min(2, t("validation.required")),
    supportEmail: z.string().trim().email(t("validation.email")),
    defaultLocale: z.enum(["en", "ar"]),
    sessionTimeoutMinutes: z.coerce.number().int().min(15, t("validation.min", { min: 15 })).max(1440, t("validation.max", { max: 1440 })),
    requireAdminTwoFactor: z.boolean(),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(schema), defaultValues: settings });

  const onSubmit = async (values) => {
    if (!(await confirm({ title: t("confirm.settings.title"), description: t("confirm.settings.description"), confirmLabel: t("common.saveChanges") }))) return;
    update.mutate(values, {
      onSuccess: (saved) => {
        reset(saved);
        toast.success(t("settings.saved"));
      },
      onError: (err) => toast.error(errorMessage(err)),
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <fieldset disabled={!canManage} className="grid gap-5 p-5 disabled:opacity-70 sm:grid-cols-2">
        <Field label={t("settings.fields.organizationName")} htmlFor="organizationName" error={errors.organizationName?.message}>
          <Input id="organizationName" aria-invalid={!!errors.organizationName} {...register("organizationName")} />
        </Field>
        <Field label={t("settings.fields.supportEmail")} htmlFor="supportEmail" error={errors.supportEmail?.message}>
          <Input id="supportEmail" type="email" dir="ltr" aria-invalid={!!errors.supportEmail} {...register("supportEmail")} />
        </Field>
        <Field label={t("settings.fields.defaultLocale")} htmlFor="defaultLocale" hint={t("settings.hints.defaultLocale")}>
          <Select id="defaultLocale" {...register("defaultLocale")}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </Select>
        </Field>
        <Field
          label={t("settings.fields.sessionTimeout")}
          htmlFor="sessionTimeoutMinutes"
          error={errors.sessionTimeoutMinutes?.message}
          hint={t("settings.hints.sessionTimeout")}
        >
          <Input id="sessionTimeoutMinutes" type="number" inputMode="numeric" aria-invalid={!!errors.sessionTimeoutMinutes} {...register("sessionTimeoutMinutes")} />
        </Field>
        {FEATURES.adminTwoFactor && (
          <label className={cn("flex items-start gap-2.5 text-sm sm:col-span-2", !isSuperAdmin && "opacity-70")}>
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-brand)]" disabled={!isSuperAdmin} {...register("requireAdminTwoFactor")} />
            <span>
              {t("settings.fields.requireAdminTwoFactor")}
              <span className="text-muted block text-[13px]">{t(isSuperAdmin ? "settings.hints.requireAdminTwoFactor" : "settings.hints.superAdminOnly")}</span>
            </span>
          </label>
        )}
      </fieldset>
      {canManage && (
        <div className="flex justify-end gap-2 border-t border-line px-5 py-4">
          <Button variant="secondary" disabled={!isDirty || update.isPending} onClick={() => reset()}>
            {t("common.discard")}
          </Button>
          <Button type="submit" disabled={!isDirty} loading={update.isPending}>
            {t("common.saveChanges")}
          </Button>
        </div>
      )}
      {confirmDialog}
    </form>
  );
}
