"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, FileText, Pencil, Send, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button, Fact, Field, inputClass, Notice } from "./ui";

// The application in six steps (company, contact person, services, operations, documents, review), saved as the
// applicant goes (PUT /apply/application), then sent with their consent to the Partner terms. The contact's QID, the
// CR certificate and the trade licence are required (the API's gaps: contactQid, doc_cr, doc_trade); the CR number and
// the other documents are optional; the contact email is the email they confirmed.

const STEPS = [
  { key: "company", fields: ["legalName", "nameEn", "nameAr", "crNumber", "companyType", "address", "city", "website"], required: ["legalName", "nameEn", "companyType", "address", "city"] },
  { key: "contact", fields: ["contactName", "contactTitle", "contactPhone", "contactQid"], required: ["contactName", "contactPhone", "contactQid"] },
  { key: "services", fields: ["categories", "servicesOther"], required: ["categories"] },
  { key: "operations", fields: ["areas", "employees", "hours", "emergency"], required: ["areas", "employees", "hours", "emergency"] },
  { key: "documents", fields: [], required: [] },
  { key: "review", fields: [], required: [] },
];
const REVIEW = STEPS.length - 1;
/** The step a gap (a field the API says is missing or wrong) is fixed in */
const DOCUMENTS = STEPS.findIndex((s) => s.key === "documents");
const STEP_OF = { ...Object.fromEntries(STEPS.flatMap((s, i) => s.fields.map((f) => [f, i]))), doc_cr: DOCUMENTS, doc_trade: DOCUMENTS };

const CR = /^[0-9]{3,12}(\/[0-9]{1,4})?$/;
const QID = /^[0-9]{11}$/;
const WEBSITE = /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i;
const PHONE = /^\+?\d{7,15}$/;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en || ar);
const optionLabel = (locale, o) => pick(locale, o.en, o.ar);

const toValues = (a) => ({
  ...a,
  crNumber: a.crNumber ?? "",
  contactQid: a.contactQid ?? "",
  companyType: a.companyType ?? "",
  employees: a.employees ?? "",
  emergency: a.emergency ?? "",
  hours: { days: a.hours?.days ?? "", from: a.hours?.from ?? "", to: a.hours?.to ?? "" },
});

/** One step's fields for the API: empty choices as null, the hours' parts that are filled in */
function bodyFor(step, v) {
  const out = {};
  for (const f of STEPS[step].fields) {
    if (f === "hours") out.hours = Object.fromEntries(Object.entries(v.hours).filter(([, x]) => x));
    else if (["companyType", "employees", "emergency"].includes(f)) out[f] = v[f] || null;
    else out[f] = typeof v[f] === "string" ? v[f].trim() : v[f];
  }
  return out;
}

/**
 * The form. `call(path, options)` is the API with the applicant's token; `onChange(application)` keeps the page's
 * copy up to date; `onSent(application)` when it's sent. `replying`: Cleany asked for information (the reply is
 * sent from the top of the page, not here).
 */
export function ApplicationForm({ app, options, call, onChange, onSent, replying = false, onGoToReply }) {
  const t = useTranslations("partner");
  const locale = useLocale();
  const [step, setStep] = useState(() => {
    const first = app.gaps.map((g) => STEP_OF[g]).filter((i) => i !== undefined);
    return first.length ? Math.min(...first) : REVIEW;
  });
  const [v, setV] = useState(() => toValues(app.application));
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [saved, setSaved] = useState(false);
  const [consent, setConsent] = useState(false);
  const panel = useRef(null);
  const strip = useRef(null);

  const set = (key, value) => {
    setV((s) => ({ ...s, [key]: value }));
    setDirty(true);
    setSaved(false);
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  // On a phone the steps are a strip that scrolls sideways: keep the current one in view (only the strip moves)
  useEffect(() => {
    const list = strip.current;
    const current = list?.querySelector('[aria-current="step"]');
    if (!current || list.scrollWidth <= list.clientWidth) return;
    const a = list.getBoundingClientRect();
    const b = current.getBoundingClientRect();
    list.scrollBy({ left: b.left + b.width / 2 - (a.left + a.width / 2), behavior: "smooth" });
  }, [step]);

  /** Wrong formats stop saving; missing fields stop going on (not saving for later) */
  const check = (i, requireAll) => {
    const e = {};
    const fields = STEPS[i].fields;
    const missing = (f) => (f === "hours" ? !(v.hours.days && v.hours.from && v.hours.to) : Array.isArray(v[f]) ? v[f].length === 0 : !String(v[f] ?? "").trim());
    if (requireAll) for (const f of STEPS[i].required) if (missing(f)) e[f] = t(f === "categories" || f === "areas" ? "check.pickOne" : "check.required");
    if (fields.includes("crNumber") && v.crNumber.trim() && !CR.test(v.crNumber.trim())) e.crNumber = t("check.badCr");
    if (fields.includes("website") && v.website.trim() && !WEBSITE.test(v.website.trim())) e.website = t("check.badWebsite");
    if (fields.includes("contactQid") && v.contactQid.trim() && !QID.test(v.contactQid.replace(/\s+/g, ""))) e.contactQid = t("check.badQid");
    if (fields.includes("contactPhone") && v.contactPhone.trim() && !PHONE.test(v.contactPhone.replace(/[\s()-]/g, ""))) e.contactPhone = t("check.badPhone");
    if (fields.includes("hours") && v.hours.from && v.hours.to && v.hours.from >= v.hours.to) e.hours = t("check.badHours");
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = async () => {
    const result = await call("/apply/application", { method: "PUT", body: bodyFor(step, v) });
    const fresh = toValues(result.application);
    setV((s) => ({ ...s, ...Object.fromEntries(STEPS[step].fields.map((f) => [f, fresh[f]])) }));
    setDirty(false);
    onChange(result);
    return result;
  };

  /** Saves the step (when changed), then goes to `to` */
  const go = async (to, { requireAll = to > step } = {}) => {
    setProblem(null);
    if (STEPS[step].fields.length && !check(step, requireAll)) return;
    if (step === DOCUMENTS && requireAll) {
      const missing = options.documents.filter((d) => d.required && !app.documents.some((x) => x.kind === d.kind));
      if (missing.length) return setProblem(t("documents.missing", { list: missing.map((d) => optionLabel(locale, d)).join(", ") }));
    }
    if (dirty && STEPS[step].fields.length) {
      setBusy(true);
      try {
        await save();
      } catch (error) {
        setProblem(error.message || t("errors.generic"));
        return;
      } finally {
        setBusy(false);
      }
    }
    setStep(to);
    setSaved(false);
    panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const saveForLater = async () => {
    setProblem(null);
    if (!check(step, false)) return;
    setBusy(true);
    try {
      await save();
      setSaved(true);
    } catch (error) {
      setProblem(error.message || t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    setProblem(null);
    setBusy(true);
    try {
      // The Partner terms' version they read (a newer one published meanwhile: TERMS_OUTDATED, read it again)
      onSent(await call("/apply/submit", { method: "POST", body: { consent: true, termsVersion: options.terms?.version } }));
    } catch (error) {
      setProblem(error.message || t("errors.generic"));
      setBusy(false);
    }
  };

  const gapsIn = (i) => app.gaps.filter((g) => STEP_OF[g] === i).length;
  const props = { v, set, errors, options };

  return (
    <div ref={panel} className="grid scroll-mt-24 grid-cols-1 gap-5 lg:grid-cols-[230px_minmax(0,1fr)]">
      <nav aria-label={t("steps.label")}>
        <ol ref={strip} className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:pb-0">
          {STEPS.map((s, i) => {
            const open = i < REVIEW && gapsIn(i) > 0;
            return (
              <li key={s.key} className="shrink-0">
                <button
                  type="button"
                  onClick={() => i !== step && go(i, { requireAll: false })}
                  aria-current={i === step ? "step" : undefined}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-[var(--radius-control)] px-3 py-2.5 text-start text-sm transition-colors",
                    i === step ? "border-line bg-surface text-ink border font-bold shadow-sm" : "text-muted hover:bg-brand-soft/60",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-bold",
                      i === step ? "bg-brand text-white" : open ? "border-line bg-paper border" : i < REVIEW ? "bg-success/15 text-success" : "border-line bg-paper border",
                    )}
                  >
                    {i !== step && !open && i < REVIEW ? <Check className="size-3.5" aria-hidden /> : i + 1}
                  </span>
                  <span className="whitespace-nowrap">{t(`steps.${s.key}`)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <section className="border-line bg-surface min-w-0 rounded-[var(--radius-card)] border">
        <header className="border-line border-b px-5 py-4 sm:px-6">
          <h3 className="text-ink text-lg font-extrabold">{t(`steps.${STEPS[step].key}`)}</h3>
          <p className="text-muted mt-0.5 text-[14px]">{t(`stepText.${STEPS[step].key}`)}</p>
        </header>
        <div className="p-5 sm:p-6">
          {step === 0 && <CompanyStep {...props} />}
          {step === 1 && <ContactStep {...props} email={app.application.contactEmail} />}
          {step === 2 && <ServicesStep {...props} />}
          {step === 3 && <OperationsStep {...props} />}
          {step === 4 && <DocumentsStep app={app} options={options} call={call} onChange={onChange} />}
          {step === REVIEW && (
            <ReviewStep app={app} options={options} onEdit={(i) => go(i, { requireAll: false })} consent={consent} setConsent={setConsent} replying={replying} />
          )}
          {problem && (
            <Notice tone="danger" className="mt-5">
              {problem}
            </Notice>
          )}
        </div>
        <footer className="border-line flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 sm:px-6">
          <div>
            {step > 0 && (
              <Button variant="ghost" onClick={() => go(step - 1, { requireAll: false })} disabled={busy}>
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
                {t("back")}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {saved && (
              <span role="status" className="text-success flex items-center gap-1 text-sm font-semibold">
                <Check className="size-4" aria-hidden />
                {t("saved")}
              </span>
            )}
            {step < REVIEW && STEPS[step].fields.length > 0 && (
              <Button variant="secondary" disabled={!dirty || busy} onClick={saveForLater}>
                {t("saveForLater")}
              </Button>
            )}
            {step < REVIEW ? (
              <Button onClick={() => go(step + 1)} loading={busy}>
                {t("next")}
                <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
              </Button>
            ) : replying ? (
              <Button onClick={onGoToReply}>
                <Send className="size-4 rtl:-scale-x-100" aria-hidden />
                {t("review.toReply")}
              </Button>
            ) : (
              <Button onClick={send} loading={busy} disabled={!consent || app.gaps.length > 0 || !app.canSubmit}>
                <Send className="size-4 rtl:-scale-x-100" aria-hidden />
                {t(app.status === "declined" ? "review.sendAgain" : "review.send")}
              </Button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- the steps

function Select({ id, value, onChange, invalid, placeholder, list, locale }) {
  return (
    <select id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined}>
      <option value="">{placeholder}</option>
      {list.map((o) => (
        <option key={o.key} value={o.key}>
          {optionLabel(locale, o)}
        </option>
      ))}
    </select>
  );
}

function CompanyStep({ v, set, errors, options }) {
  const t = useTranslations("partner");
  const locale = useLocale();
  const optional = (key) => t("optional", { label: t(`fields.${key}`) });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t("fields.legalName")} htmlFor="ap-legal" hint={t("hints.legalName")} error={errors.legalName} className="sm:col-span-2">
        <input id="ap-legal" className={inputClass} maxLength={160} value={v.legalName} onChange={(e) => set("legalName", e.target.value)} aria-invalid={!!errors.legalName || undefined} />
      </Field>
      <Field label={t("fields.nameEn")} htmlFor="ap-name-en" hint={t("hints.nameEn")} error={errors.nameEn}>
        <input id="ap-name-en" dir="ltr" className={inputClass} maxLength={120} value={v.nameEn} onChange={(e) => set("nameEn", e.target.value)} aria-invalid={!!errors.nameEn || undefined} />
      </Field>
      <Field label={optional("nameAr")} htmlFor="ap-name-ar">
        <input id="ap-name-ar" dir="rtl" lang="ar" className={inputClass} maxLength={120} value={v.nameAr} onChange={(e) => set("nameAr", e.target.value)} />
      </Field>
      <Field label={optional("crNumber")} htmlFor="ap-cr" hint={t("hints.crNumber")} error={errors.crNumber}>
        <input id="ap-cr" dir="ltr" inputMode="numeric" className={inputClass} maxLength={20} value={v.crNumber} onChange={(e) => set("crNumber", e.target.value)} aria-invalid={!!errors.crNumber || undefined} />
      </Field>
      <Field label={t("fields.companyType")} htmlFor="ap-type" error={errors.companyType}>
        <Select id="ap-type" value={v.companyType} onChange={(x) => set("companyType", x)} invalid={!!errors.companyType} placeholder={t("choose")} list={options.companyTypes} locale={locale} />
      </Field>
      <Field label={t("fields.address")} htmlFor="ap-address" hint={t("hints.address")} error={errors.address} className="sm:col-span-2">
        <input id="ap-address" className={inputClass} maxLength={300} value={v.address} onChange={(e) => set("address", e.target.value)} aria-invalid={!!errors.address || undefined} />
      </Field>
      <Field label={t("fields.city")} htmlFor="ap-city" error={errors.city}>
        <Select id="ap-city" value={v.city} onChange={(x) => set("city", x)} invalid={!!errors.city} placeholder={t("choose")} list={options.cities} locale={locale} />
      </Field>
      <Field label={optional("website")} htmlFor="ap-web" error={errors.website}>
        <input id="ap-web" dir="ltr" className={inputClass} maxLength={200} placeholder="www.example.qa" value={v.website} onChange={(e) => set("website", e.target.value)} aria-invalid={!!errors.website || undefined} />
      </Field>
    </div>
  );
}

function ContactStep({ v, set, errors, email }) {
  const t = useTranslations("partner");
  const optional = (key) => t("optional", { label: t(`fields.${key}`) });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t("fields.contactName")} htmlFor="ap-contact" error={errors.contactName}>
        <input id="ap-contact" className={inputClass} maxLength={100} autoComplete="name" value={v.contactName} onChange={(e) => set("contactName", e.target.value)} aria-invalid={!!errors.contactName || undefined} />
      </Field>
      <Field label={optional("contactTitle")} htmlFor="ap-title">
        <input id="ap-title" className={inputClass} maxLength={80} value={v.contactTitle} onChange={(e) => set("contactTitle", e.target.value)} />
      </Field>
      <Field label={t("fields.contactPhone")} htmlFor="ap-phone" error={errors.contactPhone}>
        <input id="ap-phone" type="tel" dir="ltr" inputMode="tel" autoComplete="tel" placeholder="+974 5555 5555" className={inputClass} maxLength={30} value={v.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} aria-invalid={!!errors.contactPhone || undefined} />
      </Field>
      <Field label={t("fields.contactEmail")} htmlFor="ap-email" hint={t("hints.contactEmail")}>
        <input id="ap-email" dir="ltr" className={inputClass} value={email} readOnly disabled />
      </Field>
      <Field label={t("fields.contactQid")} htmlFor="ap-qid" hint={t("hints.contactQid")} error={errors.contactQid}>
        <input id="ap-qid" dir="ltr" inputMode="numeric" className={inputClass} maxLength={20} placeholder="2XXXXXXXXXX" value={v.contactQid} onChange={(e) => set("contactQid", e.target.value)} aria-invalid={!!errors.contactQid || undefined} />
      </Field>
      <p className="text-muted self-end text-[13px] leading-5">{t("hints.contact")}</p>
    </div>
  );
}

function ServicesStep({ v, set, errors, options }) {
  const t = useTranslations("partner");
  const locale = useLocale();
  const toggle = (key) => set("categories", v.categories.includes(key) ? v.categories.filter((k) => k !== key) : [...v.categories, key]);
  return (
    <div className="flex flex-col gap-5">
      <fieldset>
        <legend className="text-ink mb-2 text-sm font-semibold">{t("fields.categories")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {options.categories.map((c) => {
            const on = v.categories.includes(c.key);
            const text = pick(locale, c.descriptionEn, c.descriptionAr);
            return (
              <label
                key={c.key}
                className={cn(
                  "border-line hover:bg-brand-soft/40 flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border px-3.5 py-3 transition-colors",
                  on && "border-brand bg-brand-soft/60",
                )}
              >
                <input type="checkbox" className="accent-brand mt-1 size-4" checked={on} onChange={() => toggle(c.key)} />
                <span className="min-w-0">
                  <span className="text-ink block text-[15px] font-bold">{pick(locale, c.nameEn, c.nameAr)}</span>
                  {text && <span className="text-muted mt-0.5 line-clamp-2 block text-[13px] leading-5">{text}</span>}
                </span>
              </label>
            );
          })}
        </div>
        {errors.categories && (
          <p role="alert" className="text-danger mt-2 text-[13px]">
            {errors.categories}
          </p>
        )}
      </fieldset>
      <Field label={t("optional", { label: t("fields.servicesOther") })} htmlFor="ap-other" hint={t("hints.servicesOther")}>
        <input id="ap-other" className={inputClass} maxLength={300} value={v.servicesOther} onChange={(e) => set("servicesOther", e.target.value)} />
      </Field>
    </div>
  );
}

function OperationsStep({ v, set, errors, options }) {
  const t = useTranslations("partner");
  const locale = useLocale();
  const toggle = (key) => set("areas", v.areas.includes(key) ? v.areas.filter((k) => k !== key) : [...v.areas, key]);
  const all = v.areas.length === options.areas.length;
  return (
    <div className="flex flex-col gap-6">
      <fieldset>
        <div className="mb-2 flex items-center justify-between gap-3">
          <legend className="text-ink text-sm font-semibold">{t("fields.areas")}</legend>
          <button type="button" className="text-brand text-[13px] font-bold hover:underline" onClick={() => set("areas", all ? [] : options.areas.map((a) => a.key))}>
            {all ? t("clearAll") : t("selectAll")}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {options.areas.map((a) => {
            const on = v.areas.includes(a.key);
            return (
              <button
                key={a.key}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(a.key)}
                className={cn(
                  "min-h-10 rounded-full border px-4 text-[14px] font-semibold transition-colors",
                  on ? "border-brand bg-brand-soft text-brand-strong" : "border-line bg-surface text-ink hover:border-brand/50",
                )}
              >
                {on && <Check className="me-1 inline size-3.5" aria-hidden />}
                {pick(locale, a.nameEn, a.nameAr)}
              </button>
            );
          })}
        </div>
        {errors.areas && (
          <p role="alert" className="text-danger mt-2 text-[13px]">
            {errors.areas}
          </p>
        )}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("fields.employees")} htmlFor="ap-employees" error={errors.employees}>
          <Select id="ap-employees" value={v.employees} onChange={(x) => set("employees", x)} invalid={!!errors.employees} placeholder={t("choose")} list={options.employees} locale={locale} />
        </Field>
        <Field label={t("fields.days")} htmlFor="ap-days" error={errors.hours}>
          <Select id="ap-days" value={v.hours.days} onChange={(x) => set("hours", { ...v.hours, days: x })} invalid={!!errors.hours} placeholder={t("choose")} list={options.days} locale={locale} />
        </Field>
        <Field label={t("fields.from")} htmlFor="ap-from">
          <input id="ap-from" type="time" dir="ltr" className={inputClass} value={v.hours.from} onChange={(e) => set("hours", { ...v.hours, from: e.target.value })} />
        </Field>
        <Field label={t("fields.to")} htmlFor="ap-to">
          <input id="ap-to" type="time" dir="ltr" className={inputClass} value={v.hours.to} onChange={(e) => set("hours", { ...v.hours, to: e.target.value })} />
        </Field>
      </div>
      <fieldset>
        <legend className="text-ink mb-2 text-sm font-semibold">{t("fields.emergency")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {options.emergency.map((o) => (
            <label
              key={o.key}
              className={cn(
                "border-line flex cursor-pointer items-center gap-2.5 rounded-[var(--radius-control)] border px-3.5 py-3 text-[15px]",
                v.emergency === o.key && "border-brand bg-brand-soft/60",
              )}
            >
              <input type="radio" name="emergency" className="accent-brand size-4" checked={v.emergency === o.key} onChange={() => set("emergency", o.key)} />
              {optionLabel(locale, o)}
            </label>
          ))}
        </div>
        {errors.emergency && (
          <p role="alert" className="text-danger mt-2 text-[13px]">
            {errors.emergency}
          </p>
        )}
      </fieldset>
    </div>
  );
}

/** Uploads one file at a time (the API reads its type from its content); `onDone(doc)` for each one saved */
export function useUpload(call) {
  const [busy, setBusy] = useState(false);
  const upload = async (kind, files, onDone) => {
    setBusy(true);
    try {
      for (const file of files) {
        const form = new FormData();
        form.set("kind", kind);
        form.set("file", file);
        onDone(await call("/apply/documents", { method: "POST", form }));
      }
    } finally {
      setBusy(false);
    }
  };
  return { upload, busy };
}

function DocumentsStep({ app, options, call, onChange }) {
  const t = useTranslations("partner");
  const locale = useLocale();
  const { upload } = useUpload(call);
  const [working, setWorking] = useState(null);
  const [problem, setProblem] = useState(null);
  const maxBytes = options.upload.maxMb * 1024 * 1024;
  const refresh = async () => onChange(await call("/apply/application"));

  const add = async (kind, list) => {
    setProblem(null);
    const files = [...list];
    const big = files.find((f) => f.size > maxBytes);
    if (big) return setProblem(t("documents.tooBig", { name: big.name, mb: options.upload.maxMb }));
    setWorking(kind);
    try {
      await upload(kind, files, () => {});
    } catch (error) {
      setProblem(error.message || t("errors.generic"));
    }
    await refresh().catch(() => {});
    setWorking(null);
  };
  const remove = async (doc) => {
    setProblem(null);
    setWorking(doc.id);
    try {
      await call(`/apply/documents/${doc.id}`, { method: "DELETE" });
      await refresh();
    } catch (error) {
      setProblem(error.message || t("errors.generic"));
    }
    setWorking(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted text-[14px]">{t("documents.limits", { mb: options.upload.maxMb, files: options.upload.maxFiles })}</p>
      {options.documents.map((d) => {
        const docs = app.documents.filter((x) => x.kind === d.kind);
        return (
          <section key={d.kind} className="border-line rounded-[var(--radius-control)] border p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-ink flex flex-wrap items-center gap-2 text-[15px] font-bold">
                  {optionLabel(locale, d)}
                  <span className={cn("text-[12px] font-semibold", d.required ? "text-brand" : "text-muted")}>{t(d.required ? "documents.required" : "documents.optional")}</span>
                </p>
                <p className="text-muted mt-0.5 text-[13px] leading-5">{t(`documents.hints.${d.kind}`)}</p>
              </div>
              <label
                className={cn(
                  "border-line bg-surface text-ink hover:border-brand/50 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-4 text-[14px] font-bold",
                  working && "pointer-events-none opacity-50",
                )}
              >
                <Upload className="size-4" aria-hidden />
                {working === d.kind ? t("documents.uploading") : !d.multiple && docs.length ? t("documents.replace") : t("documents.add")}
                <input
                  type="file"
                  className="sr-only"
                  accept={ACCEPT}
                  multiple={d.multiple}
                  disabled={Boolean(working)}
                  onChange={(e) => {
                    add(d.kind, e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            {docs.length > 0 && (
              <ul className="mt-3 flex flex-col gap-2">
                {docs.map((f) => (
                  <li key={f.id} className="bg-paper flex items-center gap-3 rounded-[var(--radius-control)] px-3 py-2">
                    <FileText className="text-brand size-4 shrink-0" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-[14px]" dir="auto">
                      {f.name}
                    </span>
                    {f.removable && (
                      <button
                        type="button"
                        onClick={() => remove(f)}
                        disabled={Boolean(working)}
                        className="text-danger hover:bg-danger/10 grid size-9 place-items-center rounded-full disabled:opacity-50"
                        aria-label={t("documents.remove", { name: f.name })}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {problem && <Notice tone="danger">{problem}</Notice>}
    </div>
  );
}

function ReviewStep({ app, options, onEdit, consent, setConsent, replying }) {
  const t = useTranslations("partner");
  const locale = useLocale();
  return (
    <div className="flex flex-col gap-4">
      {app.gaps.length > 0 ? (
        <Notice tone="warning">
          <span className="flex items-start gap-2.5">
            <AlertTriangle className="text-brand-strong mt-1 size-4 shrink-0" aria-hidden />
            <span>
              <span className="font-bold">{t("review.missingTitle")}</span>
              <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                {app.gaps.map((g) => (
                  <button key={g} type="button" className="underline underline-offset-2" onClick={() => onEdit(STEP_OF[g] ?? 0)}>
                    {t(`fields.${g}`)}
                  </button>
                ))}
              </span>
            </span>
          </span>
        </Notice>
      ) : (
        <Notice tone="success">{t("review.complete")}</Notice>
      )}
      <Summary app={app} options={options} onEdit={onEdit} />
      {replying ? (
        <p className="text-muted text-[14px]">{t("review.replyHint")}</p>
      ) : (
        <label className="border-line flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border px-4 py-3 text-[14px] leading-6">
          <input type="checkbox" className="accent-brand mt-1 size-4" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            {t.rich("review.consent", {
              terms: (chunks) => (
                <a href={`/${locale}/partner/terms`} target="_blank" rel="noopener" className="text-brand font-bold underline underline-offset-2">
                  {chunks}
                </a>
              ),
            })}
          </span>
        </label>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the summary

/** What the application says, section by section (`onEdit(step)`: an Edit button on each) */
export function Summary({ app, options, onEdit }) {
  const t = useTranslations("partner");
  const locale = useLocale();
  const a = app.application;
  const label = (list, key) => {
    const o = options[list].find((x) => x.key === key);
    return o ? optionLabel(locale, o) : null;
  };
  const docLabel = (kind) => {
    const d = options.documents.find((x) => x.kind === kind);
    return d ? optionLabel(locale, d) : kind;
  };
  const names = (list, keys) =>
    options[list]
      .filter((x) => keys.includes(x.key))
      .map((x) => pick(locale, x.nameEn, x.nameAr))
      .join(locale === "ar" ? "، " : ", ") || null;
  const block = (i, children) => (
    <section className="border-line bg-surface rounded-[var(--radius-control)] border p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-ink font-bold">{t(`steps.${STEPS[i].key}`)}</p>
        {onEdit && (
          <button type="button" className="text-brand inline-flex items-center gap-1.5 text-[14px] font-bold hover:underline" onClick={() => onEdit(i)}>
            <Pencil className="size-3.5" aria-hidden />
            {t("edit")}
          </button>
        )}
      </div>
      {children}
    </section>
  );
  return (
    <div className="flex flex-col gap-3">
      {block(
        0,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={t("fields.legalName")}>{a.legalName}</Fact>
          <Fact label={t("fields.nameEn")}>{a.nameEn}</Fact>
          <Fact label={t("fields.nameAr")}>{a.nameAr}</Fact>
          <Fact label={t("fields.crNumber")}>{a.crNumber}</Fact>
          <Fact label={t("fields.companyType")}>{label("companyTypes", a.companyType)}</Fact>
          <Fact label={t("fields.city")}>{label("cities", a.city)}</Fact>
          <Fact label={t("fields.address")}>{a.address}</Fact>
          <Fact label={t("fields.website")}>{a.website}</Fact>
        </dl>,
      )}
      {block(
        1,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={t("fields.contactName")}>{[a.contactName, a.contactTitle].filter(Boolean).join(" · ")}</Fact>
          <Fact label={t("fields.contactPhone")}>{a.contactPhone}</Fact>
          <Fact label={t("fields.contactEmail")}>{a.contactEmail}</Fact>
          <Fact label={t("fields.contactQid")}>{a.contactQid}</Fact>
        </dl>,
      )}
      {block(
        2,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={t("fields.categories")}>{names("categories", a.categories)}</Fact>
          <Fact label={t("fields.servicesOther")}>{a.servicesOther}</Fact>
        </dl>,
      )}
      {block(
        3,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={t("fields.areas")} className="sm:col-span-2">
            {names("areas", a.areas)}
          </Fact>
          <Fact label={t("fields.employees")}>{label("employees", a.employees)}</Fact>
          <Fact label={t("fields.hours")}>{a.hours?.days ? `${label("days", a.hours.days)} · ${a.hours.from ?? "?"}–${a.hours.to ?? "?"}` : null}</Fact>
          <Fact label={t("fields.emergency")}>{label("emergency", a.emergency)}</Fact>
        </dl>,
      )}
      {block(
        4,
        app.documents.length ? (
          <ul className="flex flex-col gap-2">
            {app.documents.map((f) => (
              <li key={f.id} className="flex items-center gap-2 text-[14px]">
                <FileText className="text-brand size-4 shrink-0" aria-hidden />
                <span className="min-w-0 truncate" dir="auto">
                  {f.name}
                </span>
                <span className="text-muted shrink-0 text-[13px]">· {docLabel(f.kind)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted text-[14px]">{t("documents.none")}</p>
        ),
      )}
    </div>
  );
}
