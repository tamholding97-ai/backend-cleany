"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertTriangle, Check, Copy, Download, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAuth } from "@/features/auth/auth-provider";
import { authService } from "@/services/auth.service";

/**
 * Account -> Two-step verification: the signed-in admin turns it on (scan the QR code with an
 * authenticator app, enter a code, keep the backup codes), makes new backup codes, or turns it off.
 * When Settings require it, this is the only page that opens until it's on.
 */
export function SecurityView() {
  const t = useTranslations("account");
  const { user, refresh } = useAuth();
  const on = Boolean(user?.twoFactorEnabled);
  const [setup, setSetup] = useState(null); // { secret, otpauthUri, qr }
  const [codes, setCodes] = useState(null); // backup codes, shown once
  const [askPassword, setAskPassword] = useState(null); // "disable" | "codes"
  const errorMessage = useErrorMessage();

  const start = async () => {
    try {
      const s = await authService.twoFactorSetup();
      setSetup({ ...s, qr: await QRCode.toDataURL(s.otpauthUri, { margin: 1, width: 220 }) });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {user?.twoFactorSetupRequired && (
        <div className="bg-warning-soft text-ink mb-5 flex items-start gap-3 rounded-xl px-4 py-3 text-sm">
          <AlertTriangle className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />
          {t("required")}
        </div>
      )}

      <Panel className="max-w-2xl p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-ink flex items-center gap-2 font-semibold">
            <ShieldCheck className="size-5" aria-hidden />
            {t("twoFactor")}
          </h2>
          <Badge tone={on ? "success" : "neutral"} dot>
            {on ? t("on") : t("off")}
          </Badge>
        </div>

        {codes ? (
          <BackupCodes codes={codes} onDone={() => setCodes(null)} />
        ) : on ? (
          <div className="flex flex-col gap-4">
            <p className="text-muted text-sm">{t("onText")}</p>
            {user.backupCodesLeft !== null && (
              <p className={user.backupCodesLeft <= 3 ? "text-warning text-sm font-medium" : "text-muted text-sm"}>{t("codesLeft", { count: user.backupCodesLeft })}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setAskPassword("codes")}>
                <KeyRound className="size-4" aria-hidden />
                {t("newCodes")}
              </Button>
              <Button variant="secondary" className="text-danger" onClick={() => setAskPassword("disable")}>
                <ShieldOff className="size-4" aria-hidden />
                {t("turnOff")}
              </Button>
            </div>
          </div>
        ) : setup ? (
          <SetupSteps
            setup={setup}
            onEnabled={async (backupCodes) => {
              setSetup(null);
              setCodes(backupCodes);
              await refresh();
            }}
          />
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-muted text-sm">{t("offText")}</p>
            <Button className="self-start" onClick={start}>
              {t("turnOn")}
            </Button>
          </div>
        )}
      </Panel>

      <PasswordDialog
        action={askPassword}
        onClose={() => setAskPassword(null)}
        onDone={async (result) => {
          setAskPassword(null);
          if (result.backupCodes) setCodes(result.backupCodes);
          else toast.success(t("turnedOff"));
          await refresh();
        }}
      />
    </>
  );
}

function SetupSteps({ setup, onEnabled }) {
  const t = useTranslations("account");
  const errorMessage = useErrorMessage();
  const [code, setCode] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const enable = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { backupCodes } = await authService.twoFactorEnable(code);
      toast.success(t("turnedOn"));
      await onEnabled(backupCodes);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={enable} className="flex flex-col gap-5">
      <ol className="text-ink flex list-decimal flex-col gap-1 ps-5 text-sm">
        <li>{t("step1")}</li>
        <li>{t("step2")}</li>
        <li>{t("step3")}</li>
      </ol>
      <div className="flex flex-wrap items-center gap-5">
        {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL made here */}
        <img src={setup.qr} alt={t("qrAlt")} width={180} height={180} className="border-line rounded-lg border bg-white p-2" />
        <div className="min-w-0 flex-1">
          <p className="text-muted text-[13px]">{t("manual")}</p>
          <p className="bg-paper text-ink mt-1 rounded-md px-3 py-2 font-mono text-[13px] break-all" dir="ltr">
            {setup.secret.match(/.{1,4}/g).join(" ")}
          </p>
        </div>
      </div>
      <Field label={t("codeLabel")} htmlFor="setup-code" error={error}>
        <Input
          id="setup-code"
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          className="max-w-48 text-center font-mono text-lg tracking-[0.3em]"
          aria-invalid={Boolean(error)}
        />
      </Field>
      <Button type="submit" loading={busy} disabled={code.length !== 6} className="self-start">
        {t("confirm")}
      </Button>
    </form>
  );
}

/** The backup codes, shown once: copy or download them, then done. */
function BackupCodes({ codes, onDone }) {
  const t = useTranslations("account");
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => setCopied(false), [codes]);
  const text = codes.join("\n");
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${t("codesFileTitle")}\n\n${text}\n`], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "backup-codes.txt" });
    a.click();
    URL.revokeObjectURL(url);
    setSaved(true);
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink text-sm font-medium">{t("codesTitle")}</p>
      <p className="text-muted text-sm">{t("codesText")}</p>
      <ul className="bg-paper grid grid-cols-2 gap-2 rounded-lg p-4 font-mono text-sm sm:grid-cols-5" dir="ltr">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(text).catch(() => {});
            setCopied(true);
            setSaved(true);
          }}
        >
          {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          {copied ? t("copied") : t("copy")}
        </Button>
        <Button variant="secondary" onClick={download}>
          <Download className="size-4" aria-hidden />
          {t("download")}
        </Button>
        <Button onClick={onDone} disabled={!saved}>
          {t("savedThem")}
        </Button>
      </div>
    </div>
  );
}

function PasswordDialog({ action, onClose, onDone }) {
  const t = useTranslations("account");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setPassword("");
    setError(null);
  }, [action]);
  if (!action) return null;
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(action === "disable" ? await authService.twoFactorDisable(password) : await authService.newBackupCodes(password));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={action === "disable" ? t("turnOff") : t("newCodes")} description={action === "disable" ? t("turnOffText") : t("newCodesText")} closeLabel={tc("close")}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("password")} htmlFor="confirm-password" error={error}>
          <Input id="confirm-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(error)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" variant={action === "disable" ? "danger" : "primary"} loading={busy} disabled={!password}>
            {action === "disable" ? t("turnOff") : t("newCodes")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
