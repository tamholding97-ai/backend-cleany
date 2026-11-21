"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, ClipboardList, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useRouter } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";
import { ordersService } from "@/services/orders.service";

// The company's Bookings (a partner's, and Cleany's own company's): New (to accept), Upcoming, Active (today's or
// under way) and Past. An order opens on its own page with the next step.

export const ORDER_TABS = ["new", "upcoming", "active", "past"];
export const STATUS_TONE = {
  received: "warning",
  reviewing: "warning",
  confirmed: "brand",
  assigned: "brand",
  in_progress: "success",
  completed: "success",
  cancelled: "neutral",
  unable: "danger",
  quote_declined: "neutral",
};
export const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);

/** "Sun 23 Nov · Morning" before the arrival time is set, then "Sun 23 Nov · 09:00–12:00" */
export function useWhen() {
  const t = useTranslations("orders");
  const format = useFormatter();
  const day = (d) => format.dateTime(new Date(`${d}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const clock = (iso) => format.dateTime(new Date(iso), { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Qatar" });
  return (o) => {
    if (o.startAt) return `${format.dateTime(new Date(o.startAt), { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Qatar" })} · ${clock(o.startAt)}–${clock(o.endAt)}`;
    if (!o.preferredDate) return t("immediate");
    return `${day(o.preferredDate)} · ${t(`window.${o.timeWindow}`)}${o.immediate ? ` (${t("immediate")})` : ""}`;
  };
}

export function OrdersView() {
  const t = useTranslations("orders");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const when = useWhen();
  const errorMessage = useCompanyErrorMessage();
  const [tab, setTab] = useState("new");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const q = useDebouncedValue(search.trim(), 300);
  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["orders", tab, q, page, pageSize],
    queryFn: () => ordersService.list({ tab, q: q || undefined, page, pageSize }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const counts = data?.counts ?? {};
  const rows = data?.orders ?? [];

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <StatusTabs label={t("tabs")} value={tab} onChange={(k) => (setTab(k), setPage(1))} options={ORDER_TABS.map((k) => ({ value: k, label: t(`tab.${k}`, { count: counts[k] ?? 0 }), tooltip: t(`tabHint.${k}`) }))} />
        <div className="relative w-full sm:w-72">
          <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
          <Input value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} placeholder={t("search")} aria-label={t("search")} className="ps-9" />
        </div>
      </div>
      <Panel>
        {isPending ? (
          <div className="grid h-40 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : rows.length === 0 ? (
          <StateMessage icon={ClipboardList} title={q ? t("noMatch") : t(`empty.${tab}`)} />
        ) : (
          <Table className={isFetching ? "opacity-70 transition-opacity" : undefined}>
            <thead>
              <tr>
                <Th>{t("order")}</Th>
                <Th>{t("when")}</Th>
                <Th className="max-md:hidden">{t("customer")}</Th>
                <Th className="max-lg:hidden">{t("team")}</Th>
                <Th className="text-end">{t("total")}</Th>
                <Th>{t("status")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => {
                const go = () => router.push(`/company/orders/${o.id}`);
                return (
                  <tr key={o.id} tabIndex={0} onClick={go} onKeyDown={(e) => e.key === "Enter" && go()} className="hover:bg-paper/60 focus-visible:bg-paper/60 cursor-pointer outline-none">
                    <Td>
                      <span className="text-ink block font-semibold">
                        <bdi>{o.ref}</bdi>
                      </span>
                      <span className="text-muted block text-[12.5px]">{pick(locale, o.category.nameEn, o.category.nameAr)}</span>
                    </Td>
                    <Td className="whitespace-nowrap">{when(o)}</Td>
                    <Td className="max-md:hidden">
                      <span className="text-ink block">{o.customer}</span>
                      {o.area && <span className="text-muted block text-[12.5px]">{pick(locale, o.area.nameEn, o.area.nameAr)}</span>}
                    </Td>
                    <Td className="text-muted max-lg:hidden">{o.team.length ? o.team.join(", ") : o.status === "confirmed" ? <span className="text-warning">{t("noTeamYet")}</span> : "—"}</Td>
                    <Td className="text-end tabular-nums whitespace-nowrap">{o.total === null ? t("byQuote") : formatMoney(o.total, locale)}</Td>
                    <Td>
                      <Badge tone={STATUS_TONE[o.status] ?? "neutral"} dot>
                        {t(`statuses.${o.status}`)}
                      </Badge>
                      {o.cancelPending && (
                        <Badge tone="warning" className="ms-1.5">
                          {t("cancel.requested")}
                        </Badge>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {rows.length > 0 && <Pagination page={page} pageSize={pageSize} total={data?.total ?? rows.length} onPageChange={setPage} onPageSizeChange={(n) => (setPageSize(n), setPage(1))} />}
      </Panel>
    </>
  );
}
