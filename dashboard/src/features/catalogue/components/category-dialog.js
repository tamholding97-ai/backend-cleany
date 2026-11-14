"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { Input, Select, controlClass } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { savePicture } from "@/services/attachments.service";
import { CategoryPhoto, ICON_KEYS, IconChip } from "../catalogue-ui";
import { useRefreshCatalogue, useUpdateCategory } from "../hooks/use-catalogue";

const textarea = cn(controlClass, "h-auto min-h-20 py-2 leading-relaxed");
/** One per line (tips), or separated by commas (search words); blanks dropped */
const lines = (text) =>
  text
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
const words = (text) =>
  text
    .split(/[,،\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
const parsePosition = (p) => (p ?? "50% 50%").split(" ").map((v) => Number.parseInt(v, 10) || 0);

/** A category as the app shows it: names, description, icon, colour, photo and how the photo is cropped */
export function CategoryDialog({ category, onClose }) {
  const t = useTranslations("catalogue.category");
  const tc = useTranslations("common");
  const tp = useTranslations("pictures");
  const errorMessage = useErrorMessage();
  const update = useUpdateCategory();
  const refresh = useRefreshCatalogue();
  const [x0, y0] = parsePosition(category.photoPosition);
  const [v, setV] = useState({
    nameEn: category.nameEn,
    nameAr: category.nameAr,
    descriptionEn: category.descriptionEn,
    descriptionAr: category.descriptionAr,
    icon: category.icon,
    tint: category.tint,
    x: x0,
    y: y0,
    tipsEn: (category.tipsEn ?? []).join("\n"),
    tipsAr: (category.tipsAr ?? []).join("\n"),
    keywordsEn: (category.keywordsEn ?? []).join(", "),
    keywordsAr: (category.keywordsAr ?? []).join("، "),
  });
  const [photo, setPhoto] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!v.nameEn.trim() || !v.nameAr.trim()) return setError(t("namesRequired"));
    if (!/^#[0-9a-f]{6}$/i.test(v.tint)) return setError(t("tintInvalid"));
    setSaving(true);
    try {
      await update.mutateAsync({
        key: category.key,
        nameEn: v.nameEn,
        nameAr: v.nameAr,
        descriptionEn: v.descriptionEn,
        descriptionAr: v.descriptionAr,
        icon: v.icon,
        tint: v.tint.toLowerCase(),
        photoPosition: `${v.x}% ${v.y}%`,
        tipsEn: lines(v.tipsEn),
        tipsAr: lines(v.tipsAr),
        keywordsEn: words(v.keywordsEn),
        keywordsAr: words(v.keywordsAr),
      });
    } catch (err) {
      setSaving(false);
      return setError(errorMessage(err));
    }
    try {
      await savePicture({ ownerType: "service_category", ownerId: category.id, purpose: "photo", current: category.photo, choice: photo });
    } catch (err) {
      toast.error(tp("saveFailed", { reason: errorMessage(err) }));
    }
    await refresh();
    setSaving(false);
    toast.success(t("saved"));
    onClose();
  };

  // The photo as the app will crop it: the chosen file, else the saved one
  const previewPhoto = photo.file ? null : photo.remove ? null : category.photo;

  return (
    <Dialog open onClose={onClose} title={t("title", { name: category.nameEn })} description={t("description")} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("nameEn")} htmlFor="cat-name-en">
            <Input id="cat-name-en" dir="ltr" maxLength={80} value={v.nameEn} onChange={set("nameEn")} />
          </Field>
          <Field label={t("nameAr")} htmlFor="cat-name-ar">
            <Input id="cat-name-ar" dir="rtl" lang="ar" maxLength={80} value={v.nameAr} onChange={set("nameAr")} />
          </Field>
          <Field label={t("descriptionEn")} htmlFor="cat-desc-en">
            <textarea id="cat-desc-en" dir="ltr" rows={3} maxLength={300} className={textarea} value={v.descriptionEn} onChange={set("descriptionEn")} />
          </Field>
          <Field label={t("descriptionAr")} htmlFor="cat-desc-ar">
            <textarea id="cat-desc-ar" dir="rtl" lang="ar" rows={3} maxLength={300} className={textarea} value={v.descriptionAr} onChange={set("descriptionAr")} />
          </Field>
          <Field label={t("icon")} htmlFor="cat-icon" hint={t("iconHint")}>
            <div className="flex items-center gap-2">
              <IconChip icon={v.icon} tint={v.tint} />
              <Select id="cat-icon" value={v.icon} onChange={set("icon")} className="flex-1">
                {ICON_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </Select>
            </div>
          </Field>
          <Field label={t("tint")} htmlFor="cat-tint" hint={t("tintHint")}>
            <div className="flex items-center gap-2">
              <input type="color" aria-label={t("tint")} value={/^#[0-9a-f]{6}$/i.test(v.tint) ? v.tint : "#80612f"} onChange={set("tint")} className="border-line h-10 w-12 cursor-pointer rounded-lg border bg-transparent p-1" />
              <Input id="cat-tint" dir="ltr" maxLength={7} value={v.tint} onChange={set("tint")} className="font-mono" />
            </div>
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
          <ImagePicker label={t("photo")} hint={t("photoHint")} current={category.photo} value={photo} onChange={setPhoto} aspect="aspect-[16/10]" width="w-60" />
          <div className="flex flex-col gap-3">
            <p className="text-ink text-sm font-medium">{t("position")}</p>
            <p className="text-muted -mt-2 text-[13px]">{t("positionHint")}</p>
            <label className="flex items-center gap-3 text-[13px]">
              <span className="text-muted w-20">{t("across")}</span>
              <input type="range" min={0} max={100} value={v.x} onChange={(e) => setV((s) => ({ ...s, x: Number(e.target.value) }))} className="flex-1 accent-[var(--color-brand)]" />
              <span className="w-10 text-end tabular-nums">{v.x}%</span>
            </label>
            <label className="flex items-center gap-3 text-[13px]">
              <span className="text-muted w-20">{t("down")}</span>
              <input type="range" min={0} max={100} value={v.y} onChange={(e) => setV((s) => ({ ...s, y: Number(e.target.value) }))} className="flex-1 accent-[var(--color-brand)]" />
              <span className="w-10 text-end tabular-nums">{v.y}%</span>
            </label>
            {previewPhoto && (
              <div className="flex items-end gap-3">
                <div>
                  <p className="text-muted mb-1 text-[12px]">{t("tile")}</p>
                  <CategoryPhoto photo={previewPhoto} position={`${v.x}% ${v.y}%`} tint={v.tint} icon={v.icon} className="size-20 rounded-2xl" />
                </div>
                <div>
                  <p className="text-muted mb-1 text-[12px]">{t("banner")}</p>
                  <CategoryPhoto photo={previewPhoto} position={`${v.x}% ${v.y}%`} tint={v.tint} icon={v.icon} className="h-20 w-48 rounded-2xl" />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("tipsEn")} htmlFor="cat-tips-en" hint={t("tipsHint")}>
            <textarea id="cat-tips-en" dir="ltr" rows={3} className={textarea} value={v.tipsEn} onChange={set("tipsEn")} />
          </Field>
          <Field label={t("tipsAr")} htmlFor="cat-tips-ar">
            <textarea id="cat-tips-ar" dir="rtl" lang="ar" rows={3} className={textarea} value={v.tipsAr} onChange={set("tipsAr")} />
          </Field>
          <Field label={t("keywordsEn")} htmlFor="cat-kw-en" hint={t("keywordsHint")}>
            <Input id="cat-kw-en" dir="ltr" value={v.keywordsEn} onChange={set("keywordsEn")} />
          </Field>
          <Field label={t("keywordsAr")} htmlFor="cat-kw-ar">
            <Input id="cat-kw-ar" dir="rtl" lang="ar" value={v.keywordsAr} onChange={set("keywordsAr")} />
          </Field>
        </div>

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
