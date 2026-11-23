"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, ArrowRight, History, Search } from "lucide-react";
import { CHANGE_AREA_TEXT, CHANGE_AREAS, CLEANY_ACTOR, changeValueText } from "@cleany/rules/change-log";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FilterPanel, FiltersButton, useFilters } from "@/components/ui/filter-panel";
import { Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { adminChangeLog, companyChangeLog } from "@/services/change-log.service";

// The change log (delivery 7, part 4): who changed what in a company, newest first, a day at a time, each field
// before -> after (never passwords or codes). For the company (its owner and managers: Change log) and for Cleany's
// team (Partners -> a company -> Change log). The company reads Cleany's team's changes to its shops as "Cleany";
// the team reads the person's name.

const NO_FILTERS = { area: "", by: "", from: "", to: "" };
/** The changes an entry shows before "Show all" (when it would hide more than two) */
const SHOWN = 4;
const EDIT = /\.(update|driver)$/;
const qatarDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Qatar" });

/** The company's page: Change log */
export function CompanyChangeLog() {
  const t = useTranslations("changeLog");
  return (
    <>
      <PageHeader title={t("title")} description={t("companyDescription")} />
      <ChangeLogPanel service={companyChangeLog} company />
    </>
  );
}

/** Partners -> a company -> Change log */
export function ChangeLogTab({ detail }) {
  const t = useTranslations("changeLog");
  return <ChangeLogPanel service={adminChangeLog(detail.company.id)} heading={t("title")} description={t("teamDescription")} />;
}

function ChangeLogPanel({ service, company = false, heading, description }) {
  const t = useTranslations("changeLog");
  const tc = useTranslations("common");
  const locale = useLocale();
  const lang = locale === "ar" ? "ar" : "en";
  const format = useFormatter();
  const adminError = useErrorMessage();
  const companyError = useCompanyErrorMessage();
  const errorMessage = company ? companyError : adminError;
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("change-log", 20);
  const filters = useFilters(NO_FILTERS, { onChange: resetPage });
  const query = { q: debounced || undefined, ...filters.applied, page, pageSize };
  const { data, isPending, isError, error, isFetching, refetch } = useQuery({
    queryKey: [...service.key, query],
    queryFn: () => service.list(query),
    placeholderData: keepPreviousData,
  });
  const f = filters.filters;
  const id = company ? "cl-own" : "cl-team";
  const cleanyName = company ? CLEANY_ACTOR[lang] : t("cleanyTeam");

  // A day's heading, then its entries
  const days = [];
  for (const item of data?.items ?? []) {
    const key = qatarDay.format(new Date(item.at));
    if (days.at(-1)?.key !== key) days.push({ key, at: item.at, items: [] });
    days.at(-1).items.push(item);
  }
  const dayName = (iso) => format.dateTime(new Date(iso), { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Qatar" });
  const time = (iso) => format.dateTime(new Date(iso), { hour: "numeric", minute: "2-digit", timeZone: "Asia/Qatar" });

  return (
    <Panel>
      {heading && <PanelHeader title={heading} description={description} />}
      <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div className="relative w-full max-w-sm">
          <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
            placeholder={t("search")}
            aria-label={t("search")}
            className="ps-9"
          />
        </div>
        <div className="flex items-center gap-3">
          {isFetching && !isPending && <Spinner />}
          <FiltersButton open={filters.open} onToggle={filters.toggle} count={filters.activeCount} controls={`${id}-filters`} />
        </div>
      </div>
      <FilterPanel id={`${id}-filters`} open={filters.open} onClear={filters.clear} canClear={filters.activeCount > 0}>
        <Field label={t("area")} htmlFor={`${id}-area`}>
          <Select id={`${id}-area`} value={f.area} onChange={filters.set("area")}>
            <option value="">{t("allAreas")}</option>
            {CHANGE_AREAS.map((a) => (
              <option key={a} value={a}>
                {CHANGE_AREA_TEXT[a][lang]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("who")} htmlFor={`${id}-by`}>
          <Select id={`${id}-by`} value={f.by} onChange={filters.set("by")}>
            <option value="">{t("everyone")}</option>
            {(data?.people ?? []).map((p) => (
              <option key={`${p.type}-${p.id}`} value={p.type === "cleany" ? "cleany" : p.id}>
                {p.type === "cleany" ? cleanyName : p.name || "—"}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("from")} htmlFor={`${id}-from`}>
          <Input id={`${id}-from`} type="date" value={f.from} max={f.to || undefined} onChange={filters.set("from")} />
        </Field>
        <Field label={t("to")} htmlFor={`${id}-to`}>
          <Input id={`${id}-to`} type="date" value={f.to} min={f.from || undefined} onChange={filters.set("to")} />
        </Field>
      </FilterPanel>

      {isPending ? (
        <div className="grid h-48 place-items-center">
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
      ) : data.items.length === 0 ? (
        <StateMessage icon={History} title={debounced || filters.activeCount ? t("noMatch") : t("empty")} description={debounced || filters.activeCount ? undefined : t("emptyHint")} />
      ) : (
        <>
          {days.map((d) => (
            <section key={d.key} aria-label={dayName(d.at)}>
              <h3 className="bg-paper/60 border-line text-muted border-b px-5 py-1.5 text-[12px] font-semibold">{dayName(d.at)}</h3>
              <ul className="divide-line divide-y">
                {d.items.map((item) => (
                  <Entry key={item.id} item={item} lang={lang} time={time(item.at)} company={company} cleanyName={cleanyName} />
                ))}
              </ul>
            </section>
          ))}
          <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </>
      )}
    </Panel>
  );
}

/** One change: what, to what, who and when, and its fields */
function Entry({ item, lang, time, company, cleanyName }) {
  const t = useTranslations("changeLog");
  const [all, setAll] = useState(false);
  const by = item.by;
  const who = by.label ? by.label[lang] : by.name || (by.type === "cleany" ? cleanyName : t("someone"));
  // Where the person works from: the Team app; for Cleany's team, a company login or Cleany's team (with the name)
  const from = by.type === "staff" ? t("byStaff") : company ? null : by.type === "company_user" ? t("byLogin") : by.type === "cleany" && by.name ? cleanyName : null;
  const store = item.store ? (lang === "ar" ? item.store.nameAr : item.store.nameEn) : null;
  const edit = EDIT.test(item.action);
  const long = item.changes.length > SHOWN + 2;
  const changes = all || !long ? item.changes : item.changes.slice(0, SHOWN);
  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-0.5">
        <p className="text-ink min-w-0 text-[13.5px] leading-snug">
          <span className="font-semibold">{item.actionText[lang]}</span>
          {item.entity.name && (
            <>
              {" · "}
              <bdi>{item.entity.name}</bdi>
            </>
          )}
        </p>
        <time dateTime={item.at} className="text-muted shrink-0 text-[12px] whitespace-nowrap tabular-nums">
          {time}
        </time>
      </div>
      <p className="text-muted mt-0.5 text-[12.5px]">
        <bdi className="text-ink font-medium">{who}</bdi>
        {from && ` (${from})`}
        {store && (
          <>
            {" · "}
            <bdi>{store}</bdi>
          </>
        )}
      </p>
      {item.changes.length > 0 && (
        <div className="bg-paper/50 border-line mt-2 rounded-lg border px-3 py-2 text-[12.5px]">
          <dl className="grid gap-1">
            {changes.map((c) => {
              // Before -> after for an edit; a value alone for something added and for what's said once (a reason)
              const arrow = c.kind !== "fact" && c.kind !== "reason" && (c.before !== null || edit);
              return (
                <div key={c.field} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                  <dt className="text-muted">{c.label[lang]}:</dt>
                  <dd className="text-ink min-w-0 break-words">
                    {arrow ? (
                      <>
                        <bdi className="text-muted">{changeValueText(c.field, c.before, lang)}</bdi>
                        <ArrowRight className="text-muted mx-1 inline size-3.5 align-[-2px] rtl:rotate-180" aria-hidden />
                        <span className="sr-only">{t("changedTo")}</span>
                        <bdi>{changeValueText(c.field, c.after, lang)}</bdi>
                      </>
                    ) : (
                      <bdi>{changeValueText(c.field, c.after, lang)}</bdi>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
          {long && (
            <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="text-brand mt-1 text-[12.5px] font-medium hover:underline">
              {all ? t("showLess") : t("showAll", { count: item.changes.length })}
            </button>
          )}
        </div>
      )}
    </li>
  );
}
