"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { companyHomePath, useCompanyAuth } from "../company-auth-provider";
import { VerifyCodeStep } from "./verify-code-step";

function makeSchema(t) {
  return z.object({
    email: z.string().min(1, t("validation.required")).email(t("validation.email")),
    password: z.string().min(1, t("validation.required")),
  });
}

export function CompanyLoginForm() {
  const t = useTranslations();
  const router = useRouter();
  const errorMessage = useCompanyErrorMessage();
  const { login } = useCompanyAuth();
  const signIn = useMutation({ mutationFn: ({ email, password }) => login(email, password) });
  // Signed up but the email wasn't confirmed yet: a new code went out, the code screen comes next
  const [pending, setPending] = useState(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(makeSchema(t)), defaultValues: { email: "", password: "" } });

  const onSubmit = (values) =>
    signIn.mutate(values, {
      onSuccess: (result) => {
        if (result?.unverified) return setPending(result);
        router.replace(companyHomePath(result));
      },
      onError: (error) => {
        if (error.code === "INVALID_CREDENTIALS") setError("password", { message: errorMessage(error) });
        else setError("root", { message: errorMessage(error) });
      },
    });

  if (pending) return <VerifyCodeStep pending={pending} onRestart={() => setPending(null)} />;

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

      <div className="mt-6 rounded-[var(--radius-panel)] border border-line bg-surface p-4">
        <p className="text-sm font-semibold">{t("company.auth.signup.newHere")}</p>
        <p className="mt-0.5 text-[13px] text-muted">{t("company.auth.signup.newHereSub")}</p>
        <Link href="/company/signup" className="mt-3 inline-flex h-9 items-center rounded-full border border-line px-4 text-[13px] font-semibold text-ink hover:bg-paper">
          {t("company.auth.signup.create")}
        </Link>
      </div>
    </form>
  );
}
