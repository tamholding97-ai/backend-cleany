"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertCircle, Power } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useMaintenance, useSetMaintenance } from "../hooks/use-system";

/** "2026-10-17T15:30" (local time, for the input) from an ISO date-time, and back. */
const toLocalInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/**
 * Super Admin -> Maintenance: while on, the app shows the message below instead of working (the
 * dashboard keeps working). Optional end time: it turns off by itself then. Reaches the app within 15 s.
 */
export function MaintenanceView() {
  const t = useTranslations("maintenance");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useMaintenance();
  const save = useSetMaintenance();
  const [confirm, confirmDialog] = useConfirm();
  const [v, setV] = useState({ messageEn: "", messageAr: "", until: "" });

  useEffect(() => {
    if (data) setV({ messageEn: data.messageEn ?? "", messageAr: data.messageAr ?? "", until: toLocalInput(data.until) });
  }, [data]);

  if (isPending)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={tc("loading")} />
      </div>
    );
  if (isError)
    return <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />;

  const set = (key) => (e) => setV((x) => ({ ...x, [key]: e.target.value }));
  const submit = async (enabled) => {
    const ok = await confirm({ title: enabled ? t("confirmOn.title") : t("confirmOff.title"), description: enabled ? t("confirmOn.body") : t("confirmOff.body"), confirmLabel: enabled ? t("turnOn") : t("turnOff") });
    if (!ok) return;
    save.mutate(
      { enabled, messageEn: v.messageEn.trim() || null, messageAr: v.messageAr.trim() || null, until: enabled && v.until ? new Date(v.until).toISOString() : null },
      { onSuccess: () => toast.success(enabled ? t("on") : t("off")), onError: (e) => toast.error(errorMessage(e)) },
    );
  };
  const textarea = cn(controlClass, "h-auto min-h-20 py-2");

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel className="max-w-3xl p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-ink flex items-center gap-2 font-semibold">
            <Power className="size-5" aria-hidden />
            {t("status")}
          </h2>
          <Badge tone={data.active ? "danger" : "success"} dot>
            {data.active ? t("active") : t("inactive")}
          </Badge>
        </div>
        {data.changedAt && (
          <p className="text-muted mb-4 text-[13px]">{t("changed", { name: data.changedBy ?? "—", when: format.dateTime(new Date(data.changedAt), { dateStyle: "medium", timeStyle: "short" }) })}</p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("messageEn")} htmlFor="mm-en" hint={t("messageHint")}>
            <textarea id="mm-en" dir="ltr" rows={3} maxLength={300} className={textarea} value={v.messageEn} onChange={set("messageEn")} placeholder="We're improving things. Back by 6 pm." />
          </Field>
          <Field label={t("messageAr")} htmlFor="mm-ar">
            <textarea id="mm-ar" dir="rtl" lang="ar" rows={3} maxLength={300} className={textarea} value={v.messageAr} onChange={set("messageAr")} />
          </Field>
        </div>
        <Field label={t("until")} htmlFor="mm-until" hint={t("untilHint")} className="mt-4 max-w-xs">
          <Input id="mm-until" type="datetime-local" value={v.until} onChange={set("until")} />
        </Field>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          {data.active ? (
            <>
              <Button variant="secondary" onClick={() => submit(true)} loading={save.isPending}>
                {t("update")}
              </Button>
              <Button onClick={() => submit(false)} loading={save.isPending}>
                {t("turnOff")}
              </Button>
            </>
          ) : (
            <Button variant="danger" onClick={() => submit(true)} loading={save.isPending}>
              {t("turnOn")}
            </Button>
          )}
        </div>
      </Panel>
      {confirmDialog}
    </>
  );
}
