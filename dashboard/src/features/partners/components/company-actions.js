"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, controlClass } from "@/components/ui/input";
import { useAuth } from "@/features/auth/auth-provider";
import { useCatalogue } from "@/features/catalogue/hooks/use-catalogue";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useCompanyCategories, useCompanyStep, useCompanyTerms, usePartnerSettings } from "../hooks/use-partners";
import { pickName } from "../partners-ui";

const textarea = cn(controlClass, "h-auto min-h-24 py-2 leading-relaxed");
/** Today in Qatar, "2026-11-10" */
const qatarToday = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const num = (v) => Number(String(v ?? "").trim().replace(",", "."));

/**
 * The steps Cleany's team can take on a company page, as buttons, in the order they usually come. The page
 * (`detail.can`) says which are open from where the company stands; the admin's permissions say who may.
 */
export function useCompanyActions(detail) {
  const t = useTranslations("partners.actions");
  const { can } = useAuth();
  const step = useCompanyStep();
  const errorMessage = useErrorMessage();
  const [confirm, confirmDialog] = useConfirm();
  const [dialog, setDialog] = useState(null);
  const c = detail.company;
  const id = c.id;
  const apps = can("applications.manage");
  const companies = can("companies.manage");
  const open = detail.can;
  const sentAt = detail.profile.sentAt;

  const run = (stepName, body, done) =>
    step.mutateAsync({ id, step: stepName, body }).then(
      () => toast.success(t(`done.${done}`)),
      (err) => {
        toast.error(errorMessage(err));
        throw err;
      },
    );
  const ask = async (key, stepName, body) => {
    if (!(await confirm({ title: t(`confirm.${key}.title`), description: t(`confirm.${key}.text`), confirmLabel: t(`confirm.${key}.button`) }))) return;
    await run(stepName, body, key).catch(() => {});
  };

  // [key, label, onClick, primary?, danger?]
  const list = [];
  const add = (key, onClick, { primary = false, danger = false } = {}) => list.push({ key, label: t(key), onClick, primary, danger });
  if (apps) {
    if (open.startReview) add("startReview", () => run("review", {}, "startReview").catch(() => {}), { primary: true });
    if (open.approve) add("approve", () => setDialog({ kind: "message", key: "approve", step: "approve", optional: true }), { primary: c.partnerStatus !== "submitted" });
    if (open.requestInfo) add("requestInfo", () => setDialog({ kind: "message", key: "requestInfo", step: "request-info" }));
    if (open.sendAgreement) add(detail.agreement && detail.agreement.status !== "verified" ? "sendAgain" : "sendAgreement", () => setDialog({ kind: "agreement" }), { primary: c.partnerStatus === "approved" });
    // Cleany Mart step 6: an updated agreement (the Cleany Mart annex for a shop added later, new terms) for a company whose agreement is in force
    if (open.sendUpdate) add(detail.agreement?.update ? "sendUpdateAgain" : "sendUpdate", () => setDialog({ kind: "agreement", update: true }), { primary: Boolean(detail.annex?.needed) && !detail.agreement?.update });
    if (open.startVerification) add("startVerification", () => run("agreement/review", {}, "startVerification").catch(() => {}));
    if (open.verify) add("verify", () => setDialog({ kind: "verify" }), { primary: true });
    if (open.corrections) add("corrections", () => setDialog({ kind: "message", key: "corrections", step: "agreement/corrections" }));
  }
  if (companies) {
    if (open.publishProfile) add("publishProfile", () => ask("publishProfile", "profile/publish", { sentAt }), { primary: true });
    if (open.returnProfile) add("returnProfile", () => setDialog({ kind: "message", key: "returnProfile", step: "profile/return", extra: { sentAt } }));
    if (open.publishChanges) add("publishChanges", () => ask("publishChanges", "profile/publish", { sentAt }), { primary: !open.publishProfile });
    if (open.returnChanges) add("returnChanges", () => setDialog({ kind: "message", key: "returnChanges", step: "profile/return", extra: { sentAt } }));
    if (open.activate) add("activate", () => ask("activate", "activate", {}), { primary: true });
    if (open.reinstate) add("reinstate", () => ask("reinstate", "reinstate", {}), { primary: true });
  }
  // Invited by Cleany and not applied yet: the invitation can go again (Super admin and Admin)
  if (can("companies.add") && detail.invited) add("resendInvite", () => setDialog({ kind: "message", key: "resendInvite", step: "invite", optional: true }), { primary: true });
  if (apps && open.decline) add("decline", () => setDialog({ kind: "message", key: "decline", step: "decline", optional: true, danger: true }), { danger: true });
  if (companies && open.suspend) add("suspend", () => setDialog({ kind: "message", key: "suspend", step: "suspend", field: "reason", danger: true }), { danger: true });

  const dialogs = (
    <>
      {confirmDialog}
      {dialog?.kind === "message" && <MessageDialog spec={dialog} company={c} onClose={() => setDialog(null)} run={run} />}
      {dialog?.kind === "agreement" && <SendAgreementDialog detail={detail} update={Boolean(dialog.update)} onClose={() => setDialog(null)} run={run} />}
      {dialog?.kind === "verify" && <VerifyDialog detail={detail} onClose={() => setDialog(null)} run={run} />}
      {dialog?.kind === "terms" && <TermsDialog detail={detail} onClose={() => setDialog(null)} />}
      {dialog?.kind === "categories" && <CategoriesDialog detail={detail} onClose={() => setDialog(null)} />}
    </>
  );
  return {
    actions: list,
    dialogs,
    busy: step.isPending,
    /** Open one of the dialogs from elsewhere on the page (the terms, the categories, the agreement) */
    open: setDialog,
    canChangeTerms: companies && open.changeTerms,
    canChangeCategories: companies,
  };
}

/** The action buttons: the main step first */
export function ActionButtons({ actions, busy, className }) {
  if (!actions.length) return null;
  const ordered = [...actions.filter((a) => a.primary), ...actions.filter((a) => !a.primary && !a.danger), ...actions.filter((a) => a.danger)];
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {ordered.map((a) => (
        <Button
          key={a.key}
          variant={a.primary ? "primary" : "secondary"}
          disabled={busy}
          onClick={a.onClick}
          className={a.danger ? "text-danger hover:bg-danger-soft border-danger/30" : undefined}
        >
          {a.label}
        </Button>
      ))}
    </div>
  );
}

/** A step with a message to the company: required (a request, corrections, a reason) or optional (approve, decline) */
function MessageDialog({ spec, company, onClose, run }) {
  const t = useTranslations("partners.actions");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [text, setText] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const name = pickName(locale, company.nameEn, company.nameAr) || company.legalName;
  const submit = async (e) => {
    e.preventDefault();
    if (!spec.optional && !text.trim()) return setError(t(`dialog.${spec.key}.required`));
    setSaving(true);
    try {
      await run(spec.step, { ...(spec.extra ?? {}), [spec.field ?? "message"]: text.trim() || undefined }, spec.key);
      onClose();
    } catch {
      setSaving(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={t(`dialog.${spec.key}.title`)} description={t(`dialog.${spec.key}.text`, { company: name })} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t(`dialog.${spec.key}.label`)} htmlFor="step-message" hint={t(spec.optional ? "dialog.optionalHint" : "dialog.companyReads")} error={error}>
          <textarea id="step-message" rows={5} maxLength={spec.field === "reason" ? 500 : 2000} className={textarea} value={text} onChange={(e) => setText(e.target.value)} dir="auto" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" variant={spec.danger ? "danger" : "primary"} loading={saving}>
            {t(`dialog.${spec.key}.button`)}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Send the Cleany Partnership Agreement with this company's terms (the defaults, or the current agreement's). `update`
 * (Mart step 6): an updated one for a company whose agreement is in force, its terms to start with (with the Cleany
 * Mart annex when it runs a shop).
 */
function SendAgreementDialog({ detail, update, onClose, run }) {
  const t = useTranslations("partners.actions.agreement");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { data: settings } = usePartnerSettings();
  const current = detail.agreement?.status !== "verified" ? detail.agreement?.terms : null;
  const base = current ?? (update ? detail.agreement?.terms : null) ?? settings?.defaultTerms ?? { commissionPct: 15, settlementDays: 14, noticeDays: 30, termMonths: 12 };
  const shops = (detail.shops ?? []).filter((s) => s.status !== "closed");
  const shopNames = shops.map((s) => `${pickName(locale, s.nameEn, s.nameAr)} (${s.commissionPct}%)`).join(locale === "ar" ? "، " : ", ");
  const [v, setV] = useState(null);
  const values = v ?? {
    commissionPct: String(base.commissionPct),
    settlementDays: String(base.settlementDays),
    noticeDays: String(base.noticeDays),
    termMonths: String(base.termMonths),
    startDate: current?.startDate && current.startDate >= qatarToday() ? current.startDate : qatarToday(),
    message: "",
  };
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setV({ ...values, [key]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const body = {
      commissionPct: num(values.commissionPct),
      settlementDays: num(values.settlementDays),
      noticeDays: num(values.noticeDays),
      termMonths: num(values.termMonths),
      startDate: values.startDate,
      message: values.message.trim() || undefined,
    };
    if (!(body.commissionPct >= 0 && body.commissionPct <= 100)) return setError(t("badCommission"));
    if (![body.settlementDays, body.noticeDays].every((d) => Number.isInteger(d) && d >= 0 && d <= 365) || !(Number.isInteger(body.termMonths) && body.termMonths >= 1 && body.termMonths <= 120)) return setError(t("badDays"));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) return setError(t("badDate"));
    setSaving(true);
    try {
      await run("agreement", body, update ? "sendUpdate" : "sendAgreement");
      onClose();
    } catch {
      setSaving(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={t(update ? "updateTitle" : "title")} description={t(update ? "updateText" : current ? "replaceText" : "text")} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {shops.length > 0 && (
          <div className="bg-brand-soft text-brand-strong rounded-lg px-3 py-2 text-[13px]">
            <p>{t("withAnnex", { shops: shopNames })}</p>
            {detail.annex?.draft && <p className="text-warning mt-1 font-medium">{t("annexDraft")}</p>}
          </div>
        )}
        {detail.company.offersServices === false && <p className="text-muted text-[13px]">{t("shopOnly")}</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("commission")} htmlFor="ag-pct" hint={t("commissionHint")}>
            <Input id="ag-pct" inputMode="decimal" dir="ltr" value={values.commissionPct} onChange={set("commissionPct")} />
          </Field>
          <Field label={t("settlement")} htmlFor="ag-days" hint={t("settlementHint")}>
            <Input id="ag-days" inputMode="numeric" dir="ltr" value={values.settlementDays} onChange={set("settlementDays")} />
          </Field>
          <Field label={t("start")} htmlFor="ag-start">
            <Input id="ag-start" type="date" dir="ltr" value={values.startDate} onChange={set("startDate")} />
          </Field>
          <Field label={t("notice")} htmlFor="ag-notice">
            <Input id="ag-notice" inputMode="numeric" dir="ltr" value={values.noticeDays} onChange={set("noticeDays")} />
          </Field>
          <Field label={t("term")} htmlFor="ag-term">
            <Input id="ag-term" inputMode="numeric" dir="ltr" value={values.termMonths} onChange={set("termMonths")} />
          </Field>
        </div>
        <Field label={t("message")} htmlFor="ag-message" hint={t("messageHint")}>
          <textarea id="ag-message" rows={3} maxLength={1000} className={textarea} value={values.message} onChange={set("message")} dir="auto" />
        </Field>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={saving}>
            {t("send")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Verify the signed agreement after the three checks */
function VerifyDialog({ detail, onClose, run }) {
  const t = useTranslations("partners.actions.verifyDialog");
  const tc = useTranslations("common");
  const [checks, setChecks] = useState({ details: false, bank: false, signature: false });
  const [saving, setSaving] = useState(false);
  const all = checks.details && checks.bank && checks.signature;
  const d = detail.agreement?.details ?? {};
  const submit = async (e) => {
    e.preventDefault();
    if (!all) return;
    setSaving(true);
    try {
      await run("agreement/verify", { checks }, "verify");
      onClose();
    } catch {
      setSaving(false);
    }
  };
  const box = (key, label) => (
    <label key={key} className="border-line hover:bg-paper/60 flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-brand)]" checked={checks[key]} onChange={(e) => setChecks((s) => ({ ...s, [key]: e.target.checked }))} />
      <span>{label}</span>
    </label>
  );
  return (
    <Dialog open onClose={onClose} title={t("title")} description={t("text")} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        {box("details", t("details", { name: d.legalName ?? "—", cr: d.crNumber ?? "—" }))}
        {box("bank", t("bank", { account: d.accountName ?? "—", iban: d.iban ?? "—" }))}
        {box("signature", t("signature", { name: d.signatoryName ?? "—" }))}
        <p className="text-muted text-[13px]">{t("after", { pct: detail.agreement?.terms.commissionPct ?? 0, days: detail.agreement?.terms.settlementDays ?? 0 })}</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={!all} loading={saving}>
            {t("button")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Change the order fee and payout days of a company whose agreement is verified */
function TermsDialog({ detail, onClose }) {
  const t = useTranslations("partners.actions.terms");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const save = useCompanyTerms();
  const [v, setV] = useState({ commissionPct: String(detail.company.commissionPct ?? 15), settlementDays: String(detail.company.settlementDays ?? 14), reason: "" });
  const [error, setError] = useState(null);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    const body = { commissionPct: num(v.commissionPct), settlementDays: num(v.settlementDays), reason: v.reason.trim() };
    if (!(body.commissionPct >= 0 && body.commissionPct <= 100)) return setError(t("badCommission"));
    if (!(Number.isInteger(body.settlementDays) && body.settlementDays >= 0 && body.settlementDays <= 365)) return setError(t("badDays"));
    if (!body.reason) return setError(t("reasonRequired"));
    save.mutate(
      { id: detail.company.id, ...body },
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
    <Dialog open onClose={onClose} title={t("title")} description={t("text")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label={t("commission")} htmlFor="tm-pct">
            <Input id="tm-pct" inputMode="decimal" dir="ltr" value={v.commissionPct} onChange={set("commissionPct")} />
          </Field>
          <Field label={t("settlement")} htmlFor="tm-days">
            <Input id="tm-days" inputMode="numeric" dir="ltr" value={v.settlementDays} onChange={set("settlementDays")} />
          </Field>
        </div>
        <Field label={t("reason")} htmlFor="tm-reason" hint={t("reasonHint")} error={error}>
          <textarea id="tm-reason" rows={3} maxLength={500} className={textarea} value={v.reason} onChange={set("reason")} dir="auto" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={save.isPending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** The categories the company works in: a category taken away gives its wallet's money back to the main wallet */
function CategoriesDialog({ detail, onClose }) {
  const t = useTranslations("partners.actions.categories");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError } = useCatalogue();
  const save = useCompanyCategories();
  const [keys, setKeys] = useState(detail.categories.map((c) => c.key));
  const [message, setMessage] = useState("");
  const [error, setError] = useState(null);
  const balanceOf = (key) => detail.wallets.categories.find((w) => w.key === key)?.balance ?? 0;
  const removedWithMoney = detail.categories.filter((c) => !keys.includes(c.key) && balanceOf(c.key) > 0);
  const toggle = (key) => setKeys((s) => (s.includes(key) ? s.filter((k) => k !== key) : [...s, key]));
  const submit = (e) => {
    e.preventDefault();
    save.mutate(
      { id: detail.company.id, categories: keys, message: message.trim() || undefined },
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
    <Dialog open onClose={onClose} title={t("title")} description={t("text")} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {isPending ? (
          <p className="text-muted text-sm">{tc("loading")}</p>
        ) : isError ? (
          <p className="text-danger text-sm">{t("loadFailed")}</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {data.categories.map((c) => (
              <label key={c.key} className={cn("border-line flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm", keys.includes(c.key) && "border-brand bg-brand-soft/40")}>
                <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={keys.includes(c.key)} onChange={() => toggle(c.key)} />
                <span className="min-w-0 flex-1 truncate">{pickName(locale, c.nameEn, c.nameAr)}</span>
              </label>
            ))}
          </div>
        )}
        {removedWithMoney.length > 0 && <p className="bg-warning-soft/60 text-warning rounded-lg px-3 py-2 text-[13px]">{t("moneyBack", { list: removedWithMoney.map((c) => pickName(locale, c.nameEn, c.nameAr)).join(", ") })}</p>}
        <Field label={t("message")} htmlFor="cat-message" hint={t("messageHint")} error={error}>
          <textarea id="cat-message" rows={2} maxLength={500} className={textarea} value={message} onChange={(e) => setMessage(e.target.value)} dir="auto" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={save.isPending} disabled={isPending || isError}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
