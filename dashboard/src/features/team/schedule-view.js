"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, CalendarDays, ChevronLeft, ChevronRight, ClipboardCheck, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { controlClass } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { cn } from "@/lib/cn";

// The schedule (Operations -> Schedule, and a company's Schedule page): a week, one row per team member, each day
// with their shift (or off, or a day off) and their jobs and site visits in order. On Cleany's side a company can be
// chosen (Cleany's own team first). `service` is the Dashboard API's or the Companies API's.

const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** "09:30", Qatar time */
const qatarClock = (iso) => new Date(Date.parse(iso) + 3 * 3600_000).toISOString().slice(11, 16);

export function ScheduleView({ service, useErrors, title, description, pickCompany = false }) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrors();
  const [from, setFrom] = useState(null); // null: this week from today
  const [companyId, setCompanyId] = useState(null);
  const query = { days: 7, ...(from ? { from } : {}), ...(companyId ? { companyId } : {}) };
  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["schedule", service.scope, query],
    queryFn: () => service.schedule(query),
    placeholderData: keepPreviousData,
  });
  const start = data?.from;
  const dayLabel = (day) => format.dateTime(new Date(`${day}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <>
      <PageHeader title={title} description={description} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" disabled={!start} onClick={() => setFrom(addDays(start, -7))} aria-label={t("prevWeek")}>
          <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden />
        </Button>
        <Button variant="secondary" size="sm" disabled={!data || start === data.today} onClick={() => setFrom(null)}>
          {t("thisWeek")}
        </Button>
        <Button variant="secondary" size="sm" disabled={!start} onClick={() => setFrom(addDays(start, 7))} aria-label={t("nextWeek")}>
          <ChevronRight className="size-4 rtl:rotate-180" aria-hidden />
        </Button>
        {start && (
          <span className="text-ink ms-1 text-sm font-medium">
            {dayLabel(start)} – {dayLabel(addDays(start, 6))}
          </span>
        )}
        {pickCompany && data?.companies && (
          <select
            className={cn(controlClass, "ms-auto w-full sm:w-72")}
            value={data.companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            aria-label={t("company")}
          >
            {data.companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.cleany ? t("cleanyTeam") : `${pick(locale, c.nameEn, c.nameAr)} · ${c.ref}`}
              </option>
            ))}
          </select>
        )}
      </div>

      <Panel>
        {isPending ? (
          <div className="grid h-40 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("scheduleFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : data.members.length === 0 ? (
          <StateMessage icon={CalendarDays} title={t("empty")} description={t("scheduleEmpty")} />
        ) : (
          <div className={cn("overflow-x-auto", isFetching && "opacity-70 transition-opacity")}>
            <table className="w-full min-w-[900px] border-collapse text-[13px]">
              <thead>
                <tr className="border-line border-b">
                  <th className="text-muted sticky start-0 z-10 w-44 bg-[var(--color-surface)] px-3 py-2.5 text-start text-[12px] font-semibold">{t("member")}</th>
                  {data.days.map((d) => {
                    const open = data.open?.find((o) => o.day === d);
                    return (
                      <th key={d} className={cn("px-2 py-2.5 text-start text-[12px] font-semibold", d === data.today ? "text-brand-strong" : "text-muted")}>
                        {dayLabel(d)}
                        {open && (
                          <span className={cn("block text-[11px] font-medium", open.hours ? "text-muted" : "text-danger")} dir="ltr">
                            {open.hours ? `${open.hours.from}–${open.hours.to}` : open.holiday ? t("holiday") : t("companyClosed")}
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {data.members.map((m) => (
                  <tr key={m.id} className="border-line border-b last:border-b-0 align-top">
                    <td className="sticky start-0 z-10 bg-[var(--color-surface)] px-3 py-2.5">
                      <span className={cn("block font-medium", m.status === "active" ? "text-ink" : "text-muted")}>{pick(locale, m.name, m.nameAr)}</span>
                      <span className="text-muted block text-[12px]">{m.status === "active" ? m.jobTitle || " " : t("statuses.inactive")}</span>
                    </td>
                    {m.days.map((d) => (
                      <td key={d.day} className={cn("px-1.5 py-2", d.day === data.today && "bg-brand-soft/25")}>
                        <ScheduleCell cell={d} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="text-muted mt-3 text-[12.5px]">{t("scheduleNote")}</p>
    </>
  );
}

function ScheduleCell({ cell }) {
  const t = useTranslations("team");
  const off = cell.shift === "off" || cell.shift === "day_off";
  return (
    <div className="flex min-h-14 flex-col gap-1">
      <span className={cn("w-fit rounded text-[11.5px] font-medium", off ? "text-muted" : "text-ink/70", cell.shift?.special && "bg-gold/20 text-ink px-1")} dir="ltr" title={cell.shift?.special ? t("dates") : undefined}>
        {cell.shift === "off" ? t("off") : cell.shift === "day_off" ? t("dayOff") : `${cell.shift.from}–${cell.shift.to}`}
      </span>
      {cell.items.map((i) => (
        <span
          key={`${i.kind}-${i.bookingId}-${i.start}`}
          className={cn("rounded-md px-1.5 py-1 text-[11.5px] leading-4", i.kind === "visit" ? "bg-gold/15 text-ink" : "bg-brand-soft text-brand-strong")}
          title={[i.customer, i.area].filter(Boolean).join(" · ")}
        >
          <span className="flex items-center gap-1 font-semibold" dir="ltr">
            {i.kind === "visit" ? <Search className="size-3 shrink-0" aria-hidden /> : <ClipboardCheck className="size-3 shrink-0" aria-hidden />}
            {qatarClock(i.start)}–{qatarClock(i.end)}
          </span>
          <span className="block truncate">
            <bdi>{i.ref}</bdi>
            {i.kind === "visit" && ` · ${t("siteVisit")}`}
          </span>
        </span>
      ))}
    </div>
  );
}
