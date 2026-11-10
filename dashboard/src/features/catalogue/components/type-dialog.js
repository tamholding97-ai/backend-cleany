"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, controlClass } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { ICON_KEYS, fromField, iconFor, toField, workerHours } from "../catalogue-ui";
import { useCreateType, useUpdateType } from "../hooks/use-catalogue";

const textarea = cn(controlClass, "h-auto min-h-20 py-2 leading-relaxed");
const MODEL = ["minHours", "baseHours", "roomHours", "bathHours", "sqmPerHour"];

/** A catalogue service: its names, icon, whether the booking form estimates it, and how long it takes */
export function TypeDialog({ category, type, onClose }) {
  const t = useTranslations("catalogue.type");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const create = useCreateType();
  const update = useUpdateType();
  const cleaning = category.family === "cleaning";
  const [v, setV] = useState({
    nameEn: type?.nameEn ?? "",
    nameAr: type?.nameAr ?? "",
    descriptionEn: type?.descriptionEn ?? "",
    descriptionAr: type?.descriptionAr ?? "",
    icon: type?.icon || "dots",
    pricing: type?.pricing ?? (cleaning ? "estimate" : "quote"),
    isActive: type?.isActive ?? true,
    ...Object.fromEntries(MODEL.map((k) => [k, toField(type?.[k])])),
  });
  const [error, setError] = useState(null);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const model = Object.fromEntries(MODEL.map((k) => [k, fromField(v[k])]));
  const estimate = v.pricing === "estimate";
  const num = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
  const example = estimate && Object.values(model).every((n) => !Number.isNaN(n)) ? workerHours(model) : null;
  const Icon = iconFor(v.icon);

  const submit = (e) => {
    e.preventDefault();
    setError(null);
    if (!v.nameEn.trim() || !v.nameAr.trim()) return setError(t("namesRequired"));
    if (estimate && Object.values(model).some((n) => Number.isNaN(n))) return setError(t("numbersInvalid"));
    const body = {
      nameEn: v.nameEn,
      nameAr: v.nameAr,
      descriptionEn: v.descriptionEn,
      descriptionAr: v.descriptionAr,
      icon: v.icon,
      pricing: v.pricing,
      isActive: v.isActive,
      ...(estimate ? model : {}),
    };
    const done = {
      onSuccess: () => {
        toast.success(t(type ? "saved" : "added"));
        onClose();
      },
      onError: (err) => setError(errorMessage(err)),
    };
    if (type) update.mutate({ key: type.key, ...body }, done);
    else create.mutate({ categoryKey: category.key, ...body }, done);
  };

  return (
    <Dialog open onClose={onClose} title={type ? t("editTitle", { name: type.nameEn }) : t("addTitle", { category: category.nameEn })} description={t("description")} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("nameEn")} htmlFor="type-name-en">
            <Input id="type-name-en" dir="ltr" maxLength={100} value={v.nameEn} onChange={set("nameEn")} />
          </Field>
          <Field label={t("nameAr")} htmlFor="type-name-ar">
            <Input id="type-name-ar" dir="rtl" lang="ar" maxLength={100} value={v.nameAr} onChange={set("nameAr")} />
          </Field>
          <Field label={t("descriptionEn")} htmlFor="type-desc-en" hint={t("descriptionHint")}>
            <textarea id="type-desc-en" dir="ltr" rows={2} maxLength={500} className={textarea} value={v.descriptionEn} onChange={set("descriptionEn")} />
          </Field>
          <Field label={t("descriptionAr")} htmlFor="type-desc-ar">
            <textarea id="type-desc-ar" dir="rtl" lang="ar" rows={2} maxLength={500} className={textarea} value={v.descriptionAr} onChange={set("descriptionAr")} />
          </Field>
          <Field label={t("icon")} htmlFor="type-icon">
            <div className="flex items-center gap-2">
              <span className="border-line grid size-10 shrink-0 place-items-center rounded-lg border">
                <Icon className="size-4" aria-hidden />
              </span>
              <Select id="type-icon" value={v.icon} onChange={set("icon")} className="flex-1">
                {ICON_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </Select>
            </div>
          </Field>
          <Field label={t("pricing")} htmlFor="type-pricing" hint={cleaning ? t("pricingHint") : t("pricingQuoteOnly")}>
            <Select id="type-pricing" value={v.pricing} onChange={set("pricing")} disabled={!cleaning}>
              <option value="estimate">{t("estimate")}</option>
              <option value="quote">{t("quote")}</option>
            </Select>
          </Field>
        </div>

        {estimate && (
          <fieldset className="border-line rounded-xl border p-4">
            <legend className="text-ink px-1 text-sm font-medium">{t("timeModel")}</legend>
            <p className="text-muted mb-3 text-[13px]">{t("timeModelHint")}</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {MODEL.map((k) => (
                <Field key={k} label={t(`model.${k}`)} htmlFor={`type-${k}`}>
                  <Input id={`type-${k}`} inputMode="decimal" dir="ltr" value={v[k]} onChange={set(k)} />
                </Field>
              ))}
            </div>
            {example !== null && <p className="text-ink bg-paper mt-3 rounded-lg px-3 py-2 text-[13px]">{t("example", { hours: num(example) })}</p>}
          </fieldset>
        )}

        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={v.isActive} onChange={(e) => setV((s) => ({ ...s, isActive: e.target.checked }))} />
          {t("isActive")}
        </label>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={create.isPending || update.isPending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
