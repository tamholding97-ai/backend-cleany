"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { partnerPageUrl } from "@/lib/website";
import { companyHomePath, useCompanyAuth } from "../company-auth-provider";

function makeSchema(t) {
  return z.object({
    email: z.string().min(1, t("validation.required")).email(t("validation.email")),
    password: z.string().min(1, t("validation.required")),
  });
}

/**
 * A partner company's sign-in. There's no sign-up here: companies apply on the website's partner page (or in the
 * Team app), and their first login comes with Cleany's approval (an emailed link to set the password).
 */
export function CompanyLoginForm() {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useCompanyErrorMessage();
  const { login } = useCompanyAuth();
  const signIn = useMutation({ mutationFn: ({ email, password }) => login(email, password) });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(makeSchema(t)), defaultValues: { email: "", password: "" } });

  const onSubmit = (values) =>
    signIn.mutate(values, {
      onSuccess: (result) => router.replace(companyHomePath(result)),
      onError: (error) => {
        if (error.code === "INVALID_CREDENTIALS") setError("password", { message: errorMessage(error) });
        else setError("root", { message: errorMessage(error) });
      },
    });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <Field label={t("company.auth.email")} htmlFor="email" error={errors.email?.message}>
        <Input id="email" type="email" dir="ltr" autoComplete="email" aria-invalid={!!errors.email} {...register("email")} />
      </Field>
      <Field label={t("company.auth.password")} htmlFor="password" error={errors.password?.message}>
        <Input id="password" type="password" dir="ltr" autoComplete="current-password" aria-invalid={!!errors.password} {...register("password")} />
      </Field>
      <Link href="/company/forgot-password" className="-mt-2 self-end text-[13px] font-medium text-brand hover:underline">
        {t("company.auth.forgotLink")}
      </Link>

      {errors.root && (
        <p role="alert" className="rounded-[var(--radius-control)] bg-danger-soft px-3 py-2 text-sm text-danger">
          {errors.root.message}
        </p>
      )}

      <Button type="submit" loading={signIn.isPending} className="mt-2 w-full">
        {t("company.auth.signIn")}
      </Button>

      <p className="mt-4 text-center text-[13px] text-muted">
        {t("company.auth.apply.notPartner")}{" "}
        <a href={partnerPageUrl(locale)} className="font-semibold text-brand hover:underline">
          {t("company.auth.apply.link")}
        </a>
      </p>
    </form>
  );
}
