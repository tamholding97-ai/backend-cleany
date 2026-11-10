"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Pencil, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { PhoneInput } from "@/components/ui/phone-input";
import { Spinner } from "@/components/ui/spinner";
import { Fact, FileList, pickName, StageBar } from "@/features/partners/partners-ui";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { companyPartnerService } from "@/services/company-partner.service";
import {
  useApplication,
  useApplicationOptions,
  useRemoveDocument,
  useSaveApplication,
  useSubmitApplication,
} from "../hooks/use-company-partner";
import { DocumentUpload } from "./document-upload";

// The partner application (Getting started -> Your application): six short steps, saved as the company goes, then
// sent with its consent. Once sent it is read-only until Cleany asks for more information or declines it.

const STEPS = [
  {
    key: "company",
    fields: [
      "legalName",
      "nameEn",
      "nameAr",
      "crNumber",
      "companyType",
      "address",
      "city",
      "website",
    ],
    required: ["legalName", "nameEn", "crNumber", "companyType", "address", "city"],
  },
  {
    key: "contact",
    fields: ["contactName", "contactTitle", "contactPhone", "contactEmail"],
    required: ["contactName", "contactPhone", "contactEmail"],
  },
  { key: "services", fields: ["categories", "servicesOther"], required: ["categories"] },
  {
    key: "operations",
    fields: ["areas", "employees", "hours", "emergency"],
    required: ["areas", "employees", "hours", "emergency"],
  },
  { key: "documents", fields: [], required: [] },
  { key: "review", fields: [], required: [] },
];
const STEP_OF_GAP = Object.fromEntries(
  STEPS.flatMap((s, i) => s.required.map((f) => [f, i])).concat([["doc_cr", 4]]),
);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CR = /^[0-9]{3,12}(\/[0-9]{1,4})?$/;
const WEBSITE = /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i;

const toValues = (a) => ({
  ...a,
  companyType: a.companyType ?? "",
  employees: a.employees ?? "",
  emergency: a.emergency ?? "",
  hours: { days: a.hours?.days ?? "", from: a.hours?.from ?? "", to: a.hours?.to ?? "" },
});

/** The body for one step: only its fields, empty choices as null, the hours' parts that are filled in */
function bodyFor(step, v) {
  const out = {};
  for (const f of STEPS[step].fields) {
    if (f === "hours") out.hours = Object.fromEntries(Object.entries(v.hours).filter(([, x]) => x));
    else if (["companyType", "employees", "emergency"].includes(f)) out[f] = v[f] || null;
    else out[f] = typeof v[f] === "string" ? v[f].trim() : v[f];
  }
  return out;
}

export function ApplicationView() {
  const t = useTranslations("company.application");
  const tc = useTranslations("common");
  const { data: app, isPending, isError } = useApplication();
  const { data: options } = useApplicationOptions();
  const crumbs = [{ label: t("crumb"), href: "/company/getting-started" }, { label: t("title") }];
  if (isPending || !options)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={tc("loading")} />
      </div>
    );
  if (isError) return <p className="text-danger text-sm">{t("loadFailed")}</p>;
  return (
    <>
      <Breadcrumbs items={crumbs} label={tc("breadcrumb")} />
      {app.editable ? (
        <Wizard app={app} options={options} />
      ) : (
        <ReadOnly app={app} options={options} />
      )}
    </>
  );
}

// ---------------------------------------------------------------- the form

function Wizard({ app, options }) {
  const t = useTranslations("company.application");
  const errorMessage = useCompanyErrorMessage();
  const router = useRouter();
  const save = useSaveApplication();
  const submit = useSubmitApplication();
  const [step, setStep] = useState(() => {
    const first = app.gaps.map((g) => STEP_OF_GAP[g]).filter((i) => i !== undefined);
    return first.length ? Math.min(...first) : 5;
  });
  const [v, setV] = useState(() => toValues(app.application));
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState({});
  const [consent, setConsent] = useState(false);
  const set = (key, value) => {
    setV((s) => ({ ...s, [key]: value }));
    setDirty(true);
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  // On a phone the steps are a strip that scrolls sideways: keep the current one in view (only the strip moves)
  const stepsRef = useRef(null);
  useEffect(() => {
    const strip = stepsRef.current;
    const current = strip?.querySelector('[aria-current="step"]');
    if (!current || strip.scrollWidth <= strip.clientWidth) return;
    const a = strip.getBoundingClientRect();
    const b = current.getBoundingClientRect();
    strip.scrollBy({ left: b.left + b.width / 2 - (a.left + a.width / 2), behavior: "smooth" });
  }, [step]);

  /** Format problems block saving; missing fields block going on (not saving for later) */
  const check = (i, requireAll) => {
    const e = {};
    const required = (f) => {
      const x = v[f];
      if (f === "hours") return !(x.days && x.from && x.to);
      return Array.isArray(x) ? x.length === 0 : !String(x ?? "").trim();
    };
    if (requireAll)
      for (const f of STEPS[i].required)
        if (required(f)) e[f] = t(f === "categories" || f === "areas" ? "pickOne" : "required");
    if (STEPS[i].fields.includes("crNumber") && v.crNumber.trim() && !CR.test(v.crNumber.trim()))
      e.crNumber = t("badCr");
    if (STEPS[i].fields.includes("website") && v.website.trim() && !WEBSITE.test(v.website.trim()))
      e.website = t("badWebsite");
    if (
      STEPS[i].fields.includes("contactEmail") &&
      v.contactEmail.trim() &&
      !EMAIL.test(v.contactEmail.trim())
    )
      e.contactEmail = t("badEmail");
    if (
      STEPS[i].fields.includes("hours") &&
      v.hours.from &&
      v.hours.to &&
      v.hours.from >= v.hours.to
    )
      e.hours = t("badHours");
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  /** Saves the step (when changed), then goes to `to` */
  const go = async (to, { requireAll = to > step } = {}) => {
    if (STEPS[step].fields.length && !check(step, requireAll)) return;
    if (dirty && STEPS[step].fields.length) {
      try {
        const saved = await save.mutateAsync(bodyFor(step, v));
        setV((s) => ({
          ...s,
          ...Object.fromEntries(STEPS[step].fields.map((f) => [f, toValues(saved.application)[f]])),
        }));
        setDirty(false);
      } catch (err) {
        toast.error(errorMessage(err));
        return;
      }
    }
    setStep(to);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // (Sent, the form gives way to the read-only view: wait for the answer here, not in a callback that would be dropped)
  const send = async () => {
    try {
      await submit.mutateAsync();
    } catch (err) {
      return toast.error(errorMessage(err));
    }
    toast.success(t("sent"));
    router.push("/company/getting-started");
  };

  const gapsIn = (i) => app.gaps.filter((g) => STEP_OF_GAP[g] === i).length;
  const props = { v, set, errors, options };

  return (
    <>
      <PageHeader
        title={t(app.status === "declined" ? "titleAgain" : "title")}
        description={t("description")}
      />
      {app.status === "info_required" && (
        <p className="bg-warning-soft/60 text-warning mb-5 rounded-xl px-4 py-3 text-[13.5px]">
          {t("infoRequired")}
        </p>
      )}
      {/* grid-cols-1 (minmax(0, 1fr)): on a phone the row of steps scrolls inside its own strip instead of widening the page */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label={t("stepsLabel")}>
          <ol ref={stepsRef} className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:pb-0">
            {STEPS.map((s, i) => {
              const missing = i < 5 && gapsIn(i) > 0;
              return (
                <li key={s.key} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => i !== step && go(i, { requireAll: false })}
                    aria-current={i === step ? "step" : undefined}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm transition-colors",
                      i === step
                        ? "bg-surface border-line text-ink border font-semibold shadow-sm"
                        : "text-muted hover:bg-paper",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-bold",
                        i === step
                          ? "btn-champ text-[#1e1914]"
                          : missing
                            ? "bg-paper border-line border"
                            : "bg-success-soft text-success",
                      )}
                    >
                      {i !== step && !missing && i < 5 ? (
                        <Check className="size-3.5" aria-hidden />
                      ) : (
                        i + 1
                      )}
                    </span>
                    <span className="whitespace-nowrap">{t(`steps.${s.key}`)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <Panel>
          <PanelHeader
            title={t(`steps.${STEPS[step].key}`)}
            description={t(`stepText.${STEPS[step].key}`)}
          />
          <div className="p-5 sm:p-6">
            {step === 0 && <CompanyStep {...props} />}
            {step === 1 && <ContactStep {...props} />}
            {step === 2 && <ServicesStep {...props} />}
            {step === 3 && <OperationsStep {...props} />}
            {step === 4 && <DocumentsStep app={app} options={options} />}
            {step === 5 && (
              <ReviewStep
                app={app}
                options={options}
                onEdit={(i) => go(i, { requireAll: false })}
                consent={consent}
                setConsent={setConsent}
                replying={app.status === "info_required"}
              />
            )}
          </div>
          <div className="border-line flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 sm:px-6">
            <div>
              {step > 0 && (
                <Button
                  variant="ghost"
                  onClick={() => go(step - 1, { requireAll: false })}
                  disabled={save.isPending}
                >
                  <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
                  {t("back")}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {step < 5 && STEPS[step].fields.length > 0 && (
                <Button
                  variant="secondary"
                  disabled={!dirty || save.isPending}
                  onClick={() =>
                    check(step, false) &&
                    save.mutate(bodyFor(step, v), {
                      onSuccess: () => {
                        setDirty(false);
                        toast.success(t("saved"));
                      },
                      onError: (err) => toast.error(errorMessage(err)),
                    })
                  }
                >
                  {t("saveForLater")}
                </Button>
              )}
              {step < 5 ? (
                <Button onClick={() => go(step + 1)} loading={save.isPending}>
                  {t("next")}
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
                </Button>
              ) : app.status === "info_required" ? (
                <Button onClick={() => router.push("/company/getting-started")}>
                  <Send className="size-4" aria-hidden />
                  {t("replyToCleany")}
                </Button>
              ) : (
                <Button
                  onClick={send}
                  loading={submit.isPending}
                  disabled={!consent || app.gaps.length > 0 || !app.canSubmit}
                >
                  <Send className="size-4" aria-hidden />
                  {t(app.status === "declined" ? "sendAgain" : "send")}
                </Button>
              )}
            </div>
          </div>
        </Panel>
      </div>
    </>
  );
}

const optionLabel = (locale, o) => pickName(locale, o.en, o.ar);

function CompanyStep({ v, set, errors, options }) {
  const t = useTranslations("company.application");
  const tf = useTranslations("partnerFields");
  const locale = useLocale();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field
        label={tf("legalName")}
        htmlFor="ap-legal"
        hint={t("legalHint")}
        error={errors.legalName}
        className="sm:col-span-2"
      >
        <Input
          id="ap-legal"
          maxLength={160}
          value={v.legalName}
          onChange={(e) => set("legalName", e.target.value)}
          aria-invalid={!!errors.legalName}
        />
      </Field>
      <Field label={tf("nameEn")} htmlFor="ap-name-en" hint={t("nameEnHint")} error={errors.nameEn}>
        <Input
          id="ap-name-en"
          dir="ltr"
          maxLength={120}
          value={v.nameEn}
          onChange={(e) => set("nameEn", e.target.value)}
          aria-invalid={!!errors.nameEn}
        />
      </Field>
      <Field label={t("optional", { label: tf("nameAr") })} htmlFor="ap-name-ar">
        <Input
          id="ap-name-ar"
          dir="rtl"
          lang="ar"
          maxLength={120}
          value={v.nameAr}
          onChange={(e) => set("nameAr", e.target.value)}
        />
      </Field>
      <Field label={tf("crNumber")} htmlFor="ap-cr" hint={t("crHint")} error={errors.crNumber}>
        <Input
          id="ap-cr"
          dir="ltr"
          inputMode="numeric"
          maxLength={20}
          value={v.crNumber}
          onChange={(e) => set("crNumber", e.target.value)}
          aria-invalid={!!errors.crNumber}
        />
      </Field>
      <Field label={tf("companyType")} htmlFor="ap-type" error={errors.companyType}>
        <Select
          id="ap-type"
          value={v.companyType}
          onChange={(e) => set("companyType", e.target.value)}
          aria-invalid={!!errors.companyType}
        >
          <option value="">{t("choose")}</option>
          {options.companyTypes.map((o) => (
            <option key={o.key} value={o.key}>
              {optionLabel(locale, o)}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label={tf("address")}
        htmlFor="ap-address"
        hint={t("addressHint")}
        error={errors.address}
        className="sm:col-span-2"
      >
        <Input
          id="ap-address"
          maxLength={300}
          value={v.address}
          onChange={(e) => set("address", e.target.value)}
          aria-invalid={!!errors.address}
        />
      </Field>
      <Field label={tf("city")} htmlFor="ap-city" error={errors.city}>
        <Select
          id="ap-city"
          value={v.city}
          onChange={(e) => set("city", e.target.value)}
          aria-invalid={!!errors.city}
        >
          <option value="">{t("choose")}</option>
          {options.cities.map((o) => (
            <option key={o.key} value={o.key}>
              {optionLabel(locale, o)}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label={t("optional", { label: tf("website") })}
        htmlFor="ap-web"
        error={errors.website}
      >
        <Input
          id="ap-web"
          dir="ltr"
          maxLength={200}
          placeholder="www.example.qa"
          value={v.website}
          onChange={(e) => set("website", e.target.value)}
          aria-invalid={!!errors.website}
        />
      </Field>
    </div>
  );
}

function ContactStep({ v, set, errors }) {
  const t = useTranslations("company.application");
  const tf = useTranslations("partnerFields");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={tf("contactName")} htmlFor="ap-contact" error={errors.contactName}>
        <Input
          id="ap-contact"
          maxLength={100}
          value={v.contactName}
          onChange={(e) => set("contactName", e.target.value)}
          aria-invalid={!!errors.contactName}
        />
      </Field>
      <Field label={t("optional", { label: tf("contactTitle") })} htmlFor="ap-title">
        <Input
          id="ap-title"
          maxLength={80}
          value={v.contactTitle}
          onChange={(e) => set("contactTitle", e.target.value)}
        />
      </Field>
      <Field label={tf("contactPhone")} htmlFor="ap-phone" error={errors.contactPhone}>
        <PhoneInput
          id="ap-phone"
          value={v.contactPhone}
          onChange={(value) => set("contactPhone", value)}
          invalid={!!errors.contactPhone}
        />
      </Field>
      <Field label={tf("contactEmail")} htmlFor="ap-email" error={errors.contactEmail}>
        <Input
          id="ap-email"
          type="email"
          dir="ltr"
          maxLength={200}
          value={v.contactEmail}
          onChange={(e) => set("contactEmail", e.target.value)}
          aria-invalid={!!errors.contactEmail}
        />
      </Field>
      <p className="text-muted text-[13px] sm:col-span-2">{t("contactHint")}</p>
    </div>
  );
}

function ServicesStep({ v, set, errors, options }) {
  const t = useTranslations("company.application");
  const tf = useTranslations("partnerFields");
  const locale = useLocale();
  const toggle = (key) =>
    set(
      "categories",
      v.categories.includes(key) ? v.categories.filter((k) => k !== key) : [...v.categories, key],
    );
  return (
    <div className="flex flex-col gap-4">
      <fieldset>
        <legend className="text-ink mb-2 text-sm font-medium">{tf("categories")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {options.categories.map((c) => {
            const on = v.categories.includes(c.key);
            return (
              <label
                key={c.key}
                className={cn(
                  "border-line hover:bg-paper/60 flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors",
                  on && "border-brand bg-brand-soft/40 hover:bg-brand-soft/50",
                )}
              >
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--color-brand)]"
                  checked={on}
                  onChange={() => toggle(c.key)}
                />
                <span className="min-w-0">
                  <span className="text-ink block text-sm font-semibold">
                    {pickName(locale, c.nameEn, c.nameAr)}
                  </span>
                  {pickName(locale, c.descriptionEn, c.descriptionAr) && (
                    <span className="text-muted mt-0.5 line-clamp-2 block text-[12.5px]">
                      {pickName(locale, c.descriptionEn, c.descriptionAr)}
                    </span>
                  )}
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
      <Field
        label={t("optional", { label: tf("servicesOther") })}
        htmlFor="ap-other"
        hint={t("otherHint")}
      >
        <Input
          id="ap-other"
          maxLength={300}
          value={v.servicesOther}
          onChange={(e) => set("servicesOther", e.target.value)}
        />
      </Field>
    </div>
  );
}

function OperationsStep({ v, set, errors, options }) {
  const t = useTranslations("company.application");
  const tf = useTranslations("partnerFields");
  const locale = useLocale();
  const toggle = (key) =>
    set("areas", v.areas.includes(key) ? v.areas.filter((k) => k !== key) : [...v.areas, key]);
  const all = v.areas.length === options.areas.length;
  return (
    <div className="flex flex-col gap-5">
      <fieldset>
        <div className="mb-2 flex items-center justify-between gap-3">
          <legend className="text-ink text-sm font-medium">{tf("areas")}</legend>
          <button
            type="button"
            className="text-brand text-[13px] font-semibold hover:underline"
            onClick={() => set("areas", all ? [] : options.areas.map((a) => a.key))}
          >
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
                  "h-9 rounded-full border px-3.5 text-[13px] font-medium transition-colors",
                  on
                    ? "border-brand bg-brand-soft text-brand-strong"
                    : "border-line bg-surface text-ink hover:bg-paper",
                )}
              >
                {on && <Check className="me-1 inline size-3.5" aria-hidden />}
                {pickName(locale, a.nameEn, a.nameAr)}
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
        <Field label={tf("employees")} htmlFor="ap-employees" error={errors.employees}>
          <Select
            id="ap-employees"
            value={v.employees}
            onChange={(e) => set("employees", e.target.value)}
            aria-invalid={!!errors.employees}
          >
            <option value="">{t("choose")}</option>
            {options.employees.map((o) => (
              <option key={o.key} value={o.key}>
                {optionLabel(locale, o)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("days")} htmlFor="ap-days" error={errors.hours}>
          <Select
            id="ap-days"
            value={v.hours.days}
            onChange={(e) => set("hours", { ...v.hours, days: e.target.value })}
            aria-invalid={!!errors.hours}
          >
            <option value="">{t("choose")}</option>
            {options.days.map((o) => (
              <option key={o.key} value={o.key}>
                {optionLabel(locale, o)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("from")} htmlFor="ap-from">
          <Input
            id="ap-from"
            type="time"
            dir="ltr"
            value={v.hours.from}
            onChange={(e) => set("hours", { ...v.hours, from: e.target.value })}
          />
        </Field>
        <Field label={t("to")} htmlFor="ap-to">
          <Input
            id="ap-to"
            type="time"
            dir="ltr"
            value={v.hours.to}
            onChange={(e) => set("hours", { ...v.hours, to: e.target.value })}
          />
        </Field>
      </div>
      <fieldset>
        <legend className="text-ink mb-2 text-sm font-medium">{tf("emergency")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {options.emergency.map((o) => (
            <label
              key={o.key}
              className={cn(
                "border-line flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm",
                v.emergency === o.key && "border-brand bg-brand-soft/40",
              )}
            >
              <input
                type="radio"
                name="emergency"
                className="size-4 accent-[var(--color-brand)]"
                checked={v.emergency === o.key}
                onChange={() => set("emergency", o.key)}
              />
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

function DocumentsStep({ app, options }) {
  const t = useTranslations("company.application");
  const td = useTranslations("company.documents");
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const remove = useRemoveDocument();
  const [confirm, confirmDialog] = useConfirm();
  const drop = async (doc) => {
    if (
      !(await confirm({
        title: td("removeTitle", { name: doc.name }),
        description: td("removeText"),
        confirmLabel: td("remove"),
      }))
    )
      return;
    remove.mutate(doc.id, {
      onSuccess: () => toast.success(td("removed")),
      onError: (err) => toast.error(errorMessage(err)),
    });
  };
  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted text-[13px]">
        {t("limits", { mb: options.upload.maxMb, files: options.upload.maxFiles })}
      </p>
      {options.documents.map((d) => {
        const docs = app.documents.filter((x) => x.kind === d.kind);
        return (
          <section key={d.kind} className="border-line rounded-xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-ink flex items-center gap-2 text-sm font-semibold">
                  {optionLabel(locale, d)}
                  {d.required ? (
                    <Badge tone="brand">{t("requiredDoc")}</Badge>
                  ) : (
                    <span className="text-muted text-[12px] font-normal">{t("optionalDoc")}</span>
                  )}
                </p>
                <p className="text-muted mt-0.5 text-[12.5px]">{td(`hints.${d.kind}`)}</p>
              </div>
              <DocumentUpload
                kind={d.kind}
                multiple={d.multiple}
                label={!d.multiple && docs.length ? td("replace") : td("add")}
              />
            </div>
            {docs.length > 0 && (
              <div className="mt-3">
                <FileList
                  files={docs}
                  load={companyPartnerService.file}
                  extra={(f) =>
                    f.removable && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-danger hover:bg-danger-soft"
                        onClick={() => drop(f)}
                        aria-label={td("removeLabel", { name: f.name })}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )
                  }
                />
              </div>
            )}
          </section>
        );
      })}
      {confirmDialog}
    </div>
  );
}

// ---------------------------------------------------------------- the summary

function Summary({ app, options, onEdit }) {
  const t = useTranslations("company.application");
  const tf = useTranslations("partnerFields");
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
      .map((x) => pickName(locale, x.nameEn, x.nameAr))
      .join(locale === "ar" ? "، " : ", ") || null;
  const block = (i, children) => (
    <section className="border-line rounded-xl border p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-ink text-sm font-semibold">{t(`steps.${STEPS[i].key}`)}</p>
        {onEdit && (
          <Button variant="ghost" size="sm" onClick={() => onEdit(i)}>
            <Pencil className="size-3.5" aria-hidden />
            {t("edit")}
          </Button>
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
          <Fact label={tf("legalName")}>{a.legalName}</Fact>
          <Fact label={tf("nameEn")} dir="ltr">
            {a.nameEn}
          </Fact>
          <Fact label={tf("nameAr")} dir="rtl">
            {a.nameAr}
          </Fact>
          <Fact label={tf("crNumber")} dir="ltr">
            {a.crNumber}
          </Fact>
          <Fact label={tf("companyType")}>{label("companyTypes", a.companyType)}</Fact>
          <Fact label={tf("city")}>{label("cities", a.city)}</Fact>
          <Fact label={tf("address")}>{a.address}</Fact>
          <Fact label={tf("website")} dir="ltr">
            {a.website}
          </Fact>
        </dl>,
      )}
      {block(
        1,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={tf("contactName")}>
            {[a.contactName, a.contactTitle].filter(Boolean).join(" · ")}
          </Fact>
          <Fact label={tf("contactPhone")} dir="ltr">
            {a.contactPhone}
          </Fact>
          <Fact label={tf("contactEmail")} dir="ltr">
            {a.contactEmail}
          </Fact>
        </dl>,
      )}
      {block(
        2,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={tf("categories")}>{names("categories", a.categories)}</Fact>
          <Fact label={tf("servicesOther")}>{a.servicesOther}</Fact>
        </dl>,
      )}
      {block(
        3,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={tf("areas")} className="sm:col-span-2">
            {names("areas", a.areas)}
          </Fact>
          <Fact label={tf("employees")}>{label("employees", a.employees)}</Fact>
          <Fact label={tf("hours")}>
            {a.hours?.days
              ? `${label("days", a.hours.days)} · ${a.hours.from ?? "?"}–${a.hours.to ?? "?"}`
              : null}
          </Fact>
          <Fact label={tf("emergency")}>{label("emergency", a.emergency)}</Fact>
        </dl>,
      )}
      {block(
        4,
        app.documents.length ? (
          <FileList
            files={app.documents}
            load={companyPartnerService.file}
            kindLabel={(f) => docLabel(f.kind)}
          />
        ) : (
          <p className="text-muted text-sm">{t("noDocuments")}</p>
        ),
      )}
    </div>
  );
}

function ReviewStep({ app, options, onEdit, consent, setConsent, replying }) {
  const t = useTranslations("company.application");
  const tf = useTranslations("partnerFields");
  const gapName = (g) => (g === "doc_cr" ? t("gapCr") : tf.has(g) ? tf(g) : g);
  return (
    <div className="flex flex-col gap-4">
      {app.gaps.length > 0 ? (
        <div className="bg-warning-soft/60 text-warning flex items-start gap-2.5 rounded-xl px-4 py-3 text-[13.5px]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">{t("missingTitle")}</p>
            <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {app.gaps.map((g) => (
                <li key={g}>
                  <button
                    type="button"
                    className="underline-offset-2 hover:underline"
                    onClick={() => onEdit(STEP_OF_GAP[g] ?? 0)}
                  >
                    {gapName(g)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <p className="bg-success-soft/60 text-success rounded-xl px-4 py-3 text-[13.5px] font-medium">
          {t("complete")}
        </p>
      )}
      <Summary app={app} options={options} onEdit={onEdit} />
      {replying ? (
        <p className="text-muted text-[13.5px]">{t("replyHint")}</p>
      ) : (
        <label className="border-line flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 text-[13.5px]">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-[var(--color-brand)]"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          <span>{t("consent")}</span>
        </label>
      )}
    </div>
  );
}

function ReadOnly({ app, options }) {
  const t = useTranslations("company.application");
  const tco = useTranslations("company");
  const locale = useLocale();
  return (
    <>
      <PageHeader title={t("sentTitle")} description={t("sentDescription")} />
      <Panel className="mb-5 p-5">
        <p className="text-ink font-semibold">{tco(`partnerStatus.${app.status}`)}</p>
        <div className="mt-2 max-w-xl">
          <StageBar stage={app.stage} />
        </div>
        {app.info && (
          <p className="text-muted mt-2 text-[13.5px]">
            {locale === "ar" ? app.info.ar : app.info.en}
          </p>
        )}
      </Panel>
      <Summary app={app} options={options} />
    </>
  );
}
