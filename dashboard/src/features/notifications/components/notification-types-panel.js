"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AlertCircle, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAuth } from "@/features/auth/auth-provider";
import { useNotificationTypes, useUpdateNotificationType } from "../hooks/use-notifications";

/**
 * The notification types: the super admin switches each on or off (off = never sent), and for the
 * ones members may turn off in the app, whether they start on. Their names and descriptions are what
 * the app shows.
 */
export function NotificationTypesPanel() {
  const t = useTranslations("notificationsPage.types");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canEdit = can("notifications.settings");
  const { data, isPending, isError, error, refetch } = useNotificationTypes();
  const update = useUpdateNotificationType();
  const [editing, setEditing] = useState(null);

  const save = (type, changes, message) =>
    update.mutate(
      { key: type.key, ...changes },
      { onSuccess: (saved) => message && toast.success(message(saved)), onError: (err) => toast.error(errorMessage(err)) },
    );

  return (
    <Panel>
      <PanelHeader title={t("title")} description={t(canEdit ? "description" : "descriptionReadOnly")} />
      {isPending ? (
        <div className="grid h-32 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage
          icon={AlertCircle}
          title={t("loadFailed")}
          description={errorMessage(error)}
          action={
            <Button variant="secondary" onClick={() => refetch()}>
              {tc("retry")}
            </Button>
          }
        />
      ) : (
        <ul className="divide-line divide-y">
          {data.items.map((type) => (
            <li key={type.key} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-ink font-semibold">{type.name}</p>
                  <Badge tone={type.isActive ? "success" : "neutral"} dot>
                    {type.isActive ? t("on") : t("off")}
                  </Badge>
                  <Badge tone="neutral">{type.memberCanTurnOff ? t("membersChoose") : t("alwaysSent")}</Badge>
                </div>
                <p className="text-muted mt-0.5 text-[13px]">{type.description}</p>
                {type.memberCanTurnOff && type.turnedOff > 0 && <p className="text-muted mt-0.5 text-xs">{t("turnedOff", { count: type.turnedOff })}</p>}
              </div>
              <label className="flex items-center gap-2 text-[13px]">
                <Switch
                  checked={type.isActive}
                  disabled={!canEdit || type.alwaysOn || update.isPending}
                  label={t("sendLabel", { name: type.name })}
                  onChange={(isActive) => save(type, { isActive }, (saved) => t(saved.isActive ? "turnedOnToast" : "turnedOffToast", { name: saved.name }))}
                />
                {t("send")}
              </label>
              {type.memberCanTurnOff && (
                <label className="flex items-center gap-2 text-[13px]">
                  <Switch
                    checked={type.defaultOn}
                    disabled={!canEdit || !type.isActive || update.isPending}
                    label={t("defaultLabel", { name: type.name })}
                    onChange={(defaultOn) => save(type, { defaultOn }, (saved) => t("defaultSaved", { name: saved.name }))}
                  />
                  {t("defaultOn")}
                </label>
              )}
              {canEdit && (
                <Button variant="ghost" size="icon" onClick={() => setEditing(type)} aria-label={t("editLabel", { name: type.name })}>
                  <Pencil className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <EditTypeDialog type={editing} onClose={() => setEditing(null)} />}
    </Panel>
  );
}

/** The type's name and description in both languages (what the app shows). */
function EditTypeDialog({ type, onClose }) {
  const t = useTranslations("notificationsPage.types");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const update = useUpdateNotificationType();
  const [values, setValues] = useState({ nameEn: type.nameEn, nameAr: type.nameAr, descriptionEn: type.descriptionEn, descriptionAr: type.descriptionAr });
  const [error, setError] = useState(null);
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    if (!values.nameEn.trim() || !values.nameAr.trim()) return setError(t("nameRequired"));
    update.mutate(
      { key: type.key, ...values },
      {
        onSuccess: (saved) => {
          toast.success(t("saved", { name: saved.name }));
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };
  return (
    <Dialog open onClose={onClose} title={t("editTitle", { name: type.name })} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("nameEn")} htmlFor="nt-name-en">
            <Input id="nt-name-en" dir="ltr" maxLength={60} value={values.nameEn} onChange={set("nameEn")} />
          </Field>
          <Field label={t("nameAr")} htmlFor="nt-name-ar">
            <Input id="nt-name-ar" dir="rtl" lang="ar" maxLength={60} value={values.nameAr} onChange={set("nameAr")} />
          </Field>
          <Field label={t("descriptionEn")} htmlFor="nt-desc-en">
            <Input id="nt-desc-en" dir="ltr" maxLength={200} value={values.descriptionEn} onChange={set("descriptionEn")} />
          </Field>
          <Field label={t("descriptionAr")} htmlFor="nt-desc-ar">
            <Input id="nt-desc-ar" dir="rtl" lang="ar" maxLength={200} value={values.descriptionAr} onChange={set("descriptionAr")} />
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
          <Button type="submit" loading={update.isPending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
