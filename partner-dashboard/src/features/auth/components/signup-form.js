"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { authService } from "@/services/auth.service";
import { newPasswordField, PasswordRules } from "./password-rules";
import { VerifyCodeStep } from "./verify-code-step";

/** Create a company account: email, password and the language for emails; then the code sent to the email. */
export function SignupForm() {
  const t = useTranslations();
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const [pending, setPending] = useState(null);
  const create = useMutation({ mutationFn: (body) => authService.register(body) });

  const schema = z.object({
    email: z.string().trim().min(1, t("validation.required")).email(t("validation.email")),
    password: newPasswordField(t),
    lang: z.enum(["en", "ar"]),
  });
  const {
    register,
    handleSubmit,
    setError,
    watch,
    setValue,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { email: "", password: "", lang: locale } });
  const lang = watch("lang");

  const onSubmit = (values) =>
    create.mutate(values, {
      onSuccess: (result) => setPending(result),
      onError: (error) => {
        if (error.code === "WEAK_PASSWORD") setError("password", { message: t("validation.weakPassword") });
        else setError("root", { message: errorMessage(error) });
      },
    });

  if (pending) return <VerifyCodeStep pending={pending} onRestart={() => setPending(null)} />;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <Field label={t("auth.email")} htmlFor="signup-email" error={errors.email?.message}>
        <Input id="signup-email" type="email" dir="ltr" autoComplete="email" aria-invalid={!!errors.email} {...register("email")} />
      </Field>
      <Field label={t("auth.password")} htmlFor="signup-password" error={errors.password?.message}>
        <Input id="signup-password" type="password" dir="ltr" autoComplete="new-password" aria-invalid={!!errors.password} aria-describedby="signup-rules" {...register("password")} />
      </Field>
      <PasswordRules id="signup-rules" value={watch("password")} />
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">{t("auth.signup.language")}</legend>
        <div className="grid grid-cols-2 gap-2">
          {["en", "ar"].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setValue("lang", value)}
              aria-pressed={lang === value}
              className={cn(
                "h-10 rounded-[var(--radius-control)] border text-sm font-semibold transition-colors",
                lang === value ? "border-brand bg-brand-soft text-brand-strong" : "border-line bg-surface text-ink hover:bg-paper",
              )}
            >
              {value === "en" ? "English" : "العربية"}
            </button>
          ))}
        </div>
      </fieldset>
      {errors.root && (
        <p role="alert" className="rounded-[var(--radius-control)] bg-danger-soft px-3 py-2 text-sm text-danger">
          {errors.root.message}
        </p>
      )}
      <Button type="submit" loading={create.isPending} className="mt-2 w-full">
        {t("auth.signup.submit")}
      </Button>
      <p className="text-center text-sm text-muted">
        {t("auth.signup.haveAccount")}{" "}
        <Link href="/login" className="font-medium text-brand hover:underline">
          {t("auth.signIn")}
        </Link>
      </p>
    </form>
  );
}
