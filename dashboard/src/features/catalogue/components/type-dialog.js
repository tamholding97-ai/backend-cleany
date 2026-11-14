"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { Input, Select, controlClass } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { ICON_KEYS, fromField, iconFor, toField, workerHours } from "../catalogue-ui";
import { useCreateType, useRefreshCatalogue, useUpdateType } from "../hooks/use-catalogue";
import { savePicture } from "@/services/attachments.service";

const textarea = cn(controlClass, "h-auto min-h-20 py-2 leading-relaxed");
const MODEL = ["minHours", "baseHours", "roomHours", "bathHours", "sqmPerHour"];
const LISTS = ["includedEn", "includedAr", "excludedEn", "excludedAr"];
/** One line per item, blank lines dropped */
const toLines = (text) =>
  text
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

/** A catalogue service: its names, icon, whether the booking form estimates it, and how long it takes */
export function TypeDialog({ category, type, onClose }) {
  const t = useTranslations("catalogue.type");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const create = useCreateType();
  const update = useUpdateType();
  const refresh = useRefreshCatalogue();
  const [photo, setPhoto] = useState({});
  const [saving, setSaving] = useState(false);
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
    summaryEn: type?.summaryEn ?? "",
    summaryAr: type?.summaryAr ?? "",
    ...Object.fromEntries(LISTS.map((k) => [k, (type?.[k] ?? []).join("\n")])),
    teamSize: type?.teamSize ? String(type.teamSize) : "",
    audience: type?.audience ?? "both",
    defaultHours: toField(type?.defaultHours),
    isFeatured: type?.isFeatured ?? false,
  });
  const [error, setError] = useState(null);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const model = Object.fromEntries(MODEL.map((k) => [k, fromField(v[k])]));
  const estimate = v.pricing === "estimate";
  const num = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
  const example = estimate && Object.values(model).every((n) => !Number.isNaN(n)) ? workerHours(model) : null;
  const Icon = iconFor(v.icon);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!v.nameEn.trim() || !v.nameAr.trim()) return setError(t("namesRequired"));
    if (estimate && Object.values(model).some((n) => Number.isNaN(n))) return setError(t("numbersInvalid"));
    const defaultHours = v.defaultHours.trim() ? fromField(v.defaultHours) : null;
    if (Number.isNaN(defaultHours)) return setError(t("numbersInvalid"));
    const body = {
      nameEn: v.nameEn,
      nameAr: v.nameAr,
      descriptionEn: v.descriptionEn,
      descriptionAr: v.descriptionAr,
      icon: v.icon,
      pricing: v.pricing,
      isActive: v.isActive,
      ...(estimate ? model : {}),
      summaryEn: v.summaryEn,
      summaryAr: v.summaryAr,
      ...Object.fromEntries(LISTS.map((k) => [k, toLines(v[k])])),
      teamSize: v.teamSize ? Number(v.teamSize) : null,
      audience: v.audience,
      defaultHours,
      isFeatured: v.isFeatured,
    };
    setSaving(true);
    try {
      const saved = type ? await update.mutateAsync({ key: type.key, ...body }) : await create.mutateAsync({ categoryKey: category.key, ...body });
      if (photo.file || photo.remove) {
        await savePicture({ ownerType: "service_type", ownerId: saved.id, purpose: "photo", current: type?.photo ?? null, choice: photo });
        await refresh();
      }
      toast.success(t(type ? "saved" : "added"));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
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

        <fieldset className="border-line rounded-xl border p-4">
          <legend className="text-ink px-1 text-sm font-medium">{t("inApp")}</legend>
          <div className="grid gap-4 md:grid-cols-[auto_minmax(0,1fr)]">
            <ImagePicker label={t("photo")} hint={t("photoHint")} current={type?.photo ?? null} value={photo} onChange={setPhoto} aspect="aspect-[4/3]" width="w-44" />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("summaryEn")} htmlFor="type-sum-en">
                <Input id="type-sum-en" dir="ltr" maxLength={200} value={v.summaryEn} onChange={set("summaryEn")} />
              </Field>
              <Field label={t("summaryAr")} htmlFor="type-sum-ar">
                <Input id="type-sum-ar" dir="rtl" lang="ar" maxLength={200} value={v.summaryAr} onChange={set("summaryAr")} />
              </Field>
              <Field label={t("audience")} htmlFor="type-aud">
                <Select id="type-aud" value={v.audience} onChange={set("audience")}>
                  {["home", "business", "both"].map((k) => (
                    <option key={k} value={k}>
                      {t(`audiences.${k}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("teamSize")} htmlFor="type-team">
                  <Select id="type-team" value={v.teamSize} onChange={set("teamSize")}>
                    <option value="">{t("teamAuto")}</option>
                    {[1, 2, 3, 4, 5].map((k) => (
                      <option key={k} value={String(k)}>
                        {k}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t("defaultHours")} htmlFor="type-hours" hint={t("defaultHoursHint")}>
                  <Input id="type-hours" inputMode="decimal" dir="ltr" value={v.defaultHours} onChange={set("defaultHours")} />
                </Field>
              </div>
            </div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {LISTS.map((k) => (
              <Field key={k} label={t(k)} htmlFor={`type-${k}`} hint={k === "includedEn" ? t("listHint") : undefined}>
                <textarea id={`type-${k}`} dir={k.endsWith("Ar") ? "rtl" : "ltr"} lang={k.endsWith("Ar") ? "ar" : undefined} rows={3} className={textarea} value={v[k]} onChange={set(k)} />
              </Field>
            ))}
          </div>
          <label className="mt-3 flex items-center gap-2.5 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={v.isFeatured} onChange={(e) => setV((s) => ({ ...s, isFeatured: e.target.checked }))} />
            {t("isFeatured")}
          </label>
        </fieldset>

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
          <Button type="submit" loading={saving}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
