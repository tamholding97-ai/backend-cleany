"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { cn } from "@/lib/cn";
import { companyTeamService } from "@/services/team.service";
import { DAYS } from "./team-view";

// The company's Working hours (/company/hours): each weekday open from–to or closed, and dates closed or with other
// hours (holidays, a short day, a Friday it opens). Customers can book only inside these hours, Cleany's service
// hours and a trained team member's shift. Saving also sets the hours customers read on the company's profile.

const section = "border-line bg-surface rounded-2xl border p-4 sm:p-5";

export function WorkHoursView() {
  const t = useTranslations("workHours");
  const tt = useTranslations("team");
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["work-hours"], queryFn: companyTeamService.workHours });

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {isPending ? (
        <div className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      ) : (
        <HoursForm key={JSON.stringify(data)} data={data} t={t} tt={tt} />
      )}
    </>
  );
}

function HoursForm({ data, t, tt }) {
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useCompanyErrorMessage();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: companyTeamService.saveWorkHours,
    onSuccess: (fresh) => {
      queryClient.setQueryData(["work-hours"], fresh);
      return Promise.all([queryClient.invalidateQueries({ queryKey: ["schedule"] }), queryClient.invalidateQueries({ queryKey: ["company-profile"] })]);
    },
  });
  const [week, setWeek] = useState(data.week);
  const [dates, setDates] = useState(data.dates);
  const [add, setAdd] = useState({ day: "", closed: true, from: "09:00", to: "13:00" });
  const [error, setError] = useState(null);
  const dateLabel = (d) => format.dateTime(new Date(`${d}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  const setDay = (d, patch) => setWeek((w) => ({ ...w, [d]: patch === null ? null : { ...(w[d] ?? data.service[d] ?? { from: "08:00", to: "18:00" }), ...patch } }));
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    if (!DAYS.some((d) => week[d])) return setError(t("errors.noDay"));
    if (DAYS.some((d) => week[d] && !(week[d].from < week[d].to))) return setError(t("errors.hours"));
    save.mutate(
      { week, dates },
      { onSuccess: () => toast.success(t("saved")), onError: (err) => setError(errorMessage(err)) },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {!data.saved && <p className="bg-brand-soft/50 text-brand-strong rounded-xl px-4 py-3 text-[13px]">{t("notSaved")}</p>}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* The week */}
        <section className={section}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-ink text-[15px] font-semibold">{t("week")}</h2>
            <span className="text-muted text-[12.5px]">{tt("shiftHint")}</span>
          </div>
          <div className="divide-line flex flex-col divide-y">
            {DAYS.map((d) => {
              const h = week[d];
              const service = data.service[d];
              return (
                <div key={d} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0 md:flex-nowrap">
                  <span className="text-ink w-16 shrink-0 text-[13.5px] font-semibold">{tt(`dayShort.${d}`)}</span>
                  <div className="bg-paper flex rounded-full p-0.5" role="radiogroup" aria-label={tt(`dayShort.${d}`)}>
                    {[true, false].map((open) => (
                      <button
                        key={String(open)}
                        type="button"
                        role="radio"
                        aria-checked={Boolean(h) === open}
                        disabled={open && !service}
                        onClick={() => setDay(d, open ? {} : null)}
                        className={cn("h-8 rounded-full px-4 text-[13px] font-semibold disabled:opacity-40", Boolean(h) === open ? "bg-surface text-ink shadow-sm" : "text-muted")}
                      >
                        {t(open ? "open" : "closed")}
                      </button>
                    ))}
                  </div>
                  {h ? (
                    <div className="flex items-center gap-2">
                      <Input type="time" dir="ltr" className="h-9 w-32" value={h.from} onChange={(e) => setDay(d, { from: e.target.value })} aria-label={`${tt(`dayShort.${d}`)} ${tt("from")}`} />
                      <span className="text-muted" aria-hidden>
                        –
                      </span>
                      <Input type="time" dir="ltr" className="h-9 w-32" value={h.to} onChange={(e) => setDay(d, { to: e.target.value })} aria-label={`${tt(`dayShort.${d}`)} ${tt("to")}`} />
                    </div>
                  ) : (
                    <span className="text-muted text-[13px]">{t("closedText")}</span>
                  )}
                  <span className="text-muted ms-auto shrink-0 text-[12px] whitespace-nowrap" dir="ltr">
                    {service ? t("cleanyHours", { from: service.from, to: service.to }) : t("cleanyClosed")}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Dates */}
        <section className={section}>
          <h2 className="text-ink text-[15px] font-semibold">{t("dates")}</h2>
          <p className="text-muted mt-0.5 mb-3 text-[12.5px]">{t("datesHint")}</p>
          <div className="flex flex-col gap-2.5">
            <div className="flex gap-2">
              <Input type="date" dir="ltr" className="min-w-0 flex-1" value={add.day} onChange={(e) => setAdd((a) => ({ ...a, day: e.target.value }))} aria-label={tt("date")} />
              <div className="bg-paper flex rounded-full p-0.5">
                {[true, false].map((closed) => (
                  <button
                    key={String(closed)}
                    type="button"
                    aria-pressed={add.closed === closed}
                    onClick={() => setAdd((a) => ({ ...a, closed }))}
                    className={cn("h-8 rounded-full px-3 text-[12.5px] font-semibold", add.closed === closed ? "bg-surface text-ink shadow-sm" : "text-muted")}
                  >
                    {t(closed ? "closed" : "otherHours")}
                  </button>
                ))}
              </div>
            </div>
            {!add.closed && (
              <div className="flex items-center gap-2">
                <Input type="time" dir="ltr" className="h-9 flex-1" value={add.from} onChange={(e) => setAdd((a) => ({ ...a, from: e.target.value }))} aria-label={tt("from")} />
                <span className="text-muted" aria-hidden>
                  –
                </span>
                <Input type="time" dir="ltr" className="h-9 flex-1" value={add.to} onChange={(e) => setAdd((a) => ({ ...a, to: e.target.value }))} aria-label={tt("to")} />
              </div>
            )}
            <Button
              variant="secondary"
              disabled={!add.day || (!add.closed && !(add.from < add.to))}
              onClick={() => {
                setDates((x) => Object.fromEntries(Object.entries({ ...x, [add.day]: add.closed ? null : { from: add.from, to: add.to } }).sort(([a], [b]) => a.localeCompare(b))));
                setAdd((a) => ({ ...a, day: "" }));
              }}
            >
              <Plus className="size-4" aria-hidden />
              {t("addDate")}
            </Button>
          </div>
          {Object.keys(dates).length ? (
            <ul className="divide-line mt-3 flex flex-col divide-y">
              {Object.entries(dates).map(([d, h]) => (
                <li key={d} className="flex items-center gap-2 py-2 text-[13px]">
                  <span className="text-ink flex-1">{dateLabel(d)}</span>
                  <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-medium", h ? "bg-brand-soft text-brand-strong" : "bg-danger-soft text-danger")} dir="ltr">
                    {h ? `${h.from}–${h.to}` : t("closed")}
                  </span>
                  <button type="button" onClick={() => setDates((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== d)))} aria-label={tt("removeDate", { day: d })} className="hover:bg-ink/10 rounded-full p-1">
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted mt-3 text-[12.5px]">{t("noDates")}</p>
          )}
        </section>
      </div>

      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <div className="border-line bg-paper/95 sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-3 rounded-2xl border px-4 py-3 backdrop-blur">
        <p className="text-muted me-auto text-[12.5px]">{t("after")}</p>
        <Button type="submit" loading={save.isPending}>
          {tc("save")}
        </Button>
      </div>
    </form>
  );
}
