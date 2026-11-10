"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Info } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { Input, Select, controlClass } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { savePicture } from "@/services/attachments.service";
import { fromField, toField } from "../catalogue-ui";

const textarea = cn(controlClass, "h-auto min-h-20 py-2 leading-relaxed");

/** The ways a service can be priced: the booking form estimates only the catalogue's estimated services */
export const priceTypesFor = (pricing) => (pricing === "estimate" ? ["hourly", "fixed", "from", "quote"] : ["from", "quote"]);

/**
 * A company's service: its price, minimum hours, names and description, on or off. Used for Cleany's services
 * (the team: live at once, with a photo) and for a company's own (`reviewed`: a new name, description or photo
 * waits for Cleany's team). `onSave(body)` saves and resolves with the saved service; `errorMessage` reads an
 * error. The photo is saved after the service: through the Dashboard API, or `savePhoto(saved, choice)` (a
 * company's, through the Companies API); `photoCurrent` ({ urls }) and `photoHint` say what is shown now.
 */
export function ServicePriceDialog({ type, service, onSave, onClose, errorMessage, reviewed = false, withPhoto = false, onPhotoSaved, photoCurrent, photoHint, savePhoto }) {
  const t = useTranslations("servicePrice");
  const tc = useTranslations("common");
  const tp = useTranslations("pictures");
  const types = type.priceTypes ?? priceTypesFor(type.pricing);
  // A change waiting for Cleany is what the company last wrote: show it in the form
  const text = { ...service, ...(service?.pendingChanges ?? {}) };
  const [v, setV] = useState({
    priceType: service?.priceType ?? types[0],
    price: toField(service?.price),
    minHours: toField(service?.minHours),
    nameEn: text.nameEn ?? type.nameEn,
    nameAr: text.nameAr ?? type.nameAr,
    descriptionEn: text.descriptionEn ?? type.descriptionEn ?? "",
    descriptionAr: text.descriptionAr ?? type.descriptionAr ?? "",
    isActive: service?.isActive ?? true,
  });
  const [photo, setPhoto] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const hasPrice = v.priceType !== "quote";
  const timed = v.priceType === "hourly" || v.priceType === "fixed";

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    const price = fromField(v.price);
    const minHours = fromField(v.minHours);
    if (!v.nameEn.trim()) return setError(t("nameRequired"));
    if (hasPrice && (price === null || Number.isNaN(price) || price < 1)) return setError(t("priceRequired"));
    if (timed && Number.isNaN(minHours)) return setError(t("minHoursInvalid"));
    const body = {
      priceType: v.priceType,
      price: hasPrice ? price : null,
      minHours: timed ? minHours : null,
      nameEn: v.nameEn.trim(),
      nameAr: v.nameAr.trim(),
      descriptionEn: v.descriptionEn.trim(),
      descriptionAr: v.descriptionAr.trim(),
      isActive: v.isActive,
    };
    setSaving(true);
    let saved;
    try {
      saved = await onSave(body);
    } catch (err) {
      setSaving(false);
      return setError(errorMessage(err));
    }
    if (withPhoto && (photo.file || photo.remove)) {
      try {
        if (savePhoto) await savePhoto(saved, photo);
        else await savePicture({ ownerType: "company_service", ownerId: saved.id, purpose: "photo", current: service?.photo, choice: photo });
        await onPhotoSaved?.();
      } catch (err) {
        toast.error(tp("saveFailed", { reason: errorMessage(err) }));
      }
    }
    setSaving(false);
    // A partner's new service, or one turned down and changed, goes (back) to Cleany; new text on a live one waits
    const sent = reviewed && saved?.reviewStatus === "pending" && service?.reviewStatus !== "pending";
    toast.success(sent ? t("sent") : reviewed && (saved?.pendingChanges || photo.file) ? t("savedWaiting") : t(service ? "saved" : "added"));
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={service ? t("editTitle", { name: type.nameEn }) : t("addTitle", { name: type.nameEn })} description={t(`pricing.${type.pricing}`)} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("priceType")} htmlFor="sp-type">
            <Select id="sp-type" value={v.priceType} onChange={set("priceType")}>
              {types.map((k) => (
                <option key={k} value={k}>
                  {t(`types.${k}`)}
                </option>
              ))}
            </Select>
          </Field>
          {hasPrice && (
            <Field label={t(`priceLabel.${v.priceType}`)} htmlFor="sp-price" hint={t(`priceHint.${v.priceType}`)}>
              <Input id="sp-price" inputMode="decimal" dir="ltr" value={v.price} onChange={set("price")} />
            </Field>
          )}
          {timed && (
            <Field label={t("minHours")} htmlFor="sp-min" hint={t("minHoursHint", { hours: type.minHours ?? "–" })}>
              <Input id="sp-min" inputMode="decimal" dir="ltr" value={v.minHours} placeholder={toField(type.minHours)} onChange={set("minHours")} />
            </Field>
          )}
        </div>

        {reviewed && (
          <p className="bg-paper text-muted flex items-start gap-2 rounded-lg px-3 py-2 text-[13px]">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            {service?.reviewStatus === "approved" ? t("reviewedLive") : t("reviewedNew")}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("nameEn")} htmlFor="sp-name-en">
            <Input id="sp-name-en" dir="ltr" maxLength={100} value={v.nameEn} onChange={set("nameEn")} />
          </Field>
          <Field label={t("nameAr")} htmlFor="sp-name-ar">
            <Input id="sp-name-ar" dir="rtl" lang="ar" maxLength={100} value={v.nameAr} onChange={set("nameAr")} />
          </Field>
          <Field label={t("descriptionEn")} htmlFor="sp-desc-en">
            <textarea id="sp-desc-en" dir="ltr" rows={3} maxLength={1000} className={textarea} value={v.descriptionEn} onChange={set("descriptionEn")} />
          </Field>
          <Field label={t("descriptionAr")} htmlFor="sp-desc-ar">
            <textarea id="sp-desc-ar" dir="rtl" lang="ar" rows={3} maxLength={1000} className={textarea} value={v.descriptionAr} onChange={set("descriptionAr")} />
          </Field>
        </div>
        {withPhoto && (
          <ImagePicker
            label={t("photo")}
            hint={photoHint ?? t("photoHint")}
            current={photoCurrent !== undefined ? photoCurrent : (service?.photo ?? null)}
            value={photo}
            onChange={setPhoto}
            aspect="aspect-[4/3]"
            width="w-48"
          />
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
          <Button type="submit" loading={saving}>
            {reviewed && !service ? t("send") : tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
