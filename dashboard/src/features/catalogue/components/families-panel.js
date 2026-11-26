"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { Input } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useErrorMessage } from "@/hooks/use-error-message";
import { savePicture } from "@/services/attachments.service";
import { CategoryPhoto, bothNames } from "../catalogue-ui";
import { useRefreshCatalogue, useUpdateFamily } from "../hooks/use-catalogue";

/**
 * Services & pricing -> Categories & services: the service families (C108). Their names come with the booking
 * form; Cleany's team gives each a subtitle and a photo, which the app shows with the family.
 */
export function FamiliesPanel({ families, canManage }) {
  const t = useTranslations("catalogue.families");
  const locale = useLocale();
  const [editing, setEditing] = useState(null);
  if (!families?.length) return null;

  return (
    <Panel className="mb-6">
      <PanelHeader title={t("title")} description={t("description")} />
      <ul className="divide-line divide-y">
        {families.map((f) => {
          const [name, other] = bothNames(locale, f.nameEn, f.nameAr);
          const subtitle = locale === "ar" ? f.subtitleAr || f.subtitleEn : f.subtitleEn || f.subtitleAr;
          return (
            <li key={f.key} className="flex items-center gap-3 px-5 py-3">
              <CategoryPhoto photo={f.photo} tint="#80612f" icon="sparkles" className="h-11 w-16" />
              <div className="min-w-0 flex-1">
                <p className="text-ink font-medium">
                  {name}
                  {other && (
                    <span className="text-muted font-normal">
                      {" · "}
                      <bdi>{other}</bdi>
                    </span>
                  )}
                </p>
                <p className="text-muted truncate text-[13px]">{subtitle || t("noSubtitle")}</p>
              </div>
              {canManage && (
                <Button variant="ghost" size="icon" onClick={() => setEditing(f)} aria-label={t("editLabel", { name })}>
                  <Pencil className="size-4" />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {editing && <FamilyDialog family={editing} onClose={() => setEditing(null)} />}
    </Panel>
  );
}

function FamilyDialog({ family, onClose }) {
  const t = useTranslations("catalogue.families");
  const tc = useTranslations("common");
  const tp = useTranslations("pictures");
  const errorMessage = useErrorMessage();
  const update = useUpdateFamily();
  const refresh = useRefreshCatalogue();
  const [v, setV] = useState({ subtitleEn: family.subtitleEn ?? "", subtitleAr: family.subtitleAr ?? "" });
  const [photo, setPhoto] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await update.mutateAsync({ key: family.key, subtitleEn: v.subtitleEn, subtitleAr: v.subtitleAr });
    } catch (err) {
      setSaving(false);
      return setError(errorMessage(err));
    }
    try {
      await savePicture({ ownerType: "service_family", ownerId: family.id, purpose: "photo", current: family.photo, choice: photo });
    } catch (err) {
      toast.error(tp("saveFailed", { reason: errorMessage(err) }));
    }
    await refresh();
    setSaving(false);
    toast.success(t("saved"));
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={t("dialogTitle", { name: family.nameEn })} description={t("dialogDescription")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("subtitleEn")} htmlFor="fam-sub-en" hint={t("subtitleHint")}>
          <Input id="fam-sub-en" dir="ltr" maxLength={120} value={v.subtitleEn} onChange={set("subtitleEn")} />
        </Field>
        <Field label={t("subtitleAr")} htmlFor="fam-sub-ar">
          <Input id="fam-sub-ar" dir="rtl" lang="ar" maxLength={120} value={v.subtitleAr} onChange={set("subtitleAr")} />
        </Field>
        <ImagePicker label={t("photo")} hint={t("photoHint")} current={family.photo} value={photo} onChange={setPhoto} aspect="aspect-[16/10]" width="w-60" />
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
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
