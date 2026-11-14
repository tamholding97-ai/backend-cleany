"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, CalendarOff, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { DragHandle, useRowDrag } from "@/components/ui/row-drag";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import {
  useAreas,
  useClosedDays,
  useCreateArea,
  useCreateClosedDay,
  useDeleteClosedDay,
  useHours,
  useOrderAreas,
  useSaveHours,
  useUpdateArea,
  useUpdateClosedDay,
} from "../hooks/use-catalogue";
import { bothNames } from "../catalogue-ui";

/** Services & pricing -> Areas & hours: where customers book, when, and the days nobody can. */
export function AreasView() {
  const t = useTranslations("catalogue.areas");
  const { can } = useAuth();
  const canManage = can("catalogue.manage");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="flex flex-col gap-5">
          <HoursPanel canManage={canManage} />
          <ClosedDaysPanel canManage={canManage} />
        </div>
        <AreasPanel canManage={canManage} />
      </div>
    </>
  );
}

function Loading() {
  const tc = useTranslations("common");
  return (
    <div className="grid h-32 place-items-center">
      <Spinner label={tc("loading")} />
    </div>
  );
}

// ---------------------------------------------------------------- areas

function AreasPanel({ canManage }) {
  const t = useTranslations("catalogue.areas");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useAreas();
  const update = useUpdateArea();
  const order = useOrderAreas();
  const [editing, setEditing] = useState(undefined); // undefined closed · null new · an area
  const areas = data?.areas ?? [];
  const keys = areas.map((a) => a.key);
  const saveOrder = (next) => order.mutate(next, { onError: (err) => toast.error(errorMessage(err)) });
  const drag = useRowDrag(keys, saveOrder, { disabled: !canManage || order.isPending });
  const move = (key, step) => {
    const next = [...keys];
    const i = next.indexOf(key);
    if (!next[i + step]) return;
    [next[i], next[i + step]] = [next[i + step], next[i]];
    saveOrder(next);
  };
  return (
    <Panel>
      <PanelHeader
        title={t("areasTitle")}
        description={t("areasDescription")}
        actions={
          canManage && (
            <Button onClick={() => setEditing(null)}>
              <Plus className="size-4" aria-hidden />
              {t("addArea")}
            </Button>
          )
        }
      />
      {isPending ? (
        <Loading />
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      ) : areas.length === 0 ? (
        <StateMessage icon={MapPin} title={t("noAreas")} />
      ) : (
        <ul className="divide-line divide-y">
          {areas.map((a, i) => {
            const row = drag.rowProps(a.key);
            const [name, other] = bothNames(locale, a.nameEn, a.nameAr);
            return (
              <li key={a.key} {...row} className={cn("flex items-center gap-3 px-5 py-2.5", row.className)}>
                {canManage && <DragHandle {...drag.handleProps(a.key)} label={t("dragLabel", { name })} disabled={order.isPending} />}
                <div className="min-w-0 flex-1">
                  <p className="text-ink font-medium">{name}</p>
                  <p className="text-muted text-[12.5px]">
                    <bdi>{other}</bdi>
                  </p>
                </div>
                {!a.isActive && <Badge tone="warning">{t("off")}</Badge>}
                {a.boundary && <Badge tone="brand">{t("outlineSet")}</Badge>}
                <Switch
                  checked={a.isActive}
                  label={t("showLabel", { name })}
                  disabled={!canManage || update.isPending}
                  onChange={(isActive) => update.mutate({ key: a.key, isActive }, { onError: (err) => toast.error(errorMessage(err)) })}
                />
                {canManage && (
                  <>
                    <Button variant="ghost" size="icon" onClick={() => move(a.key, -1)} disabled={i === 0 || order.isPending} aria-label={t("up", { name })}>
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => move(a.key, 1)} disabled={i === areas.length - 1 || order.isPending} aria-label={t("down", { name })}>
                      <ArrowDown className="size-4" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => setEditing(a)} aria-label={t("editLabel", { name })}>
                      <Pencil className="size-4" />
                    </Button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editing !== undefined && <AreaDialog area={editing} onClose={() => setEditing(undefined)} />}
    </Panel>
  );
}

function AreaDialog({ area, onClose }) {
  const t = useTranslations("catalogue.areas");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const create = useCreateArea();
  const update = useUpdateArea();
  const [v, setV] = useState({
    nameEn: area?.nameEn ?? "",
    nameAr: area?.nameAr ?? "",
    zones: (area?.zones ?? []).join(", "),
    boundary: area?.boundary ? JSON.stringify(area.boundary) : "",
  });
  const [error, setError] = useState(null);
  const submit = (e) => {
    e.preventDefault();
    if (!v.nameEn.trim() || !v.nameAr.trim()) return setError(t("namesRequired"));
    const done = {
      onSuccess: () => {
        toast.success(t(area ? "areaSaved" : "areaAdded"));
        onClose();
      },
      onError: (err) => setError(errorMessage(err)),
    };
    // Zones: numbers separated by commas or spaces; the outline: GeoJSON as pasted (empty removes it)
    const zones = v.zones
      .split(/[\s,،]+/)
      .map((z) => Number(z))
      .filter((n) => Number.isInteger(n) && n > 0);
    const body = { nameEn: v.nameEn, nameAr: v.nameAr, zones, boundary: v.boundary.trim() || null };
    if (area) update.mutate({ key: area.key, ...body }, done);
    else create.mutate(body, done);
  };
  return (
    <Dialog open onClose={onClose} title={area ? t("editTitle") : t("addTitle")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("nameEn")} htmlFor="area-en">
          <Input id="area-en" dir="ltr" maxLength={80} value={v.nameEn} onChange={(e) => setV((s) => ({ ...s, nameEn: e.target.value }))} />
        </Field>
        <Field label={t("nameAr")} htmlFor="area-ar">
          <Input id="area-ar" dir="rtl" lang="ar" maxLength={80} value={v.nameAr} onChange={(e) => setV((s) => ({ ...s, nameAr: e.target.value }))} />
        </Field>
        <Field label={t("zones")} htmlFor="area-zones" hint={t("zonesHint")}>
          <Input id="area-zones" dir="ltr" inputMode="numeric" maxLength={300} value={v.zones} onChange={(e) => setV((s) => ({ ...s, zones: e.target.value }))} />
        </Field>
        <Field label={t("outline")} htmlFor="area-outline" hint={t("outlineHint")}>
          <textarea
            id="area-outline"
            dir="ltr"
            rows={4}
            spellCheck={false}
            className={cn(controlClass, "h-auto py-2 font-mono text-[12px]")}
            value={v.boundary}
            onChange={(e) => setV((s) => ({ ...s, boundary: e.target.value }))}
          />
        </Field>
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

// ---------------------------------------------------------------- hours

const DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];

function HoursPanel({ canManage }) {
  const t = useTranslations("catalogue.areas");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { data } = useHours();
  const save = useSaveHours();
  const [v, setV] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (data) setV({ hours: data.hours, windows: data.windows, leadMinutes: String(data.leadMinutes), daysAhead: String(data.daysAhead) });
  }, [data]);
  if (!v) return <Panel><Loading /></Panel>;

  const setDay = (d, value) => setV((s) => ({ ...s, hours: { ...s.hours, [d]: value } }));
  const setWindow = (k, patch) => setV((s) => ({ ...s, windows: s.windows.map((w) => (w.k === k ? { ...w, ...patch } : w)) }));
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    if (DAYS.every((d) => !v.hours[d])) return setError(t("allClosed"));
    const bad = DAYS.some((d) => v.hours[d] && !(v.hours[d][0] < v.hours[d][1])) || v.windows.some((w) => !(w.from < w.to));
    if (bad) return setError(t("timesInvalid"));
    save.mutate(
      { hours: v.hours, windows: v.windows, leadMinutes: Number(v.leadMinutes), daysAhead: Number(v.daysAhead) },
      { onSuccess: () => toast.success(t("hoursSaved")), onError: (err) => setError(errorMessage(err)) },
    );
  };
  const time = (value, onChange, label) => <Input type="time" dir="ltr" aria-label={label} className="h-9 w-36" value={value} onChange={(e) => onChange(e.target.value)} />;

  return (
    <Panel>
      <PanelHeader title={t("hoursTitle")} description={t("hoursDescription")} />
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 p-5">
        <fieldset disabled={!canManage} className="flex flex-col gap-4">
          <ul className="divide-line border-line divide-y rounded-xl border">
            {DAYS.map((d) => {
              const h = v.hours[d];
              return (
                <li key={d} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <Switch checked={Boolean(h)} onChange={(open) => setDay(d, open ? ["08:00", "20:00"] : null)} label={t("openLabel", { day: t(`dayNames.${d}`) })} disabled={!canManage} />
                  <span className="text-ink w-24 text-sm font-medium">{t(`dayNames.${d}`)}</span>
                  {h ? (
                    <span className="flex items-center gap-2 text-sm">
                      {time(h[0], (from) => setDay(d, [from, h[1]]), t("opens", { day: t(`dayNames.${d}`) }))}
                      <span className="text-muted">–</span>
                      {time(h[1], (to) => setDay(d, [h[0], to]), t("closes", { day: t(`dayNames.${d}`) }))}
                    </span>
                  ) : (
                    <span className="text-muted text-sm">{t("closed")}</span>
                  )}
                </li>
              );
            })}
          </ul>
          <div>
            <p className="text-ink text-sm font-medium">{t("windowsTitle")}</p>
            <p className="text-muted mb-2 text-[13px]">{t("windowsHint")}</p>
            <ul className="divide-line border-line divide-y rounded-xl border">
              {v.windows.map((w) => (
                <li key={w.k} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <span className="text-ink w-[8.5rem] text-sm font-medium">{t(`windows.${w.k}`)}</span>
                  <span className="flex items-center gap-2 text-sm">
                    {time(w.from, (from) => setWindow(w.k, { from }), t("windowFrom", { name: t(`windows.${w.k}`) }))}
                    <span className="text-muted">–</span>
                    {time(w.to, (to) => setWindow(w.k, { to }), t("windowTo", { name: t(`windows.${w.k}`) }))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("leadMinutes")} htmlFor="lead" hint={t("leadHint")}>
              <Input id="lead" inputMode="numeric" dir="ltr" value={v.leadMinutes} onChange={(e) => setV((s) => ({ ...s, leadMinutes: e.target.value }))} />
            </Field>
            <Field label={t("daysAhead")} htmlFor="ahead" hint={t("daysAheadHint")}>
              <Input id="ahead" inputMode="numeric" dir="ltr" value={v.daysAhead} onChange={(e) => setV((s) => ({ ...s, daysAhead: e.target.value }))} />
            </Field>
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        {canManage && (
          <div className="flex justify-end">
            <Button type="submit" loading={save.isPending}>
              {tc("save")}
            </Button>
          </div>
        )}
      </form>
    </Panel>
  );
}

// ---------------------------------------------------------------- closed days

function ClosedDaysPanel({ canManage }) {
  const t = useTranslations("catalogue.areas");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const { data, isPending } = useClosedDays();
  const remove = useDeleteClosedDay();
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(undefined);
  const days = data?.closedDays ?? [];
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const dateText = (day) => new Intl.DateTimeFormat(locale === "ar" ? "ar-QA" : "en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  const del = async (d) => {
    if (!(await confirm({ title: t("deleteTitle", { name: d.nameEn }), description: t("deleteText"), confirmLabel: t("delete") }))) return;
    remove.mutate(d.id, { onSuccess: () => toast.success(t("dayDeleted")), onError: (err) => toast.error(errorMessage(err)) });
  };
  return (
    <Panel>
      <PanelHeader
        title={t("closedTitle")}
        description={t("closedDescription")}
        actions={
          canManage && (
            <Button variant="secondary" onClick={() => setEditing(null)}>
              <Plus className="size-4" aria-hidden />
              {t("addDay")}
            </Button>
          )
        }
      />
      {isPending ? (
        <Loading />
      ) : days.length === 0 ? (
        <StateMessage icon={CalendarOff} title={t("noDays")} />
      ) : (
        <ul className="divide-line divide-y">
          {days.map((d) => (
            <li key={d.id} className={cn("flex items-center gap-3 px-5 py-2.5", d.day < today && "opacity-60")}>
              <div className="min-w-0 flex-1">
                <p className="text-ink font-medium">{dateText(d.day)}</p>
                <p className="text-muted text-[12.5px]">
                  {bothNames(locale, d.nameEn, d.nameAr)
                    .filter(Boolean)
                    .map((n, i) => (
                      <bdi key={i}>
                        {i ? " · " : ""}
                        {n}
                      </bdi>
                    ))}
                </p>
              </div>
              {d.day < today && <Badge>{t("past")}</Badge>}
              {canManage && d.day >= today && (
                <>
                  <Button variant="ghost" size="icon" onClick={() => setEditing(d)} aria-label={t("editDayLabel", { name: d.nameEn })}>
                    <Pencil className="size-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="text-danger hover:bg-danger-soft" onClick={() => del(d)} aria-label={t("deleteDayLabel", { name: d.nameEn })}>
                    <Trash2 className="size-4" />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing !== undefined && <ClosedDayDialog day={editing} today={today} onClose={() => setEditing(undefined)} />}
      {confirmDialog}
    </Panel>
  );
}

function ClosedDayDialog({ day, today, onClose }) {
  const t = useTranslations("catalogue.areas");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const create = useCreateClosedDay();
  const update = useUpdateClosedDay();
  const [v, setV] = useState({ day: day?.day ?? "", nameEn: day?.nameEn ?? "", nameAr: day?.nameAr ?? "" });
  const [error, setError] = useState(null);
  const submit = (e) => {
    e.preventDefault();
    if (!v.day || !v.nameEn.trim()) return setError(t("dayRequired"));
    if (v.day < today) return setError(t("dayPast"));
    const done = {
      onSuccess: () => {
        toast.success(t(day ? "daySaved" : "dayAdded"));
        onClose();
      },
      onError: (err) => setError(errorMessage(err)),
    };
    if (day) update.mutate({ id: day.id, ...v }, done);
    else create.mutate(v, done);
  };
  return (
    <Dialog open onClose={onClose} title={day ? t("editDayTitle") : t("addDayTitle")} description={t("dayDialogText")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("day")} htmlFor="closed-day">
          <Input id="closed-day" type="date" dir="ltr" min={today} value={v.day} onChange={(e) => setV((s) => ({ ...s, day: e.target.value }))} />
        </Field>
        <Field label={t("dayNameEn")} htmlFor="closed-en">
          <Input id="closed-en" dir="ltr" maxLength={100} value={v.nameEn} onChange={(e) => setV((s) => ({ ...s, nameEn: e.target.value }))} />
        </Field>
        <Field label={t("dayNameAr")} htmlFor="closed-ar">
          <Input id="closed-ar" dir="rtl" lang="ar" maxLength={100} value={v.nameAr} onChange={(e) => setV((s) => ({ ...s, nameAr: e.target.value }))} />
        </Field>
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
