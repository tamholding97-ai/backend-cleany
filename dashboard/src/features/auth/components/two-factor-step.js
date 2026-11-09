"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { useVerifyTwoFactor } from "../hooks/use-login";

/**
 * Sign-in, step 2 (two-step verification on): the 6-digit code from the authenticator app, or a backup
 * code. The challenge lasts 5 minutes; after that, back to the password.
 */
export function TwoFactorStep({ challenge, onRestart }) {
  const t = useTranslations("auth.twoFactor");
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const verify = useVerifyTwoFactor();
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [error, setError] = useState(null);

  const submit = (e) => {
    e.preventDefault();
    setError(null);
    verify.mutate(
      { challengeToken: challenge.challengeToken, code: code.trim() },
      {
        onSuccess: (me) => {
          if (me.backupCodesLeftAfterSignIn !== null && me.backupCodesLeftAfterSignIn !== undefined) {
            toast.warning(t("backupUsed", { count: me.backupCodesLeftAfterSignIn }));
          }
          router.replace("/dashboard");
        },
        onError: (err) => {
          if (err.code === "TWO_FACTOR_CHALLENGE_EXPIRED") return onRestart();
          setError(errorMessage(err));
        },
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <span className="bg-brand-soft text-brand grid size-10 shrink-0 place-items-center rounded-full">
          <ShieldCheck className="size-5" aria-hidden />
        </span>
        <div>
          <h2 className="text-ink font-semibold">{t("title")}</h2>
          <p className="text-muted text-[13.5px]">{useBackup ? t("backupHint") : t("hint")}</p>
        </div>
      </div>
      <Field label={useBackup ? t("backupLabel") : t("codeLabel")} htmlFor="two-factor-code" error={error}>
        <Input
          id="two-factor-code"
          autoFocus
          dir="ltr"
          autoComplete="one-time-code"
          inputMode={useBackup ? "text" : "numeric"}
          maxLength={useBackup ? 12 : 6}
          placeholder={useBackup ? "7KQ2-9XMA" : "123456"}
          value={code}
          onChange={(e) => setCode(useBackup ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ""))}
          aria-invalid={Boolean(error)}
          className="text-center font-mono text-lg tracking-[0.3em]"
        />
      </Field>
      <Button type="submit" loading={verify.isPending} disabled={useBackup ? code.trim().length < 8 : code.length !== 6} className="w-full">
        {t("verify")}
      </Button>
      <div className="flex items-center justify-between text-[13px]">
        <button
          type="button"
          className="text-brand cursor-pointer font-medium hover:underline"
          onClick={() => {
            setUseBackup((v) => !v);
            setCode("");
            setError(null);
          }}
        >
          {useBackup ? t("useApp") : t("useBackup")}
        </button>
        <button type="button" className="text-muted hover:text-ink cursor-pointer" onClick={onRestart}>
          {t("back")}
        </button>
      </div>
    </form>
  );
}
