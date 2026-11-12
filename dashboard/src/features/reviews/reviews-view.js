"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Eye, EyeOff, MessageSquareReply, Star } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FilterPanel, FiltersButton, useFilters } from "@/components/ui/filter-panel";
import { controlClass, Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { pick } from "@/features/orders/orders-view";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { bookingsService } from "@/services/bookings.service";
import { companyReviewsService, reviewsService } from "@/services/reviews.service";

// Customers' reviews of their visits: Cleany's team moderates every company's (Customers -> Reviews: a comment
// with a link waits, any review can be hidden or published again); a company reads its own and replies
// (its Reviews page). Customers see the reply under the review.

export function Stars({ value, size = "size-4" }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={cn(size, i <= value ? "fill-[#d9a441] text-[#d9a441]" : "text-ink/15")} aria-hidden />
      ))}
    </span>
  );
}

const STATUS_TONE = { published: "success", pending_moderation: "warning", hidden: "neutral" };

function useDate() {
  const format = useFormatter();
  return (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", year: "numeric" });
}

/** One review as a card: stars, who and when, the comment and tags, the reply; `actions` underneath */
function ReviewCard({ r, head, actions, children }) {
  const t = useTranslations("customerReviews");
  const date = useDate();
  return (
    <li className="border-line flex flex-col gap-2 border-b px-5 py-4 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars value={r.rating} />
        <span className="text-ink text-[13.5px] font-semibold">{r.customer || t("customer")}</span>
        <span className="text-muted text-[12.5px]">
          {date(r.createdAt)} ·{" "}
          {r.booking && (
            <bdi>
              {r.booking.ref}
            </bdi>
          )}
        </span>
        {head}
        {r.status !== "published" && <Badge tone={STATUS_TONE[r.status]}>{t(`status.${r.status}`)}</Badge>}
      </div>
      {r.comment && (
        <p className="text-ink/90 text-[13.5px] whitespace-pre-line" dir="auto">
          {r.comment}
        </p>
      )}
      {r.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {r.tags.map((tag) => (
            <span key={tag} className="bg-paper text-muted rounded-full px-2.5 py-0.5 text-[12px]">
              {tag}
            </span>
          ))}
        </div>
      )}
      {children ??
        (r.reply && (
          <div className="bg-paper/70 border-brand/40 rounded-lg border-s-2 px-3 py-2">
            <p className="text-muted text-[12px] font-semibold">{t("companyReply")}</p>
            <p className="text-ink/90 text-[13px] whitespace-pre-line" dir="auto">
              {r.reply}
            </p>
          </div>
        ))}
      {actions}
    </li>
  );
}

// ---------------------------------------------------------------- Cleany's team: every company's, moderated

const TABS = ["all", "pending_moderation", "published", "hidden"];
const NO_FILTERS = { q: "", companyId: "", rating: "" };

export function ReviewsView() {
  const t = useTranslations("customerReviews");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("all");
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("reviews", 20);
  const filters = useFilters(NO_FILTERS, { onChange: resetPage });
  const query = { status, ...filters.applied, page, pageSize };
  const { data, isPending, isError, error, isFetching, refetch } = useQuery({ queryKey: ["reviews", query], queryFn: () => reviewsService.list(query), placeholderData: keepPreviousData });
  const companies = useQuery({ queryKey: ["bookings", "filters"], queryFn: bookingsService.filters, staleTime: 5 * 60_000 });
  const moderate = useMutation({
    mutationFn: reviewsService.moderate,
    onSuccess: (r) => {
      toast.success(t(r.status === "published" ? "published" : "hidden"));
      queryClient.invalidateQueries({ queryKey: ["reviews"] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const f = filters.filters;
  const hasFilters = filters.activeCount > 0;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("statusLabel")}
            value={status}
            onChange={(v) => {
              setStatus(v);
              resetPage();
            }}
            options={TABS.map((v) => ({ value: v, label: `${t(`tabs.${v}`)}${data?.counts?.[v] !== undefined ? ` ${data.counts[v]}` : ""}` }))}
          />
          <div className="flex items-center gap-3">
            {isFetching && !isPending && <Spinner />}
            <FiltersButton open={filters.open} onToggle={filters.toggle} count={filters.activeCount} controls="review-filters" />
          </div>
        </div>
        <FilterPanel id="review-filters" open={filters.open} onClear={filters.clear} canClear={hasFilters}>
          <Field label={t("search")} htmlFor="rv-q">
            <Input id="rv-q" type="search" value={f.q} onChange={filters.set("q")} placeholder={t("searchHint")} />
          </Field>
          <Field label={t("company")} htmlFor="rv-company">
            <Select id="rv-company" value={f.companyId} onChange={filters.set("companyId")}>
              <option value="">{t("any")}</option>
              {(companies.data?.companies ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(locale, c.nameEn, c.nameAr)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("rating")} htmlFor="rv-rating">
            <Select id="rv-rating" value={f.rating} onChange={filters.set("rating")}>
              <option value="">{t("any")}</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={String(n)}>
                  {"★".repeat(n)}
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
          <StateMessage icon={Star} title={status === "pending_moderation" && !hasFilters ? t("nothingWaiting") : hasFilters || status !== "all" ? t("emptyFiltered") : t("empty")} />
        ) : (
          <>
            <ul>
              {data.items.map((r) => (
                <ReviewCard
                  key={r.id}
                  r={r}
                  head={
                    <span className="text-muted text-[12.5px]">
                      · {pick(locale, r.company.nameEn, r.company.nameAr)}
                      {" · "}
                      <Link href={`/bookings/${r.booking.id}`} className="text-brand hover:underline">
                        {t("openBooking")}
                      </Link>
                    </span>
                  }
                  actions={
                    <div className="flex flex-wrap items-center gap-2">
                      {r.status !== "published" && (
                        <Button size="sm" variant={r.status === "pending_moderation" ? "primary" : "secondary"} loading={moderate.isPending && moderate.variables?.id === r.id} onClick={() => moderate.mutate({ id: r.id, status: "published" })}>
                          <Eye className="size-4" aria-hidden />
                          {t("publish")}
                        </Button>
                      )}
                      {r.status !== "hidden" && (
                        <Button size="sm" variant="ghost" loading={moderate.isPending && moderate.variables?.id === r.id} onClick={() => moderate.mutate({ id: r.id, status: "hidden" })}>
                          <EyeOff className="size-4" aria-hidden />
                          {t("hide")}
                        </Button>
                      )}
                      {r.moderatedBy && <span className="text-muted text-[12px]">{t("moderatedBy", { name: r.moderatedBy })}</span>}
                    </div>
                  }
                />
              ))}
            </ul>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- a company: its own, with replies

export function CompanyReviewsView() {
  const t = useTranslations("customerReviews");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useCompanyErrorMessage();
  const queryClient = useQueryClient();
  const [rating, setRating] = useState("");
  const [unanswered, setUnanswered] = useState(false);
  const [editing, setEditing] = useState(null);
  const [text, setText] = useState("");
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("company-reviews", 20);
  const query = { rating: rating || undefined, unanswered: unanswered || undefined, page, pageSize };
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["company-reviews", query], queryFn: () => companyReviewsService.list(query), placeholderData: keepPreviousData });
  const reply = useMutation({
    mutationFn: companyReviewsService.reply,
    onSuccess: (r) => {
      toast.success(t(r.reply ? "replySaved" : "replyRemoved"));
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ["company-reviews"] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const open = (r) => {
    setEditing(r.id);
    setText(r.reply ?? "");
  };

  return (
    <>
      <PageHeader title={t("companyTitle")} description={t("companyDescription")} />
      {isPending ? (
        <div className="grid h-64 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <Panel className="p-5">
            <p className="text-ink text-4xl font-semibold tabular-nums">{data.average === null ? "—" : format.number(data.average, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</p>
            <Stars value={Math.round(data.average ?? 0)} size="size-5" />
            <p className="text-muted mt-1 text-[13px]">{t("basedOn", { count: data.count })}</p>
            <ul className="mt-4 flex flex-col gap-1.5">
              {[5, 4, 3, 2, 1].map((n) => {
                const count = data.spread?.[n] ?? 0;
                return (
                  <li key={n}>
                    <button
                      type="button"
                      onClick={() => {
                        setRating(rating === String(n) ? "" : String(n));
                        resetPage();
                      }}
                      className={cn("flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-[12.5px]", rating === String(n) ? "bg-brand/10" : "hover:bg-paper")}
                    >
                      <span className="text-muted w-6 tabular-nums">{n}★</span>
                      <span className="bg-paper h-2 flex-1 overflow-hidden rounded-full">
                        <span className="block h-full rounded-full bg-[#d9a441]" style={{ width: `${data.count ? (count / data.count) * 100 : 0}%` }} />
                      </span>
                      <span className="text-muted w-7 text-end tabular-nums">{count}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <label className="text-ink mt-4 flex cursor-pointer items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-brand)]"
                checked={unanswered}
                onChange={(e) => {
                  setUnanswered(e.target.checked);
                  resetPage();
                }}
              />
              {t("onlyUnanswered", { count: data.unanswered })}
            </label>
          </Panel>

          <Panel>
            {data.items.length === 0 ? (
              <StateMessage icon={Star} title={rating || unanswered ? t("emptyFiltered") : t("companyEmpty")} description={rating || unanswered ? undefined : t("companyEmptyHint")} />
            ) : (
              <>
                <ul>
                  {data.items.map((r) => (
                    <ReviewCard
                      key={r.id}
                      r={r}
                      actions={
                        editing === r.id ? null : (
                          <div>
                            <Button size="sm" variant={r.reply ? "ghost" : "secondary"} onClick={() => open(r)}>
                              <MessageSquareReply className="size-4" aria-hidden />
                              {t(r.reply ? "editReply" : "reply")}
                            </Button>
                          </div>
                        )
                      }
                    >
                      {editing === r.id ? (
                        <form
                          className="flex flex-col gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            reply.mutate({ id: r.id, reply: text.trim() });
                          }}
                        >
                          <textarea
                            rows={3}
                            maxLength={1000}
                            autoFocus
                            aria-label={t("reply")}
                            placeholder={t("replyHint")}
                            className={cn(controlClass, "h-auto min-h-20 py-2")}
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            dir="auto"
                          />
                          <div className="flex flex-wrap gap-2">
                            <Button type="submit" size="sm" loading={reply.isPending} disabled={!text.trim() && !r.reply}>
                              {text.trim() ? t("saveReply") : t("removeReply")}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                              {tc("cancel")}
                            </Button>
                          </div>
                        </form>
                      ) : undefined}
                    </ReviewCard>
                  ))}
                </ul>
                <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
              </>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
