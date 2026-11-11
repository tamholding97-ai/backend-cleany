"use client";

import { useState } from "react";
import { useLocale, useMessages, useTranslations } from "next-intl";
import { Building2, MailPlus, Plus } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useAuth } from "@/features/auth/auth-provider";
import { useAreas, useCatalogue } from "@/features/catalogue/hooks/use-catalogue";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { useAddCompany } from "../hooks/use-partners";
import { pickName } from "../partners-ui";

// Partners -> Add company (Super admin and Admin: companies.add). Two ways:
//  - invite: the company gets an email with a link to the website's partner page, where it fills in its
//    application itself (its email already confirmed there by a code); Cleany reviews it as usual;
//  - direct: the team fills in the application for a company it already knows; the company is approved at once
//    and its owner gets the welcome email to set a password. The agreement, profile and wallet follow as usual.

const textarea = cn(controlClass, "h-auto min-h-20 py-2 leading-relaxed");
const select = cn(controlClass, "pe-8");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The button on Applications and Companies, for those who may add companies */
export function AddCompanyButton() {
  const t = useTranslations("partners.add");
  const { can } = useAuth();
  const router = useRouter();
  if (!can("companies.add")) return null;
  return (
    <Button onClick={() => router.push("/companies/new")}>
      <Plus className="size-4" aria-hidden />
      {t("button")}
    </Button>
  );
}

const EMPTY = {
  email: "",
  legalName: "",
  nameEn: "",
  nameAr: "",
  crNumber: "",
  companyType: "",
  address: "",
  city: "",
  website: "",
  contactName: "",
  contactTitle: "",
  contactPhone: "",
  contactQid: "",
  categories: [],
  servicesOther: "",
  areas: [],
  employees: "",
  days: "",
  from: "08:00",
  to: "18:00",
  emergency: "",
  lang: "en",
  message: "",
};

export function AddCompanyView() {
  const t = useTranslations("partners.add");
  const tf = useTranslations("partnerFields");
  const tc = useTranslations("common");
  const tn = useTranslations("nav.items");
  const locale = useLocale();
  const messages = useMessages();
  const kit = messages.partnerKit ?? {};
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const add = useAddCompany();
  const catalogue = useCatalogue();
  const areas = useAreas();
  const [mode, setMode] = useState("invite");
  const [v, setV] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);

  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const toggle = (key, value) => setV((s) => ({ ...s, [key]: s[key].includes(value) ? s[key].filter((x) => x !== value) : [...s[key], value] }));
  const options = (list) => Object.entries(kit[list] ?? {}).map(([value, label]) => ({ value, label }));
  const categories = (catalogue.data?.categories ?? []).filter((c) => c.isActive !== false);
  const areaList = (areas.data?.areas ?? []).filter((a) => a.isActive !== false);

  const check = () => {
    const e = {};
    if (!EMAIL.test(v.email.trim())) e.email = t("errors.email");
    if (mode === "direct") {
      for (const key of ["legalName", "nameEn", "address", "contactName", "contactPhone"]) if (!v[key].trim()) e[key] = t("errors.required");
      for (const key of ["companyType", "city", "employees", "emergency", "days"]) if (!v[key]) e[key] = t("errors.choose");
      if (!v.categories.length) e.categories = t("errors.categories");
      if (!v.areas.length) e.areas = t("errors.areas");
      if (!(v.from && v.to && v.from < v.to)) e.days = t("errors.hours");
      if (v.crNumber.trim() && !/^[0-9]{3,12}(\/[0-9]{1,4})?$/.test(v.crNumber.trim())) e.crNumber = t("errors.cr");
      if (v.contactQid.trim() && !/^[0-9]{11}$/.test(v.contactQid.replace(/\s+/g, ""))) e.contactQid = t("errors.qid");
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = (e) => {
    e.preventDefault();
    setFormError(null);
    if (!check()) return;
    const common = { lang: v.lang, message: v.message.trim() || undefined };
    const body =
      mode === "invite"
        ? { mode, email: v.email.trim(), legalName: v.legalName.trim(), nameEn: v.nameEn.trim(), nameAr: v.nameAr.trim(), contactName: v.contactName.trim(), ...common }
        : {
            mode,
            ...common,
            legalName: v.legalName.trim(),
            nameEn: v.nameEn.trim(),
            nameAr: v.nameAr.trim(),
            crNumber: v.crNumber.trim(),
            companyType: v.companyType || null,
            address: v.address.trim(),
            city: v.city,
            website: v.website.trim(),
            contactName: v.contactName.trim(),
            contactTitle: v.contactTitle.trim(),
            contactPhone: v.contactPhone.trim(),
            contactEmail: v.email.trim(),
            contactQid: v.contactQid.trim(),
            categories: v.categories,
            servicesOther: v.servicesOther.trim(),
            areas: v.areas,
            employees: v.employees || null,
            hours: { days: v.days || undefined, from: v.from, to: v.to },
            emergency: v.emergency || null,
          };
    add.mutate(body, {
      onSuccess: (detail) => {
        toast.success(t(mode === "invite" ? "invited" : "added", { email: v.email.trim() }));
        router.push(`/applications/${detail.company.id}`);
      },
      onError: (err) => {
        if (err.code === "EMAIL_IN_USE") setErrors((s) => ({ ...s, email: errorMessage(err) }));
        else if (err.code === "CR_TAKEN") setErrors((s) => ({ ...s, crNumber: errorMessage(err) }));
        else setFormError(errorMessage(err));
      },
    });
  };

  const text = (key, { label = tf(key), required = false, dir, hint, type = "text" } = {}) => (
    <Field label={required ? `${label} *` : label} htmlFor={`add-${key}`} error={errors[key]} hint={hint}>
      <Input id={`add-${key}`} type={type} dir={dir} value={v[key]} onChange={set(key)} aria-invalid={!!errors[key]} />
    </Field>
  );
  const choose = (key, list, { label = tf(key), required = false } = {}) => (
    <Field label={required ? `${label} *` : label} htmlFor={`add-${key}`} error={errors[key]}>
      <select id={`add-${key}`} className={select} value={v[key]} onChange={set(key)} aria-invalid={!!errors[key]}>
        <option value="">{t("choose")}</option>
        {options(list).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
  const checks = (key, list) => (
    <fieldset>
      <legend className="text-ink mb-1.5 text-sm font-medium">{`${tf(key)} *`}</legend>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((o) => (
          <label key={o.key} className={cn("border-line flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm", v[key].includes(o.key) && "border-brand bg-brand-soft/40")}>
            <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={v[key].includes(o.key)} onChange={() => toggle(key, o.key)} />
            <span className="min-w-0 flex-1 truncate">{pickName(locale, o.nameEn, o.nameAr)}</span>
          </label>
        ))}
      </div>
      {errors[key] && (
        <p role="alert" className="text-danger mt-1.5 text-[13px]">
          {errors[key]}
        </p>
      )}
    </fieldset>
  );

  return (
    <>
      <Breadcrumbs items={[{ label: tn("companies"), href: "/companies" }, { label: t("title") }]} label={tc("breadcrumb")} />
      <PageHeader title={t("title")} description={t("description")} />

      <form onSubmit={submit} noValidate className="flex max-w-4xl flex-col gap-5">
        <div role="radiogroup" aria-label={t("how")} className="grid gap-3 sm:grid-cols-2">
          {[
            ["invite", MailPlus],
            ["direct", Building2],
          ].map(([key, Icon]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={mode === key}
              onClick={() => setMode(key)}
              className={cn("border-line bg-surface flex items-start gap-3 rounded-2xl border p-4 text-start transition-colors", mode === key ? "border-brand ring-brand/30 ring-2" : "hover:bg-paper/60")}
            >
              <Icon className={cn("mt-0.5 size-5 shrink-0", mode === key ? "text-brand" : "text-muted")} aria-hidden />
              <span>
                <span className="text-ink block font-semibold">{t(`mode.${key}.title`)}</span>
                <span className="text-muted mt-0.5 block text-[13px] leading-5">{t(`mode.${key}.text`)}</span>
              </span>
            </button>
          ))}
        </div>

        <Panel>
          <PanelHeader title={t(mode === "invite" ? "inviteTitle" : "companyTitle")} />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            {text("email", { label: t(mode === "invite" ? "inviteEmail" : "contactEmail"), required: true, dir: "ltr", type: "email", hint: t(mode === "invite" ? "inviteEmailHint" : "contactEmailHint") })}
            <Field label={t("lang")} htmlFor="add-lang" hint={t("langHint")}>
              <select id="add-lang" className={select} value={v.lang} onChange={set("lang")}>
                <option value="en">English</option>
                <option value="ar">العربية</option>
              </select>
            </Field>
            {text("legalName", { required: mode === "direct" })}
            {text("nameEn", { required: mode === "direct" })}
            {text("nameAr", { dir: "rtl" })}
            {text("contactName", { required: mode === "direct" })}
            {mode === "direct" && (
              <>
                {text("contactTitle")}
                {text("contactPhone", { required: true, dir: "ltr", type: "tel" })}
                {text("contactQid", { dir: "ltr", hint: t("optional") })}
                {text("crNumber", { dir: "ltr", hint: t("optional") })}
                {choose("companyType", "companyTypes", { required: true })}
                {choose("city", "cities", { required: true })}
                <div className="sm:col-span-2">{text("address", { required: true })}</div>
                {text("website", { dir: "ltr" })}
                {choose("employees", "employees", { required: true })}
              </>
            )}
          </div>
        </Panel>

        {mode === "direct" && (
          <Panel>
            <PanelHeader title={t("workTitle")} />
            <div className="flex flex-col gap-5 p-5">
              {catalogue.isPending ? <p className="text-muted text-sm">{tc("loading")}</p> : checks("categories", categories)}
              <Field label={tf("servicesOther")} htmlFor="add-servicesOther">
                <Input id="add-servicesOther" value={v.servicesOther} onChange={set("servicesOther")} />
              </Field>
              {areas.isPending ? <p className="text-muted text-sm">{tc("loading")}</p> : checks("areas", areaList)}
              <div className="grid gap-4 sm:grid-cols-3">
                {choose("days", "days", { label: tf("hours"), required: true })}
                <Field label={t("from")} htmlFor="add-from">
                  <Input id="add-from" type="time" dir="ltr" value={v.from} onChange={set("from")} />
                </Field>
                <Field label={t("to")} htmlFor="add-to">
                  <Input id="add-to" type="time" dir="ltr" value={v.to} onChange={set("to")} />
                </Field>
              </div>
              <div className="sm:max-w-xs">{choose("emergency", "emergency", { required: true })}</div>
            </div>
          </Panel>
        )}

        <Panel>
          <PanelHeader title={t("messageTitle")} />
          <div className="p-5">
            <Field label={t("message")} htmlFor="add-message" hint={t(mode === "invite" ? "messageInviteHint" : "messageDirectHint")}>
              <textarea id="add-message" rows={3} maxLength={1000} className={textarea} value={v.message} onChange={set("message")} dir="auto" />
            </Field>
          </div>
        </Panel>

        {formError && (
          <p role="alert" className="text-danger text-sm">
            {formError}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-3">
          <p className="text-muted me-auto text-[13px]">{t(mode === "invite" ? "inviteAfter" : "directAfter")}</p>
          <Button variant="secondary" onClick={() => router.push("/companies")}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={add.isPending}>
            {t(mode === "invite" ? "sendInvite" : "addApproved")}
          </Button>
        </div>
      </form>
    </>
  );
}
