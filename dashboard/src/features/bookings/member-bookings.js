"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { CalendarCheck2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { pick, STATUS_TONE } from "@/features/orders/orders-view";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";
import { bookingsService } from "@/services/bookings.service";

/**
 * A customer's bookings (their page in Customers, for bookings.view): with every company, newest first, how many
 * and what they came to; a row opens the booking
 */
export function MemberBookings({ memberId }) {
  const t = useTranslations("bookings");
  const to = useTranslations("orders");
  const locale = useLocale();
  const format = useFormatter();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const query = { memberId, page, pageSize };
  const { data, isPending, isError, error } = useQuery({ queryKey: ["bookings", query], queryFn: () => bookingsService.list(query), placeholderData: keepPreviousData });
  const date = (b) => {
    const iso = b.startAt ?? (b.preferredDate ? `${b.preferredDate}T12:00:00Z` : b.createdAt);
    return format.dateTime(new Date(iso), { day: "numeric", month: "short", year: "numeric", timeZone: b.startAt ? "Asia/Qatar" : "UTC" });
  };
  return (
    <Panel className="mb-4">
      <div className="border-line flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
        <h2 className="text-ink text-[15px] font-semibold">{t("customerBookings")}</h2>
        {data && (
          <span className="text-muted text-[13px]">
            {t("customerSummary", { count: data.counts.all, done: data.counts.past })}
          </span>
        )}
      </div>
      {isPending ? (
        <div className="grid h-32 place-items-center">
          <Spinner />
        </div>
      ) : isError ? (
        <p className="text-danger px-5 py-4 text-sm">{errorMessage(error)}</p>
      ) : data.items.length === 0 ? (
        <StateMessage icon={CalendarCheck2} title={t("customerNone")} />
      ) : (
        <>
          <Table dense className="min-w-[760px]">
            <thead>
              <tr>
                <Th>{t("columns.booking")}</Th>
                <Th>{t("columns.company")}</Th>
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
                  <Td>{pick(locale, b.company.nameEn, b.company.nameAr)}</Td>
                  <Td className="whitespace-nowrap">{date(b)}</Td>
                  <Td className="text-end tabular-nums whitespace-nowrap">
                    {b.total === null ? to("byQuote") : formatMoney(b.total, locale)}
                    <span className="text-muted block text-[12px]">{to(`paymentStatus.${b.paymentStatus}`)}</span>
                  </Td>
                  <Td>
                    <Badge tone={STATUS_TONE[b.status] ?? "neutral"} dot>
                      {to(`statuses.${b.status}`)}
                    </Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </>
      )}
    </Panel>
  );
}
