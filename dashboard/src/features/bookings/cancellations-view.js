"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-provider";
import { pick } from "@/features/orders/orders-view";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { bookingsService } from "@/services/bookings.service";

// Operations -> Cancellation requests: customers' requests to cancel a partner's booking, waiting for the company
// (the visit soonest first) and decided (accepted, declined, or closed when the visit started). The company answers
// in its own Orders; Cleany's team (bookings.refund) can answer one a company left waiting.

const STATUSES = ["pending", "accepted", "declined", "lapsed", "all"];
const TONE = { pending: "warning", accepted: "danger", declined: "neutral", lapsed: "neutral" };

export function CancellationsView() {
  const t = useTranslations("bookings");
  const to = useTranslations("orders");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const { can } = useAuth();
  const canDecide = can("bookings.refund");
  const [status, setStatus] = useState("pending");
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search, 300);
  const [deciding, setDeciding] = useState(null);
  const [note, setNote] = useState("");
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("cancellations", 20);
  const query = { status, q: q || undefined, page, pageSize };
  const { data, isPending, isError, error, isFetching, refetch } = useQuery({ queryKey: ["cancellations", query], queryFn: () => bookingsService.cancellations(query), placeholderData: keepPreviousData, refetchInterval: 60_000 });
  const decide = useMutation({
    mutationFn: bookingsService.decide,
    onSuccess: () => {
      toast.success(t(deciding.decision === "accept" ? "cancelAccepted" : "cancelDeclined"));
      setDeciding(null);
      setNote("");
      queryClient.invalidateQueries({ queryKey: ["cancellations"] });
      queryClient.invalidateQueries({ queryKey: ["bookings"] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const when = (v) =>
    !v ? "—" : v.length === 10 ? format.dateTime(new Date(`${v}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : format.dateTime(new Date(v), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Qatar" });

  return (
    <>
      <PageHeader title={t("cancellationsTitle")} description={t("cancellationsDescription")} />
      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("filters.status")}
            value={status}
            onChange={(v) => {
              setStatus(v);
              resetPage();
            }}
            options={STATUSES.map((v) => ({ value: v, label: `${t(`cancelStatus.${v}`)}${data?.counts?.[v] !== undefined ? ` ${data.counts[v]}` : ""}` }))}
          />
          <div className="flex items-center gap-3">
            {isFetching && !isPending && <Spinner />}
            <Input
              type="search"
              aria-label={t("filters.search")}
              placeholder={t("filters.searchHint")}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                resetPage();
              }}
              className="w-56"
            />
          </div>
        </div>

        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : data.items.length === 0 ? (
          <StateMessage icon={Undo2} title={status === "pending" && !q ? t("noPending") : t("emptyFiltered")} />
        ) : (
          <>
            <Table dense className="min-w-[1000px]">
              <thead>
                <tr>
                  <Th>{t("columns.booking")}</Th>
                  <Th>{t("columns.company")}</Th>
                  <Th>{t("columns.customer")}</Th>
                  <Th>{t("columns.reason")}</Th>
                  <Th>{t("columns.visit")}</Th>
                  <Th className="text-end">{t("columns.fee")}</Th>
                  <Th>{t("columns.status")}</Th>
                  {canDecide && status === "pending" && <Th className="w-px" />}
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <Td>
                      <Link href={`/bookings/${r.bookingId}`} className="text-brand font-semibold hover:underline">
                        <bdi>{r.ref}</bdi>
                      </Link>
                      <span className="text-muted block text-[12px]">{t("asked", { when: when(r.createdAt) })}</span>
                    </Td>
                    <Td>{pick(locale, r.company.nameEn, r.company.nameAr)}</Td>
                    <Td>
                      <span className="text-ink">{r.customer.name}</span>
                      <span className="text-muted block text-[12px]" dir="ltr">
                        {r.customer.phone}
                      </span>
                    </Td>
                    <Td className="max-w-64">
                      {to(`cancel.reason.${r.reason}`)}
                      {r.note && (
                        <span className="text-muted block truncate text-[12px]" dir="auto" title={r.note}>
                          {r.note}
                        </span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap">{when(r.visit)}</Td>
                    <Td className="text-end tabular-nums whitespace-nowrap">{r.fee > 0 ? `${formatMoney(r.fee, locale)} · ${r.feePct}%` : t("free")}</Td>
                    <Td>
                      <Badge tone={TONE[r.status] ?? "neutral"}>{t(`cancelStatus.${r.status}`)}</Badge>
                      {r.decidedBy === "admin" && <span className="text-muted block text-[12px]">{t("byCleany")}</span>}
                    </Td>
                    {canDecide && status === "pending" && (
                      <Td className="whitespace-nowrap">
                        <div className="flex gap-1.5">
                          <Button size="sm" variant="secondary" onClick={() => setDeciding({ id: r.id, ref: r.ref, decision: "accept" })}>
                            {to("cancel.accept")}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setDeciding({ id: r.id, ref: r.ref, decision: "decline" })}>
                            {to("cancel.decline")}
                          </Button>
                        </div>
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>

      {deciding && (
        <Dialog open onClose={() => setDeciding(null)} title={`${to(deciding.decision === "accept" ? "cancel.acceptTitle" : "cancel.declineTitle")} · ${deciding.ref}`} description={t(deciding.decision === "accept" ? "acceptText" : "declineText")} closeLabel={tc("close")}>
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              decide.mutate({ id: deciding.id, decision: deciding.decision, note: note.trim() });
            }}
          >
            <Field label={t("noteForBoth")} htmlFor="cx-note">
              <textarea id="cx-note" rows={3} maxLength={500} className={cn(controlClass, "h-auto min-h-20 py-2")} value={note} onChange={(e) => setNote(e.target.value)} dir="auto" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeciding(null)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" variant={deciding.decision === "accept" ? "danger" : "primary"} loading={decide.isPending}>
                {to(deciding.decision === "accept" ? "cancel.accept" : "cancel.decline")}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
