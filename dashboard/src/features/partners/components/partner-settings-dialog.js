"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, controlClass } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { usePartnerSettings, useSavePartnerSettings } from "../hooks/use-partners";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Partners -> Applications -> Settings: who is emailed when a company acts, and the agreement's default terms */
export function PartnerSettingsDialog({ onClose }) {
  const t = useTranslations("partners.settings");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canEdit = can("applications.manage");
  const { data, isPending } = usePartnerSettings();
  const save = useSavePartnerSettings();
  const [v, setV] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (data && !v)
      setV({
        emails: data.notifyEmails.join("\n"),
        commissionPct: String(data.defaultTerms.commissionPct),
        settlementDays: String(data.defaultTerms.settlementDays),
        noticeDays: String(data.defaultTerms.noticeDays),
        termMonths: String(data.defaultTerms.termMonths),
      });
  }, [data, v]);

  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    const emails = v.emails
      .split(/[\s,;]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (emails.some((x) => !EMAIL.test(x))) return setError(t("badEmail"));
    if (emails.length > 10) return setError(t("tooManyEmails"));
    const n = (x) => Number(String(x).replace(",", "."));
    const terms = { commissionPct: n(v.commissionPct), settlementDays: n(v.settlementDays), noticeDays: n(v.noticeDays), termMonths: n(v.termMonths) };
    if (!(terms.commissionPct >= 0 && terms.commissionPct <= 100)) return setError(t("badCommission"));
    if (![terms.settlementDays, terms.noticeDays].every((d) => Number.isInteger(d) && d >= 0 && d <= 365) || !(Number.isInteger(terms.termMonths) && terms.termMonths >= 1 && terms.termMonths <= 120)) return setError(t("badDays"));
    save.mutate(
      { notifyEmails: emails, defaultTerms: terms },
      {
        onSuccess: () => {
          toast.success(t("saved"));
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  return (
    <Dialog open onClose={onClose} title={t("title")} description={t("description")} closeLabel={tc("close")} wide>
      {isPending || !v ? (
        <div className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label={t("emails")} htmlFor="ps-emails" hint={t("emailsHint")}>
            <textarea id="ps-emails" dir="ltr" rows={3} disabled={!canEdit} className={cn(controlClass, "h-auto py-2 leading-relaxed")} value={v.emails} onChange={set("emails")} />
          </Field>
          <div>
            <p className="text-ink text-sm font-semibold">{t("terms")}</p>
            <p className="text-muted text-[13px]">{t("termsHint")}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label={t("commission")} htmlFor="ps-pct">
              <Input id="ps-pct" inputMode="decimal" dir="ltr" disabled={!canEdit} value={v.commissionPct} onChange={set("commissionPct")} />
            </Field>
            <Field label={t("settlement")} htmlFor="ps-days">
              <Input id="ps-days" inputMode="numeric" dir="ltr" disabled={!canEdit} value={v.settlementDays} onChange={set("settlementDays")} />
            </Field>
            <Field label={t("notice")} htmlFor="ps-notice">
              <Input id="ps-notice" inputMode="numeric" dir="ltr" disabled={!canEdit} value={v.noticeDays} onChange={set("noticeDays")} />
            </Field>
            <Field label={t("term")} htmlFor="ps-term">
              <Input id="ps-term" inputMode="numeric" dir="ltr" disabled={!canEdit} value={v.termMonths} onChange={set("termMonths")} />
            </Field>
          </div>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              {canEdit ? tc("cancel") : tc("close")}
            </Button>
            {canEdit && (
              <Button type="submit" loading={save.isPending}>
                {tc("save")}
              </Button>
            )}
          </div>
        </form>
      )}
    </Dialog>
  );
}
