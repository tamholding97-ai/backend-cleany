"use client";

import { useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { AlertCircle, Check, CheckCheck, Download, MessageSquareText, Search, Undo2 } from "lucide-react";
import { feedbackService } from "@/services/feedback.service";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { useAppFeedbackList, useReviewFeedback } from "../hooks/use-feedback";

export const FEEDBACK_TYPES = ["issue", "improvement", "general"];
const TYPE_TONE = { issue: "danger", improvement: "brand", general: "neutral" };
const VIEWS = ["new", "reviewed", "all"];

export function FeedbackTypeBadge({ type }) {
  const t = useTranslations("feedback.app.types");
  return <Badge tone={TYPE_TONE[type]}>{t(type)}</Badge>;
}

/**
 * Feedback & Support -> Feedback: one-way feedback from the app (an issue, an improvement idea, general
 * feedback), newest first. No reply: the team reads it and marks it reviewed (one, or the whole page).
 * Long messages show two lines; a row opens the whole message with where it was sent from.
 */
export function AppFeedbackTab() {
  const t = useTranslations("feedback.app");
  const tc = useTranslations("common");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const errorMessage = useErrorMessage();
  const [view, setView] = useState("new");
  const [filters, setFilters] = useState({ type: "", platform: "" });
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState(null);
  const debounced = useDebouncedValue(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("app-feedback");
  const query = {
    view,
    ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
    search: debounced || undefined,
    page,
    pageSize,
  };
  const { data, isPending, isError, error, refetch, isFetching } = useAppFeedbackList(query);
  const review = useReviewFeedback();
  const [exporting, setExporting] = useState(false);
  const exportCsv = async () => {
    setExporting(true);
    try {
      await feedbackService.exportCsv(query);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  };
  const set = (key) => (e) => {
    setFilters((f) => ({ ...f, [key]: e.target.value }));
    resetPage();
  };
  const n = (v) => format.number(v ?? 0);
  const mark = (payload, done) =>
    review.mutate(payload, {
      onSuccess: () => toast.success(done),
      onError: (e) => toast.error(errorMessage(e)),
    });
  // From the list, so it follows "mark reviewed" without a reload
  const opened = data?.items.find((r) => r.id === openId) ?? null;
  const unreviewed = (data?.items ?? []).filter((r) => !r.reviewed).map((r) => r.id);
  const from = (r) =>
    [
      r.platform === "ios" ? "iOS" : r.platform === "android" ? "Android" : null,
      r.appVersion && `v${r.appVersion}`,
      r.deviceModel,
      r.locale && r.locale.toUpperCase(),
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <Panel>
      <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <StatusTabs
          label={t("title")}
          value={view}
          onChange={(v) => {
            setView(v);
            resetPage();
          }}
          options={VIEWS.map((v) => ({
            value: v,
            label: data ? `${t(`views.${v}`)} (${n(data.counts[v])})` : t(`views.${v}`),
          }))}
        />
        <div className="flex items-center gap-3">
          {isFetching && !isPending && <Spinner />}
          {unreviewed.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              disabled={review.isPending}
              onClick={() =>
                mark(
                  { ids: unreviewed, reviewed: true },
                  t("markedMany", { count: unreviewed.length }),
                )
              }
            >
              <CheckCheck className="size-4" aria-hidden />
              {t("markPage")}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={exportCsv} loading={exporting} disabled={!data?.total}>
            <Download className="size-4" aria-hidden />
            {tc("exportCsv")}
          </Button>
        </div>
      </div>
      <div className="border-line flex flex-wrap items-center gap-3 border-b px-5 py-3">
        <div className="relative w-full max-w-xs">
          <Search
            className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
            aria-hidden
          />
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
        <Select
          value={filters.type}
          onChange={set("type")}
          className="w-auto min-w-44"
          aria-label={t("columns.type")}
        >
          <option value="">{t("allTypes")}</option>
          {FEEDBACK_TYPES.map((type) => (
            <option key={type} value={type}>
              {t(`types.${type}`)} {data ? `(${n(data.counts.byType[type])})` : ""}
            </option>
          ))}
        </Select>
        <Select
          value={filters.platform}
          onChange={set("platform")}
          className="w-auto min-w-36"
          aria-label={t("columns.from")}
        >
          <option value="">{t("allPlatforms")}</option>
          <option value="ios">iOS</option>
          <option value="android">Android</option>
        </Select>
      </div>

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
        <StateMessage
          icon={MessageSquareText}
          title={
            view === "new" && !debounced && !filters.type && !filters.platform
              ? t("emptyNew")
              : t("empty")
          }
        />
      ) : (
        <>
          <Table className="min-w-[1000px]">
            <thead>
              <tr>
                <Th className="w-36">{t("columns.type")}</Th>
                <Th>{t("columns.message")}</Th>
                <Th>{t("columns.member")}</Th>
                <Th>{t("columns.from")}</Th>
                <Th>{t("columns.received")}</Th>
                <Th className="w-44">{t("columns.reviewed")}</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr
                  key={r.id}
                  tabIndex={0}
                  onClick={() => setOpenId(r.id)}
                  onKeyDown={(e) =>
                    e.key === "Enter" && e.target === e.currentTarget && setOpenId(r.id)
                  }
                  className={cn(
                    "hover:bg-paper/50 focus-visible:outline-brand cursor-pointer",
                    !r.reviewed && "bg-brand-soft/30",
                  )}
                >
                  <Td className="align-top">
                    <FeedbackTypeBadge type={r.type} />
                  </Td>
                  <Td className="max-w-[440px] align-top">
                    <p
                      className={cn(
                        "text-ink line-clamp-2 text-[13.5px] [overflow-wrap:anywhere] whitespace-pre-line",
                        !r.reviewed && "font-medium",
                      )}
                    >
                      {r.message}
                    </p>
                  </Td>
                  <Td className="align-top">
                    <Link
                      href={`/members/${r.member.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="group flex items-center gap-2"
                    >
                      <Avatar name={r.member.name} className="size-7 text-[11px]" />
                      <span className="min-w-0">
                        <span className="group-hover:text-brand block truncate text-[13px] font-medium">
                          {r.member.name}
                        </span>
                        <span className="text-muted block truncate text-[12px]" dir="ltr">
                          {r.member.email}
                        </span>
                      </span>
                    </Link>
                  </Td>
                  <Td className="text-muted align-top text-[12.5px] whitespace-nowrap">
                    {from(r) || "—"}
                  </Td>
                  <Td
                    className="align-top text-[13px] whitespace-nowrap"
                    title={format.dateTime(new Date(r.createdAt), {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  >
                    {format.relativeTime(new Date(r.createdAt), now)}
                  </Td>
                  <Td className="align-top" onClick={(e) => e.stopPropagation()}>
                    {r.reviewed ? (
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-success text-[12.5px]">
                          <Check className="me-1 inline size-3.5" aria-hidden />
                          {r.reviewedBy ? t("reviewedBy", { name: r.reviewedBy }) : t("reviewed")}
                        </span>
                        <button
                          type="button"
                          className="text-muted hover:text-ink cursor-pointer"
                          title={t("undo")}
                          aria-label={t("undo")}
                          disabled={review.isPending}
                          onClick={() => mark({ id: r.id, reviewed: false }, t("unmarked"))}
                        >
                          <Undo2 className="size-4" />
                        </button>
                      </div>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={review.isPending}
                        onClick={() => mark({ id: r.id, reviewed: true }, t("marked"))}
                      >
                        <Check className="size-4" aria-hidden />
                        {t("markReviewed")}
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <FeedbackDialog
            item={opened}
            onClose={() => setOpenId(null)}
            onReview={(reviewed) =>
              mark({ id: opened.id, reviewed }, reviewed ? t("marked") : t("unmarked"))
            }
            busy={review.isPending}
          />
          <Pagination
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}
    </Panel>
  );
}

/** One feedback, all of it: the whole message, who sent it, from where, and its review. */
function FeedbackDialog({ item, onClose, onReview, busy }) {
  const t = useTranslations("feedback.app");
  const tc = useTranslations("common");
  const format = useFormatter();
  if (!item) return null;
  const at = (iso) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });
  const row = (label, value, ltr) => (
    <div className="flex justify-between gap-3 py-1.5 text-[13px]">
      <span className="text-muted">{label}</span>
      <span className="text-ink text-end [overflow-wrap:anywhere]" dir={ltr ? "ltr" : undefined}>
        {value || "—"}
      </span>
    </div>
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("dialog.title")}
      description={at(item.createdAt)}
      closeLabel={tc("close")}
      wide
    >
      <div className="flex flex-col gap-4">
        <div>
          <FeedbackTypeBadge type={item.type} />
          <div className="bg-paper/60 border-line mt-2 max-h-[50vh] overflow-y-auto rounded-xl border p-4">
            <p className="text-ink text-[14.5px] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-line">
              {item.message}
            </p>
          </div>
        </div>
        <div className="grid gap-x-6 sm:grid-cols-2">
          <div className="divide-line divide-y">
            <div className="py-1.5">
              <Link href={`/members/${item.member.id}`} className="group flex items-center gap-2">
                <Avatar name={item.member.name} className="size-7 text-[11px]" />
                <span className="min-w-0">
                  <span className="group-hover:text-brand block truncate text-[13px] font-semibold">
                    {item.member.name}
                  </span>
                  <span className="text-muted block truncate text-[12px]" dir="ltr">
                    {item.member.email}
                  </span>
                </span>
              </Link>
            </div>
            {row(t("dialog.received"), at(item.createdAt))}
            {row(
              t("dialog.status"),
              item.reviewed
                ? [item.reviewedBy, item.reviewedAt && at(item.reviewedAt)]
                    .filter(Boolean)
                    .join(" · ") || t("reviewed")
                : t("dialog.notReviewed"),
            )}
          </div>
          <div className="divide-line divide-y">
            {row(
              t("dialog.platform"),
              item.platform === "ios" ? "iOS" : item.platform === "android" ? "Android" : null,
            )}
            {row(t("dialog.appVersion"), item.appVersion, true)}
            {row(t("dialog.phone"), item.deviceModel, true)}
            {row(
              t("dialog.language"),
              item.locale === "ar" ? "العربية" : item.locale === "en" ? "English" : null,
            )}
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("close")}
          </Button>
          {item.reviewed ? (
            <Button variant="secondary" disabled={busy} onClick={() => onReview(false)}>
              <Undo2 className="size-4" aria-hidden />
              {t("undo")}
            </Button>
          ) : (
            <Button disabled={busy} onClick={() => onReview(true)}>
              <Check className="size-4" aria-hidden />
              {t("markReviewed")}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
