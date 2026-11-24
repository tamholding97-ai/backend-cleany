"use client";

import { useMessages, useLocale, useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { FileText, X } from "lucide-react";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { partnersService } from "@/services/partners.service";
import { shopService } from "@/services/shop.service";

// Cleany Shop -> Shops -> Add shop (Cleany Mart step 6): a shop with a new company, added by Cleany's super admin
// (shop.add). The company only runs this shop: no cleaning services, no services profile. Its contact person is its
// owner and gets the welcome email to set a password; then it signs the agreement with the Cleany Mart annex, funds its
// wallet and gets its shop ready. Its documents (its CR certificate, its trade licence) are optional here. The shop's
// first branch can come with it, a new company or not.

export const NEW_COMPANY = "__new";

export const EMPTY_COMPANY = {
  legalName: "",
  nameEn: "",
  nameAr: "",
  crNumber: "",
  city: "",
  address: "",
  contactName: "",
  contactTitle: "",
  contactPhone: "",
  contactEmail: "",
  lang: "en",
  message: "",
};
export const EMPTY_BRANCH = { nameEn: "", nameAr: "", area: "", address: "", phone: "" };
/** The documents asked for here, in this order (the company page takes the others) */
export const SHOP_DOC_KINDS = ["cr", "trade"];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CR = /^[0-9]{3,12}(\/[0-9]{1,4})?$/;

/** What the new company still needs ({} when nothing); a document chosen needs its last valid day (delivery 7) */
export function companyErrors(c, t, files = {}) {
  const e = {};
  for (const k of ["legalName", "nameEn", "contactName", "contactPhone"]) if (!c[k].trim()) e[k] = t("required");
  if (!EMAIL.test(c.contactEmail.trim())) e.contactEmail = t("emailInvalid");
  if (c.crNumber.trim() && !CR.test(c.crNumber.trim())) e.crNumber = t("crInvalid");
  for (const kind of SHOP_DOC_KINDS) if (files[kind] && !/^\d{4}-\d{2}-\d{2}$/.test(files[`${kind}On`] ?? "")) e[`${kind}On`] = t("documentDateRequired");
  return e;
}

/** The body's `company`, trimmed */
export const companyBody = (c) => ({
  legalName: c.legalName.trim(),
  nameEn: c.nameEn.trim(),
  nameAr: c.nameAr.trim(),
  crNumber: c.crNumber.trim(),
  city: c.city,
  address: c.address.trim(),
  contactName: c.contactName.trim(),
  contactTitle: c.contactTitle.trim(),
  contactPhone: c.contactPhone.trim(),
  contactEmail: c.contactEmail.trim(),
  lang: c.lang,
  ...(c.message.trim() ? { message: c.message.trim() } : {}),
});

/** The body's `branch`: none when nothing is filled in; "Main branch" when it has no name */
export function branchBody(b) {
  const nameEn = b.nameEn.trim();
  const nameAr = b.nameAr.trim();
  if (!nameEn && !nameAr && !b.area && !b.address.trim() && !b.phone.trim()) return undefined;
  return {
    nameEn: nameEn || "Main branch",
    nameAr: nameAr || (nameEn ? "" : "الفرع الرئيسي"),
    area: b.area || null,
    address: b.address.trim(),
    phone: b.phone.trim(),
    main: true,
  };
}

/**
 * Uploads the chosen documents (with their last valid day: files.crOn, files.tradeOn; after delivery 8, the trade
 * licence's number: files.tradeNo) to the new company -> the kinds that failed, with why
 */
export async function uploadDocuments(companyId, files) {
  const failed = [];
  for (const kind of SHOP_DOC_KINDS) {
    if (!files[kind]) continue;
    try {
      await partnersService.addDocument({ id: companyId, kind, file: files[kind], expiresOn: files[`${kind}On`], number: files[`${kind}No`]?.trim() || undefined });
    } catch (error) {
      failed.push({ kind, error });
    }
  }
  return failed;
}

export function NewCompanyFields({ value, onChange, errors, files, onFiles }) {
  const t = useTranslations("shop.stores.newCompany");
  const tf = useTranslations("partnerFields");
  const messages = useMessages();
  const kit = messages.partnerKit ?? {};
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const text = (k, { required = false, dir, type = "text", hint } = {}) => (
    <Field label={required ? `${tf(k)} *` : tf(k)} htmlFor={`nc-${k}`} error={errors[k]} hint={hint}>
      <Input id={`nc-${k}`} type={type} dir={dir} value={value[k]} onChange={set(k)} aria-invalid={!!errors[k]} />
    </Field>
  );
  return (
    <fieldset className="border-line flex flex-col gap-3 rounded-xl border p-4">
      <legend className="text-ink px-1 text-[13px] font-semibold">{t("title")}</legend>
      <p className="text-muted text-[13px]">{t("hint")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {text("legalName", { required: true })}
        {text("crNumber", { dir: "ltr", hint: t("optional") })}
        {text("nameEn", { required: true, dir: "ltr" })}
        {text("nameAr", { dir: "rtl" })}
        <Field label={tf("city")} htmlFor="nc-city">
          <Select id="nc-city" value={value.city} onChange={set("city")}>
            <option value="">{t("choose")}</option>
            {Object.entries(kit.cities ?? {}).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        {text("address")}
        {text("contactName", { required: true, hint: t("ownerHint") })}
        {text("contactTitle")}
        {text("contactPhone", { required: true, dir: "ltr", type: "tel" })}
        {text("contactEmail", { required: true, dir: "ltr", type: "email", hint: t("emailHint") })}
        <Field label={t("lang")} htmlFor="nc-lang" hint={t("langHint")}>
          <Select id="nc-lang" value={value.lang} onChange={set("lang")}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </Select>
        </Field>
        <Field label={t("message")} htmlFor="nc-message" hint={t("messageHint")}>
          <Input id="nc-message" maxLength={1000} value={value.message} onChange={set("message")} dir="auto" />
        </Field>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-ink text-[13px] font-medium">{t("documents")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {SHOP_DOC_KINDS.map((kind) => (
            <DocumentChoice
              key={kind}
              kind={kind}
              label={kit.docKinds?.[kind] ?? kind}
              file={files[kind] ?? null}
              onChange={(file) => onFiles({ ...files, [kind]: file, ...(file ? {} : { [`${kind}On`]: "", [`${kind}No`]: "" }) })}
              expiresOn={files[`${kind}On`] ?? ""}
              onDate={(day) => onFiles({ ...files, [`${kind}On`]: day })}
              number={kind === "trade" ? (files.tradeNo ?? "") : null}
              onNumber={(no) => onFiles({ ...files, tradeNo: no })}
              error={errors[`${kind}On`]}
            />
          ))}
        </div>
        <p className="text-muted text-[12px]">{t("documentsHint")}</p>
      </div>
    </fieldset>
  );
}

function DocumentChoice({ kind, label, file, onChange, expiresOn, onDate, number, onNumber, error }) {
  const t = useTranslations("shop.stores.newCompany");
  const id = `nc-doc-${kind}`;
  return (
    <div className="flex flex-col gap-1.5">
    <div className="border-line flex min-h-11 items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-[13px]">
      <FileText className="text-muted size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="text-ink block font-medium">{label}</span>
        <span className="text-muted block truncate text-[12px]">{file ? file.name : t("noFile")}</span>
      </span>
      {file ? (
        <button type="button" className="text-muted hover:text-ink rounded p-1" onClick={() => onChange(null)} aria-label={t("removeFile", { name: label })}>
          <X className="size-4" aria-hidden />
        </button>
      ) : (
        <label htmlFor={id} className="text-brand-strong cursor-pointer font-medium hover:underline">
          {t("choose")}
        </label>
      )}
      <input
        id={id}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(e) => {
          const chosen = e.target.files?.[0] ?? null;
          e.target.value = "";
          if (chosen) onChange(chosen);
        }}
      />
    </div>
      {/* Delivery 7: its last valid day (the reminders and Partners -> Documents follow it) */}
      {file && (
        <Field label={t("documentDate")} htmlFor={`${id}-on`} error={error}>
          <Input id={`${id}-on`} type="date" min="2000-01-01" max="2100-12-31" dir="ltr" value={expiresOn} onChange={(e) => onDate(e.target.value)} aria-invalid={!!error} />
        </Field>
      )}
      {/* After delivery 8: the trade licence's number (optional) */}
      {file && number !== null && (
        <Field label={t("documentNumber")} htmlFor={`${id}-no`}>
          <Input id={`${id}-no`} maxLength={40} dir="ltr" autoComplete="off" value={number} onChange={(e) => onNumber(e.target.value)} />
        </Field>
      )}
    </div>
  );
}

export function FirstBranchFields({ value, onChange }) {
  const t = useTranslations("shop.stores.firstBranch");
  const locale = useLocale();
  const areas = useQuery({ queryKey: ["shop", "areas"], queryFn: shopService.areas });
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const list = Array.isArray(areas.data) ? areas.data : (areas.data?.areas ?? []);
  return (
    <fieldset className="border-line flex flex-col gap-3 rounded-xl border p-4">
      <legend className="text-ink px-1 text-[13px] font-semibold">{t("title")}</legend>
      <p className="text-muted text-[13px]">{t("hint")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("nameEn")} htmlFor="fb-nen">
          <Input id="fb-nen" maxLength={80} value={value.nameEn} onChange={set("nameEn")} dir="ltr" placeholder={t("namePlaceholder")} />
        </Field>
        <Field label={t("nameAr")} htmlFor="fb-nar">
          <Input id="fb-nar" maxLength={80} value={value.nameAr} onChange={set("nameAr")} dir="rtl" />
        </Field>
        <Field label={t("area")} htmlFor="fb-area">
          <Select id="fb-area" value={value.area} onChange={set("area")}>
            <option value="">{t("chooseArea")}</option>
            {list.map((a) => (
              <option key={a.key} value={a.key}>
                {locale === "ar" ? a.nameAr || a.nameEn : a.nameEn}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("phone")} htmlFor="fb-phone">
          <Input id="fb-phone" type="tel" maxLength={20} value={value.phone} onChange={set("phone")} dir="ltr" placeholder="+974 5555 1234" />
        </Field>
        <Field label={t("address")} htmlFor="fb-address" className="sm:col-span-2">
          <Input id="fb-address" maxLength={300} value={value.address} onChange={set("address")} />
        </Field>
      </div>
    </fieldset>
  );
}
