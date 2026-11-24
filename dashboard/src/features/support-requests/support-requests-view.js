"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Camera, LifeBuoy, Lock, Phone } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { controlClass, Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { pick } from "@/features/orders/orders-view";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { supportRequestsService } from "@/services/support-requests.service";

// Operations -> Support requests: what customers send from the app's Help → Requests. The list (open first by
// default, the latest activity first, "waiting" when the customer wrote last) and one request: its photos, the
// conversation, a reply (the customer is told) or an internal note, and its status.

const STATUSES = ["open", "in_review", "resolved", "all"];
const TYPES = ["booking", "team", "late", "quality", "damage", "payment", "shop_order", "app", "account", "other"];
const RESOLUTIONS = ["reclean", "refund", "partial_refund", "credit", "explained", "no_action", "other"];
const TONE = { open: "warning", in_review: "brand", resolved: "success" };

function useWhen() {
  const format = useFormatter();
  return (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function SupportRequestsView() {
  const t = useTranslations("supportRequests");
  const tc = useTranslations("common");
  const when = useWhen();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [status, setStatus] = useState("open");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search, 300);
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("support-requests", 20);
  const query = { status, type: type || undefined, q: q || undefined, page, pageSize };
  const { data, isPending, isError, error, isFetching, refetch } = useQuery({ queryKey: ["support-requests", query], queryFn: () => supportRequestsService.list(query), placeholderData: keepPreviousData, refetchInterval: 60_000 });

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
            options={STATUSES.map((v) => ({ value: v, label: `${t(`status.${v}`)}${data?.counts?.[v] !== undefined ? ` ${data.counts[v]}` : ""}` }))}
          />
          <div className="flex flex-wrap items-center gap-2">
            {isFetching && !isPending && <Spinner />}
            <Select
              aria-label={t("type")}
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                resetPage();
              }}
              className="w-44"
            >
              <option value="">{t("allTypes")}</option>
              {TYPES.map((k) => (
                <option key={k} value={k}>
                  {t(`types.${k}`)}
                </option>
              ))}
            </Select>
            <Input
              type="search"
              aria-label={t("search")}
              placeholder={t("searchHint")}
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
          <StateMessage icon={LifeBuoy} title={status === "open" && !type && !q ? t("nothingOpen") : t("empty")} />
        ) : (
          <>
            <Table dense className="min-w-[900px]">
              <thead>
                <tr>
                  <Th>{t("columns.request")}</Th>
                  <Th>{t("columns.customer")}</Th>
                  <Th>{t("columns.about")}</Th>
                  <Th>{t("columns.activity")}</Th>
                  <Th>{t("columns.status")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id} onClick={() => router.push(`/support-requests/${r.id}`)} className="hover:bg-paper/50 cursor-pointer">
                    <Td className="max-w-96">
                      <span className="text-ink font-semibold">{r.ref}</span>
                      <span className="text-muted ms-2 text-[12px]">{t(`types.${r.type}`)}</span>
                      {r.photos > 0 && (
                        <span className="text-muted ms-2 inline-flex items-center gap-1 text-[12px]">
                          <Camera className="size-3.5" aria-hidden />
                          {r.photos}
                        </span>
                      )}
                      <span className="text-muted block truncate text-[12.5px]" dir="auto">
                        {r.description}
                      </span>
                    </Td>
                    <Td>
                      <span className="text-ink">{r.customer.name}</span>
                      <span className="text-muted block text-[12px]" dir="ltr">
                        {r.customer.callBack || r.customer.phone || r.customer.email}
                      </span>
                    </Td>
                    <Td>{r.booking ? <bdi>{r.booking.ref}</bdi> : r.shopOrder ? <bdi>{r.shopOrder.ref}</bdi> : "—"}</Td>
                    <Td className="whitespace-nowrap">{when(r.lastActivityAt)}</Td>
                    <Td>
                      <Badge tone={TONE[r.status]} dot>
                        {t(`status.${r.status}`)}
                      </Badge>
                      {r.waiting && <span className="text-warning block text-[12px] font-medium">{t("waiting")}</span>}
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

/** A private photo: fetched with the team's sign-in, shown from an object URL */
function Photo({ url, label }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let alive = true;
    let objectUrl = null;
    supportRequestsService
      .photo(url)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (alive) setSrc(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);
  return src ? (
    <a href={src} target="_blank" rel="noreferrer" className="border-line block overflow-hidden rounded-xl border">
      {/* eslint-disable-next-line @next/next/no-img-element -- a private photo from an object URL */}
      <img src={src} alt={label} className="h-32 w-full object-cover" />
    </a>
  ) : (
    <div className="bg-paper grid h-32 place-items-center rounded-xl">
      <Spinner />
    </div>
  );
}

export function SupportRequestPage({ id }) {
  const t = useTranslations("supportRequests");
  const tc = useTranslations("common");
  const locale = useLocale();
  const when = useWhen();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const { data: r, isPending, isError, error, refetch } = useQuery({ queryKey: ["support-request", id], queryFn: () => supportRequestsService.get(id), refetchInterval: 60_000 });
  const act = useMutation({
    mutationFn: supportRequestsService.act,
    onSuccess: (fresh, vars) => {
      queryClient.setQueryData(["support-request", id], fresh);
      queryClient.invalidateQueries({ queryKey: ["support-requests"] });
      toast.success(vars.body ? t(vars.internal ? "noteSaved" : "replySent") : vars.status ? t("statusSaved") : t("resolutionSaved"));
      setText("");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const send = (status) => act.mutate({ id, body: text.trim() || undefined, internal, status });

  if (isPending)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={tc("loading")} />
      </div>
    );
  if (isError)
    return (
      <>
        <Breadcrumbs items={[{ label: t("title"), href: "/support-requests" }, { label: t("request") }]} label={tc("breadcrumb")} />
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      </>
    );

  return (
    <>
      <Breadcrumbs items={[{ label: t("title"), href: "/support-requests" }, { label: r.ref }]} label={tc("breadcrumb")} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="text-ink text-xl font-semibold">
          {r.ref}
          <span className="text-muted ms-2 text-base font-normal">{t(`types.${r.type}`)}</span>
        </h1>
        <Badge tone={TONE[r.status]} dot>
          {t(`status.${r.status}`)}
        </Badge>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel className="p-5">
            <p className="text-muted text-[12px]">{t("sent", { when: when(r.createdAt) })}</p>
            <p className="text-ink mt-1 text-[14px] whitespace-pre-line" dir="auto">
              {r.description}
            </p>
            {r.photos.length > 0 && (
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {r.photos.map((p, i) => (
                  <Photo key={p.id} url={p.url} label={t("photo", { n: i + 1 })} />
                ))}
              </div>
            )}
          </Panel>

          <Panel className="p-5">
            <h2 className="text-ink mb-3 text-[15px] font-semibold">{t("conversation")}</h2>
            {r.events.length === 0 ? (
              <p className="text-muted text-[13px]">{t("noReplyYet")}</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {r.events.map((e) =>
                  e.kind === "status" ? (
                    <li key={e.id} className="text-muted text-center text-[12px]">
                      {t("statusChanged", { status: t(`status.${e.status}`), who: e.from === "customer" ? t("customer") : e.by || t("team"), when: when(e.createdAt) })}
                    </li>
                  ) : (
                    <li
                      key={e.id}
                      className={cn(
                        "max-w-[85%] rounded-2xl px-3.5 py-2.5",
                        e.from === "customer" ? "bg-paper self-start" : e.kind === "note" ? "border-warning/40 bg-warning/10 self-end border border-dashed" : "bg-brand/10 self-end",
                      )}
                    >
                      <p className="text-muted mb-0.5 flex items-center gap-1 text-[11.5px] font-semibold">
                        {e.kind === "note" && <Lock className="size-3" aria-hidden />}
                        {e.from === "customer" ? r.customer.name : e.by || t("team")}
                        {e.kind === "note" && ` · ${t("internal")}`} · {when(e.createdAt)}
                      </p>
                      {e.body && (
                        <p className="text-ink text-[13.5px] whitespace-pre-line" dir="auto">
                          {e.body}
                        </p>
                      )}
                      {e.photos?.length > 0 && (
                        <div className="mt-2 grid w-64 max-w-full grid-cols-2 gap-2">
                          {e.photos.map((p, i) => (
                            <Photo key={p.id} url={p.url} label={t("photo", { n: i + 1 })} />
                          ))}
                        </div>
                      )}
                    </li>
                  ),
                )}
              </ol>
            )}

            <div className="border-line mt-4 border-t pt-4">
              <textarea
                rows={3}
                maxLength={2000}
                aria-label={t("message")}
                placeholder={internal ? t("notePlaceholder") : t("replyPlaceholder")}
                className={cn(controlClass, "h-auto min-h-20 py-2", internal && "border-warning/50 bg-warning/5")}
                value={text}
                onChange={(e) => setText(e.target.value)}
                dir="auto"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="text-ink me-auto flex cursor-pointer items-center gap-2 text-[13px]">
                  <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                  {t("internalNote")}
                </label>
                {!internal && r.status !== "resolved" && (
                  <Button variant="secondary" disabled={!text.trim()} loading={act.isPending && act.variables?.status === "resolved"} onClick={() => send("resolved")}>
                    {t("replyAndResolve")}
                  </Button>
                )}
                <Button disabled={!text.trim()} loading={act.isPending && !act.variables?.status} onClick={() => send(undefined)}>
                  {internal ? t("saveNote") : t("sendReply")}
                </Button>
              </div>
            </div>
          </Panel>
        </div>

        <aside className="flex flex-col gap-4">
          <Panel className="p-5">
            <p className="text-muted text-[12px] font-semibold tracking-[0.14em] uppercase">{t("customer")}</p>
            <Link href={`/members/${r.customer.id}`} className="text-brand mt-1 block font-semibold hover:underline">
              {r.customer.name}
            </Link>
            {r.customer.callBack && (
              <a href={`tel:${r.customer.callBack}`} className="text-ink mt-1 inline-flex items-center gap-2 text-[13.5px]" dir="ltr">
                <Phone className="size-4" aria-hidden />
                {r.customer.callBack}
              </a>
            )}
            {r.customer.email && <p className="text-muted text-[13px]">{r.customer.email}</p>}
            {r.booking && (
              <div className="mt-3">
                <p className="text-muted text-[12px] font-medium">{t("about")}</p>
                <Link href={`/bookings/${r.booking.id}`} className="text-brand text-[13.5px] font-semibold hover:underline">
                  <bdi>{r.booking.ref}</bdi>
                </Link>
                {r.company && <span className="text-muted ms-2 text-[13px]">{pick(locale, r.company.nameEn, r.company.nameAr)}</span>}
              </div>
            )}
            {/* Cleany Mart, after delivery 8: a complaint about a shop order (its shop's company reads it, without the internal notes) */}
            {r.shopOrder && (
              <div className="mt-3">
                <p className="text-muted text-[12px] font-medium">{t("about")}</p>
                <p className="text-ink text-[13.5px] font-semibold">
                  <bdi>{r.shopOrder.ref}</bdi>
                  <span className="text-muted ms-2 font-normal">{pick(locale, r.shopOrder.store.nameEn, r.shopOrder.store.nameAr)}</span>
                </p>
                <p className="text-muted text-[12px]">{t("shopSees")}</p>
              </div>
            )}
          </Panel>
          <Panel className="p-5">
            <p className="text-muted mb-2 text-[12px] font-semibold tracking-[0.14em] uppercase">{t("statusLabel")}</p>
            <div className="flex flex-col gap-2">
              {["open", "in_review", "resolved"].map((s) => (
                <Button key={s} variant={r.status === s ? "primary" : "secondary"} disabled={r.status === s} loading={act.isPending && act.variables?.status === s && !act.variables?.body} onClick={() => act.mutate({ id, status: s })}>
                  {t(`setStatus.${s}`)}
                </Button>
              ))}
            </div>
            <p className="text-muted mt-2 text-[12px]">{t("statusHint")}</p>
            <label htmlFor="sr-resolution" className="text-muted mt-4 mb-1 block text-[12px] font-semibold tracking-[0.14em] uppercase">
              {t("resolution")}
            </label>
            <Select
              id="sr-resolution"
              value={r.resolution ?? ""}
              disabled={act.isPending}
              onChange={(e) => act.mutate({ id, resolution: e.target.value || null })}
            >
              <option value="">{t("noResolution")}</option>
              {RESOLUTIONS.map((k) => (
                <option key={k} value={k}>
                  {t(`resolutions.${k}`)}
                </option>
              ))}
            </Select>
            <p className="text-muted mt-1 text-[12px]">{t("resolutionHint")}</p>
          </Panel>
        </aside>
      </div>
    </>
  );
}
