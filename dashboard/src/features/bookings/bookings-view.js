"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, CalendarCheck2, Undo2 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FilterPanel, FiltersButton, useFilters } from "@/components/ui/filter-panel";
import { Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";
import { bookingsService } from "@/services/bookings.service";
import { pick, STATUS_TONE } from "@/features/orders/orders-view";

// Operations -> Bookings: every company's bookings (Cleany's own company included), to oversee them: the same tabs
// as the companies' Orders, filters (status, company, service, visit days, search), newest first or by visit. A row
// opens the booking (read-only: the company runs it in its own pages).

const TABS = ["all", "new", "upcoming", "active", "past"];
const STATUSES = ["received", "reviewing", "visit_approval", "visit_approved", "visit_scheduled", "inspected", "quote_sent", "quote_accepted", "quote_declined", "confirmed", "assigned", "in_progress", "completed", "cancelled", "unable"];
const NO_FILTERS = { q: "", status: "", companyId: "", category: "", from: "", to: "", sort: "" };

export function BookingsView() {
  const t = useTranslations("bookings");
  const to = useTranslations("orders");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [tab, setTab] = useState("all");
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("bookings", 20);
  const filters = useFilters(NO_FILTERS, { onChange: resetPage });
  const query = { tab, ...filters.applied, page, pageSize };
  const { data, isPending, isError, error, isFetching, refetch } = useQuery({ queryKey: ["bookings", query], queryFn: () => bookingsService.list(query), placeholderData: keepPreviousData, refetchInterval: 60_000 });
  const choices = useQuery({ queryKey: ["bookings", "filters"], queryFn: bookingsService.filters, staleTime: 5 * 60_000 });
  const f = filters.filters;
  const hasFilters = filters.activeCount > 0;

  const visit = (b) => {
    if (b.startAt) return format.dateTime(new Date(b.startAt), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Qatar" });
    if (b.preferredDate) return `${format.dateTime(new Date(`${b.preferredDate}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })} · ${b.timeWindow ? to(`window.${b.timeWindow}`) : ""}`;
    return "—";
  };

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("tabsLabel")}
            value={tab}
            onChange={(v) => {
              setTab(v);
              resetPage();
            }}
            options={TABS.map((v) => ({ value: v, label: `${t(`tabs.${v}`)}${data?.counts?.[v] !== undefined ? ` ${data.counts[v]}` : ""}` }))}
          />
          <div className="flex items-center gap-3">
            {isFetching && !isPending && <Spinner />}
            <FiltersButton open={filters.open} onToggle={filters.toggle} count={filters.activeCount} controls="booking-filters" />
          </div>
        </div>

        <FilterPanel id="booking-filters" open={filters.open} onClear={filters.clear} canClear={hasFilters}>
          <Field label={t("filters.search")} htmlFor="bf-q">
            <Input id="bf-q" type="search" value={f.q} onChange={filters.set("q")} placeholder={t("filters.searchHint")} />
          </Field>
          <Field label={t("filters.status")} htmlFor="bf-status">
            <Select id="bf-status" value={f.status} onChange={filters.set("status")}>
              <option value="">{t("filters.any")}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {to(`statuses.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("filters.company")} htmlFor="bf-company">
            <Select id="bf-company" value={f.companyId} onChange={filters.set("companyId")}>
              <option value="">{t("filters.any")}</option>
              {(choices.data?.companies ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(locale, c.nameEn, c.nameAr)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("filters.service")} htmlFor="bf-category">
            <Select id="bf-category" value={f.category} onChange={filters.set("category")}>
              <option value="">{t("filters.any")}</option>
              {(choices.data?.categories ?? []).map((c) => (
                <option key={c.key} value={c.key}>
                  {pick(locale, c.nameEn, c.nameAr)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("filters.from")} htmlFor="bf-from">
            <Input id="bf-from" type="date" value={f.from} max={f.to || undefined} onChange={filters.set("from")} />
          </Field>
          <Field label={t("filters.to")} htmlFor="bf-to">
            <Input id="bf-to" type="date" value={f.to} min={f.from || undefined} onChange={filters.set("to")} />
          </Field>
          <Field label={t("filters.sort")} htmlFor="bf-sort">
            <Select id="bf-sort" value={f.sort} onChange={filters.set("sort")}>
              {["", "oldest", "visit"].map((s) => (
                <option key={s || "newest"} value={s}>
                  {t(`sort.${s || "newest"}`)}
                </option>
              ))}
            </Select>
          </Field>
        </FilterPanel>

        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : data.items.length === 0 ? (
          <StateMessage
            icon={CalendarCheck2}
            title={hasFilters || tab !== "all" ? t("emptyFiltered") : t("empty")}
            action={hasFilters && <Button variant="secondary" onClick={filters.clear}>{t("clearFilters")}</Button>}
          />
        ) : (
          <>
            <Table dense className="min-w-[1000px]">
              <thead>
                <tr>
                  <Th>{t("columns.booking")}</Th>
                  <Th>{t("columns.company")}</Th>
                  <Th>{t("columns.customer")}</Th>
                  <Th>{t("columns.visit")}</Th>
                  <Th className="text-end">{t("columns.total")}</Th>
                  <Th>{t("columns.status")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((b) => (
                  <tr key={b.id} onClick={() => router.push(`/bookings/${b.id}`)} className="hover:bg-paper/50 cursor-pointer">
                    <Td>
                      <span className="text-ink font-semibold">
                        <bdi>{b.ref}</bdi>
                      </span>
                      <span className="text-muted block text-[12px]">{pick(locale, b.category.nameEn, b.category.nameAr)}</span>
                    </Td>
                    <Td>
                      <span className="text-ink">{pick(locale, b.company.nameEn, b.company.nameAr)}</span>
                      {b.company.cleany && <Badge className="ms-1.5" tone="brand">{t("cleany")}</Badge>}
                    </Td>
                    <Td>
                      <span className="text-ink">{b.customer.name}</span>
                      <span className="text-muted block text-[12px]" dir="ltr">
                        {b.customer.phone}
                      </span>
                    </Td>
                    <Td className="whitespace-nowrap">
                      {visit(b)}
                      {b.area && <span className="text-muted block text-[12px]">{pick(locale, b.area.nameEn, b.area.nameAr)}</span>}
                    </Td>
                    <Td className="text-end tabular-nums whitespace-nowrap">
                      {b.total === null ? to("byQuote") : formatMoney(b.total, locale)}
                      <span className="text-muted block text-[12px]">{to(`paymentStatus.${b.paymentStatus}`)}</span>
                    </Td>
                    <Td>
                      <Badge tone={STATUS_TONE[b.status] ?? "neutral"} dot>
                        {to(`statuses.${b.status}`)}
                      </Badge>
                      {b.cancelPending && (
                        <Badge tone="warning" className="ms-1.5">
                          <Undo2 className="size-3" aria-hidden />
                          {to("cancel.requested")}
                        </Badge>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>
    </>
  );
}
