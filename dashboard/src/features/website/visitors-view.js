"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { leadsService } from "@/services/website-leads.service";

// Website -> Visitors: cleany.qa's visitors over 7, 30 or 90 days, counted without cookies (one browser on one day),
// against the period before; by day, the pages, where they came from, campaigns, devices and languages. The office's
// own connections (Inquiries & leads -> Settings) aren't counted.

function Change({ now, before }) {
  const t = useTranslations("visitors");
  if (!before) return <span className="text-muted text-[12px]">{t("noBefore")}</span>;
  const pct = Math.round(((now - before) / before) * 100);
  return (
    <span className={cn("text-[12px] font-semibold", pct > 0 ? "text-success" : pct < 0 ? "text-danger" : "text-muted")}>
      {pct > 0 ? "+" : ""}
      {pct}% {t("vsBefore")}
    </span>
  );
}

function TopList({ title, rows, label, total }) {
  const t = useTranslations("visitors");
  const max = Math.max(1, ...rows.map((r) => r.visitors));
  return (
    <Panel>
      <h2 className="text-ink border-line border-b px-5 py-3 text-[15px] font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-muted px-5 py-4 text-[13px]">{t("nothing")}</p>
      ) : (
        <ul className="flex flex-col gap-1.5 px-5 py-3">
          {rows.map((r) => (
            <li key={r.key} className="relative flex items-center justify-between gap-3 py-1 text-[13px]">
              <span className="bg-brand-soft absolute inset-y-0 start-0 rounded-md" style={{ width: `${(r.visitors / max) * 100}%` }} aria-hidden />
              <span className="text-ink relative truncate ps-2" dir="auto">
                {label(r.key)}
              </span>
              <span className="text-ink relative pe-1 font-semibold tabular-nums">
                {r.visitors}
                {total ? <span className="text-muted ms-1 font-normal">({Math.round((r.visitors / total) * 100)}%)</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function VisitorsView() {
  const t = useTranslations("visitors");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [days, setDays] = useState(30);
  const { data, isPending, isError, error, refetch, isFetching } = useQuery({ queryKey: ["visitors", days], queryFn: () => leadsService.visitors({ days }), placeholderData: keepPreviousData });

  const header = (
    <PageHeader
      title={t("title")}
      description={t("description")}
      actions={
        <Select aria-label={t("period")} value={String(days)} onChange={(e) => setDays(Number(e.target.value))} className="w-44">
          {[7, 30, 90].map((d) => (
            <option key={d} value={d}>
              {t("lastDays", { count: d })}
            </option>
          ))}
        </Select>
      }
    />
  );
  if (isPending)
    return (
      <>
        {header}
        <div className="grid h-64 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      </>
    );
  if (isError)
    return (
      <>
        {header}
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      </>
    );

  const max = Math.max(1, ...data.byDay.map((d) => d.visitors));
  const dayLabel = (day, opts) => format.dateTime(new Date(`${day}T12:00:00`), opts);
  const totalVisitors = data.totals.visitors;

  return (
    <>
      {header}
      <div className={cn("flex flex-col gap-4", isFetching && "opacity-70")}>
        <div className="grid gap-4 sm:grid-cols-3">
          {["visitors", "views", "leads"].map((k) => (
            <Panel key={k} className="px-5 py-4">
              <p className="text-muted text-[13px]">{t(`total.${k}`)}</p>
              <p className="text-ink text-3xl font-semibold tabular-nums">{format.number(data.totals[k])}</p>
              <Change now={data.totals[k]} before={data.previous[k]} />
            </Panel>
          ))}
        </div>

        <Panel className="px-5 py-4">
          <h2 className="text-ink mb-3 text-[15px] font-semibold">{t("byDay")}</h2>
          <div className="flex h-44 items-end gap-[2px]" role="img" aria-label={t("byDayAria", { days })}>
            {data.byDay.map((d) => (
              <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end">
                <div className="bg-brand min-h-[2px] rounded-t-sm opacity-80 group-hover:opacity-100" style={{ height: `${(d.visitors / max) * 100}%` }} />
                <div className="bg-ink text-surface pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md px-2 py-1 text-[11.5px] whitespace-nowrap group-hover:block">
                  {dayLabel(d.day, { weekday: "short", day: "numeric", month: "short" })}: {t("tip", { visitors: d.visitors, views: d.views })}
                </div>
              </div>
            ))}
          </div>
          <div className="text-muted mt-1 flex justify-between text-[11.5px]">
            <span>{dayLabel(data.byDay[0].day, { day: "numeric", month: "short" })}</span>
            <span>{dayLabel(data.byDay.at(-1).day, { day: "numeric", month: "short" })}</span>
          </div>
        </Panel>

        <div className="grid items-start gap-4 lg:grid-cols-2">
          <TopList title={t("pages")} rows={data.pages} label={(k) => (k === "/" ? t("home") : k)} />
          <TopList title={t("sources")} rows={data.sources} label={(k) => k || t("direct")} total={totalVisitors} />
          <TopList title={t("campaigns")} rows={data.campaigns} label={(k) => k} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TopList title={t("devices")} rows={data.devices} label={(k) => t(`device.${k}`)} total={totalVisitors} />
            <TopList title={t("languages")} rows={data.languages} label={(k) => t(`lang.${k}`)} total={totalVisitors} />
          </div>
        </div>
        <p className="text-muted text-[12.5px]">{t("howCounted")}</p>
      </div>
    </>
  );
}
