"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input, Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { companyShopService } from "@/services/company-shop.service";
import { DriverAvatar, FailedNote, Info, LiveDriver, NoPhotoRequest, PrivatePhoto, ProofNote, StageBadge, Stages, useEventNote, useLiveOrders } from "./order-parts";
import { DeliveryMap } from "./delivery-map";
import { OrderComplaints } from "./complaint-parts";
import { OrderReturns, ReturnsList, ReturnStateBadge } from "./returns-parts";

// A shop's company runs its orders here (Cleany Mart step 4; partner-api/src/modules/shop/orders.ts): new ones to accept
// or reject; accepted ones to mark ready for pickup and give to a driver (one of its team members with a Team app
// sign-in); the driver's steps (picked up, on the way, the photo, delivered, or failed) come from the Team app and show
// here as they happen (the live service), with where the driver is. A failed delivery comes back ready, without a
// driver: give it to one again, or reject it. Delivery 7: its returns (the last tab; ./returns-parts).

// After delivery 8: late, the ones running late (10 minutes past the latest time the customer was given)
const TABS = ["new", "preparing", "ready", "out", "late", "past", "returns"];
const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);
const KEYS = (m) => [["company-shop", "orders"], ["company-shop", "order", m.id]];
/** The company's return calls (partner-api/src/modules/shop/returns.ts) */
const RETURNS_API = {
  list: companyShopService.returns,
  detail: companyShopService.returnDetail,
  file: companyShopService.file,
  accept: companyShopService.acceptReturn,
  reject: companyShopService.rejectReturn,
  candidates: companyShopService.returnCandidates,
  assign: companyShopService.assignReturn,
  refund: companyShopService.refundReturn,
};

export function CompanyShopOrdersView() {
  const t = useTranslations("shop.companyOrders");
  const to = useTranslations("shop.orders");
  const tr = useTranslations("shop.returns");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  // A link may open a tab (the company home: ?tab=ready, ?tab=returns&returns=accepted)
  const params = useSearchParams();
  const [tab, setTab] = useState(() => (TABS.includes(params.get("tab")) ? params.get("tab") : "new"));
  const returns = tab === "returns";
  const [store, setStore] = useState("");
  const [day, setDay] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [open, setOpen] = useState(null);
  // After delivery 8: a notice can link to one order (?order=<id>): its dialog opens until it's closed
  const linked = /^[0-9a-f-]{36}$/i.test(params.get("order") ?? "") ? params.get("order") : null;
  const [closedLinked, setClosedLinked] = useState(null);
  const shown = open ?? (linked !== closedLinked ? linked : null);
  const stores = useQuery({ queryKey: ["company-shop", "stores"], queryFn: companyShopService.myStores });
  const several = (stores.data?.length ?? 0) > 1;
  const query = { tab, store, day, q: q.trim(), page, pageSize };
  const live = useLiveOrders(companyShopService.live, KEYS);
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["company-shop", "orders", query],
    queryFn: () => companyShopService.orders(query),
    placeholderData: keepPreviousData,
    // Live updates refresh it as things happen; without them, every half minute
    refetchInterval: live.connected ? 120_000 : 30_000,
    enabled: !returns,
  });
  // The Returns tab's number: the new ones and the ones to collect
  const returnCounts = useQuery({ queryKey: ["company-shop", "return-counts"], queryFn: () => companyShopService.returns({ tab: "new", pageSize: 1 }), refetchInterval: 60_000 });
  const waitingReturns = returnCounts.data ? returnCounts.data.counts.new + returnCounts.data.counts.accepted : undefined;
  const countOf = (s) => (s === "returns" ? waitingReturns : data?.counts?.[s]);
  const money = (n) => format.number(n, { style: "currency", currency: "QAR" });
  const reset = (fn) => (e) => (fn(e.target.value), setPage(1));

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel>
        <div className="border-line flex flex-col gap-3 border-b px-5 py-3">
          <StatusTabs
            label={to("tabsLabel")}
            value={tab}
            onChange={(s) => (setTab(s), setPage(1))}
            options={TABS.map((s) => ({ value: s, label: `${t(`tabs.${s}`)}${countOf(s) !== undefined ? ` ${countOf(s)}` : ""}` }))}
          />
          <div className="flex flex-wrap gap-2">
            {several && (
              <Select aria-label={to("shop")} value={store} onChange={reset(setStore)} className="w-48">
                <option value="">{to("allShops")}</option>
                {stores.data.map((x) => (
                  <option key={x.key} value={x.key}>
                    {pick(locale, x.nameEn, x.nameAr)}
                  </option>
                ))}
              </Select>
            )}
            {!returns && <Input type="date" aria-label={to("day")} value={day} onChange={reset(setDay)} className="w-44" />}
            <Input type="search" aria-label={tc("searchList")} placeholder={returns ? tr("search") : t("search")} value={q} onChange={reset(setQ)} className="w-64" />
            {!returns && <span className="text-muted ms-auto self-center text-[12px]">{live.connected ? t("liveOn") : t("liveOff")}</span>}
          </div>
        </div>
        {returns ? (
          <ReturnsList side="company" api={RETURNS_API} keyBase="company-shop" store={store} q={q.trim()} initialTab={params.get("returns")} />
        ) : isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={to("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : data.orders.length === 0 ? (
          <StateMessage icon={ShoppingBag} title={t(`empty.${tab}`)} />
        ) : (
          <>
            <Table dense>
              <thead>
                <tr>
                  <Th>{to("order")}</Th>
                  <Th>{to("customer")}</Th>
                  <Th>{to("delivery")}</Th>
                  <Th className="text-end">{to("total")}</Th>
                  <Th>{t("driver")}</Th>
                  <Th>{to("status")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id} className="hover:bg-paper/60 cursor-pointer" onClick={() => setOpen(o.id)}>
                    <Td>
                      <button type="button" className="text-brand-strong font-medium hover:underline" onClick={(e) => (e.stopPropagation(), setOpen(o.id))}>
                        {o.ref}
                      </button>
                      <p className="text-muted text-[12px]">
                        {several && `${pick(locale, o.store.nameEn, o.store.nameAr)} · `}
                        {to("items", { count: o.itemCount })}
                        {o.branch && ` · ${pick(locale, o.branch.nameEn, o.branch.nameAr)}`}
                      </p>
                    </Td>
                    <Td>
                      <p className="text-ink">{o.customer.name}</p>
                      <p className="text-muted text-[12px]" dir="ltr">
                        {o.customer.phone}
                      </p>
                    </Td>
                    <Td>
                      <p className="text-ink">{o.delivery.label[locale] ?? o.delivery.label.en}</p>
                      <p className="text-muted text-[12px]">
                        {o.delivery.type === "visit" ? to("withVisit", { ref: o.delivery.visit?.ref ?? "" }) : to(`types.${o.delivery.type}`)}
                        {o.area && ` · ${pick(locale, o.area.nameEn, o.area.nameAr)}`}
                      </p>
                    </Td>
                    <Td className="text-end tabular-nums">{money(o.total)}</Td>
                    <Td>{o.driver ? pick(locale, o.driver.name, o.driver.nameAr) : <span className="text-muted">{o.delivery.type === "visit" ? t("visitTeam") : t("noDriver")}</span>}</Td>
                    <Td>
                      <StageBadge stage={o.stage} />
                      {o.late && <p className="text-danger mt-0.5 text-[12px] font-medium">{t("lateBy", { minutes: o.late.minutes })}</p>}
                      {o.noPhoto === "pending" && <p className="text-warning mt-0.5 text-[12px] font-medium">{t("noPhotoWaiting")}</p>}
                      {o.complaint && o.complaint !== "resolved" && <p className="text-danger mt-0.5 text-[12px] font-medium">{t("complaintOpen")}</p>}
                      {o.failed && o.stage !== "failed" && <p className="text-danger mt-0.5 text-[12px]">{t("failedBefore", { count: o.failed.count })}</p>}
                      {o.returns?.state !== "none" && (
                        <div className="mt-1">
                          <ReturnStateBadge state={o.returns?.state} />
                        </div>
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
      {shown && <OrderDialog id={shown} onClose={() => (setOpen(null), setClosedLinked(linked))} live={live} />}
    </>
  );
}

function OrderDialog({ id, onClose, live }) {
  const t = useTranslations("shop.companyOrders");
  const to = useTranslations("shop.orders");
  const tr = useTranslations("shop.returns");
  const tn = useTranslations("shop.noPhoto");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const noteOf = useEventNote();
  const { data: o, isPending, isError, error } = useQuery({ queryKey: ["company-shop", "order", id], queryFn: () => companyShopService.order(id) });
  const candidates = useQuery({ queryKey: ["company-shop", "candidates", id], queryFn: () => companyShopService.candidates(id), enabled: Boolean(o?.can.assign) });
  const [staffId, setStaffId] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const after = (fresh, message) => {
    queryClient.setQueryData(["company-shop", "order", id], fresh);
    queryClient.invalidateQueries({ queryKey: ["company-shop", "orders"] });
    toast.success(message);
  };
  const onError = (err) => toast.error(errorMessage(err));
  const accept = useMutation({ mutationFn: () => companyShopService.accept(id), onSuccess: (fresh) => after(fresh, t("acceptedDone")), onError });
  const ready = useMutation({ mutationFn: () => companyShopService.ready(id), onSuccess: (fresh) => after(fresh, t("readyDone")), onError });
  const assign = useMutation({
    mutationFn: () => companyShopService.assign({ id, staffId }),
    onSuccess: (fresh) => (after(fresh, t("assignedDone")), setStaffId(""), queryClient.invalidateQueries({ queryKey: ["company-shop", "candidates", id] })),
    onError,
  });
  const reject = useMutation({
    mutationFn: () => companyShopService.reject({ id, reason: reason.trim() }),
    onSuccess: (fresh) => (after(fresh, t("rejectedDone")), setRejecting(false)),
    onError,
  });
  const collect = useMutation({ mutationFn: () => companyShopService.collect({ id, method: "cash" }), onSuccess: (fresh) => after(fresh, t("collectedDone")), onError });
  // After delivery 8: its driver's request to deliver without the photo
  const noPhoto = useMutation({
    mutationFn: (v) => companyShopService.noPhoto({ id, ...v }),
    onSuccess: (fresh, v) => after(fresh, tn(v.decision === "approve" ? "approvedDone" : "refusedDone")),
    onError,
  });
  const money = (n) => format.number(n, { style: "currency", currency: "QAR" });
  const when = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const busy = accept.isPending || ready.isPending || assign.isPending || reject.isPending || collect.isPending;

  return (
    <Dialog open onClose={onClose} title={o ? to("orderTitle", { ref: o.ref }) : to("order")} closeLabel={tc("close")} wide>
      {isPending ? (
        <div className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={to("loadFailed")} description={errorMessage(error)} />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <StageBadge stage={o.stage} />
            <span className="text-muted text-[13px]">{to("placedAt", { when: when(o.createdAt) })}</span>
            {o.branch && <Badge tone="brand">{t("fromBranch", { name: pick(locale, o.branch.nameEn, o.branch.nameAr) })}</Badge>}
            {o.orderFee !== null && <Badge>{to("orderFee", { amount: money(o.orderFee) })}</Badge>}
          </div>
          <Stages stages={o.stages} />
          <FailedNote failed={o.stage === "failed" ? o.failed : null} />
          <NoPhotoRequest
            request={o.photoException}
            delivered={o.status === "delivered"}
            onDecide={o.can.decideNoPhoto ? (v) => noPhoto.mutate(v) : undefined}
            deciding={noPhoto.isPending ? noPhoto.variables?.decision : null}
          />
          <LiveDriver live={live.positions[o.id] ?? o.live} connected={live.connected} />
          {/* 25 November 2026: the branch, the customer and the driver on a map (Google Maps, when set up) */}
          <DeliveryMap branch={o.branch} address={o.address} driver={live.positions[o.id] ?? o.live} />

          <div className="grid gap-4 md:grid-cols-3">
            <Info title={to("customer")}>
              <p className="text-ink">{o.customer.name}</p>
              <p dir="ltr" className="text-start">
                {o.customer.phone}
              </p>
              {o.customer.email && <p>{o.customer.email}</p>}
            </Info>
            <Info title={to("delivery")}>
              <p className="text-ink">{o.delivery.label[locale] ?? o.delivery.label.en}</p>
              <p>{o.delivery.type === "visit" ? to("withVisit", { ref: o.delivery.visit?.ref ?? "" }) : to(`types.${o.delivery.type}`)}</p>
              <p>{[o.address.area && pick(locale, o.address.area.nameEn, o.address.area.nameAr), o.address.zone && to("zone", { n: o.address.zone }), o.address.street, o.address.building, o.address.unit].filter(Boolean).join(", ")}</p>
              {o.address.notes && <p>{o.address.notes}</p>}
              {(o.address.mapLink || (typeof o.address.lat === "number" && typeof o.address.lng === "number")) && (
                <a href={o.address.mapLink || `https://www.google.com/maps?q=${o.address.lat},${o.address.lng}`} target="_blank" rel="noreferrer" className="text-brand-strong hover:underline">
                  {to("map")}
                </a>
              )}
            </Info>
            <Info title={to("payment")}>
              <p className="text-ink">{to(`payMethods.${o.payment.method}`)}</p>
              <p>{to(`payStatus.${o.payment.status}`)}</p>
              {/* Mart delivery 8: paid by card: its reference, what went back to the card */}
              {o.card?.ref && (
                <p className="text-muted text-[12px]" dir="ltr">
                  {to("cardRef", { ref: o.card.ref })}
                </p>
              )}
              {o.card?.refunded > 0 && <p className="text-[12px]">{to("cardRefunded", { amount: money(o.card.refunded) })}</p>}
              {o.card?.refunds.some((r) => r.status !== "done") && <p className="text-warning text-[12px]">{to("cardRefunding")}</p>}
              {o.driver && (
                <p className="flex items-center gap-2">
                  {/* After delivery 8: the driver's photo */}
                  <DriverAvatar photo={o.driver.photo} name={pick(locale, o.driver.name, o.driver.nameAr)} load={companyShopService.file} size="size-8" />
                  <span>
                    {t("driver")}: {pick(locale, o.driver.name, o.driver.nameAr)}
                    {o.driver.phone && (
                      <>
                        {" · "}
                        <span dir="ltr" className="whitespace-nowrap">
                          {o.driver.phone}
                        </span>
                      </>
                    )}
                  </span>
                </p>
              )}
            </Info>
          </div>

          <Table dense>
            <thead>
              <tr>
                <Th>{to("product")}</Th>
                <Th className="text-end">{to("qty")}</Th>
                <Th className="text-end">{to("price")}</Th>
                <Th className="text-end">{to("total")}</Th>
              </tr>
            </thead>
            <tbody>
              {o.items.map((i) => (
                <tr key={i.productId}>
                  <Td>
                    {pick(locale, i.nameEn, i.nameAr)} <span className="text-muted text-[12px]">{pick(locale, i.sizeEn, i.sizeAr)}</span>
                    {i.offer && <span className="text-muted block text-[12px]">{pick(locale, i.offer.text.en, i.offer.text.ar)}</span>}
                  </Td>
                  <Td className="text-end tabular-nums">
                    {i.qty}
                    {i.free > 0 && <span className="text-success block text-[12px]">{to("freeUnits", { count: i.free })}</span>}
                  </Td>
                  <Td className="text-end tabular-nums">{money(i.price)}</Td>
                  <Td className="text-end tabular-nums">{money(i.total)}</Td>
                </tr>
              ))}
              <tr>
                <Td colSpan={3} className="text-muted text-end">
                  {to("deliveryFee")}
                </Td>
                <Td className="text-end tabular-nums">{o.fee ? money(o.fee) : to("free")}</Td>
              </tr>
              <tr>
                <Td colSpan={3} className="text-ink text-end font-semibold">
                  {to("total")}
                </Td>
                <Td className="text-ink text-end font-semibold tabular-nums">{money(o.total)}</Td>
              </tr>
            </tbody>
          </Table>
          {o.notes && <p className="text-muted text-[13px]">{to("customerNote", { note: o.notes })}</p>}
          <OrderReturns returns={o.returns} />
          <OrderComplaints complaints={o.complaints} load={companyShopService.file} />

          {o.deliveryPhotos?.length > 0 && (
            <div>
              <h3 className="text-ink mb-2 text-[13px] font-semibold">{to("deliveryPhotos")}</h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {o.deliveryPhotos.map((f, i) => (
                  <PrivatePhoto key={f.id} file={f} label={to("deliveryPhoto", { n: i + 1 })} load={companyShopService.file} />
                ))}
              </div>
              <ProofNote proof={o.proof} />
            </div>
          )}

          {(o.can.accept || o.can.ready || o.can.assign || o.can.reject || o.can.collect) && !rejecting && (
            <div className="border-line bg-paper/50 flex flex-wrap items-end gap-3 rounded-xl border p-3">
              {o.can.accept && (
                <Button loading={accept.isPending} disabled={busy} onClick={() => accept.mutate()}>
                  {t("accept")}
                </Button>
              )}
              {o.can.ready && (
                <Button variant={o.can.accept ? "secondary" : "primary"} loading={ready.isPending} disabled={busy} onClick={() => ready.mutate()}>
                  {t("ready")}
                </Button>
              )}
              {o.can.assign && (
                <>
                  <Field label={o.driver ? t("changeDriver") : t("assign")} htmlFor="co-driver" className="min-w-64">
                    <Select id="co-driver" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                      <option value="">{candidates.isPending ? tc("loading") : t("chooseDriver")}</option>
                      {/* Mart step 5: the shop's drivers come first (available, for this branch), then the rest of the team */}
                      {(candidates.data?.members ?? [])
                        .filter((m) => !m.current)
                        .map((m) => (
                          // Delivery 7: a driver whose licence has expired can't be chosen (greyed out)
                          <option key={m.id} value={m.id} disabled={m.assignable === false}>
                            {pick(locale, m.name, m.nameAr)}
                            {m.driver?.isDriver ? ` · ${t("driverTag")}` : ""}
                            {m.driver?.isDriver && !m.driver.available ? ` · ${t("notAvailable")}` : ""}
                            {m.driver?.isDriver && !m.driver.servesBranch ? ` · ${t("otherBranch")}` : ""}
                            {m.driver?.licence === "expired" ? ` · ${t("licenceExpired")}` : ""}
                            {m.onShift ? ` · ${t("onShift")}` : ""}
                            {m.deliveries ? ` · ${t("deliveries", { count: m.deliveries })}` : ""}
                            {m.appLogin ? "" : ` · ${t("noApp")}`}
                          </option>
                        ))}
                    </Select>
                  </Field>
                  {/* After delivery 8: the chosen driver's photo, to be sure who it goes to */}
                  {(() => {
                    const chosen = (candidates.data?.members ?? []).find((m) => m.id === staffId);
                    return chosen?.driver?.photo ? (
                      <DriverAvatar photo={chosen.driver.photo} name={pick(locale, chosen.name, chosen.nameAr)} load={companyShopService.file} size="size-10" />
                    ) : null;
                  })()}
                  <Button variant="secondary" disabled={!staffId || busy} loading={assign.isPending} onClick={() => assign.mutate()}>
                    {t("give")}
                  </Button>
                </>
              )}
              {o.can.collect && (
                <Button variant="secondary" loading={collect.isPending} disabled={busy} onClick={() => collect.mutate()}>
                  {t("collect")}
                </Button>
              )}
              {o.can.reject && (
                <Button variant="ghost" className="text-danger ms-auto" disabled={busy} onClick={() => setRejecting(true)}>
                  {t("reject")}
                </Button>
              )}
            </div>
          )}
          {rejecting && (
            <form noValidate className="border-danger/40 flex flex-col gap-3 rounded-xl border p-3" onSubmit={(e) => (e.preventDefault(), reason.trim() && reject.mutate())}>
              <Field label={t("rejectReason")} htmlFor="co-reason" hint={o.payment.status === "paid" ? to("refundHint") : t("rejectHint")}>
                <textarea id="co-reason" rows={2} maxLength={500} className={cn(controlClass, "h-auto py-2")} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setRejecting(false)}>
                  {tc("cancel")}
                </Button>
                <Button type="submit" variant="danger" disabled={!reason.trim()} loading={reject.isPending}>
                  {t("reject")}
                </Button>
              </div>
            </form>
          )}

          <div>
            <h3 className="text-ink mb-2 text-[13px] font-semibold">{to("timeline")}</h3>
            <ol className="flex flex-col gap-1.5 text-[13px]">
              {o.events.map((e) => (
                <li key={e.id} className="flex gap-3">
                  <span className="text-muted w-28 shrink-0 tabular-nums">{when(e.at)}</span>
                  <span className="text-ink">
                    {e.kind === "status"
                      ? to(`statuses.${e.status}`)
                      : e.kind === "payment"
                        ? to(`payStatus.${e.status}`)
                        : e.kind === "return" && tr.has(`steps.${e.status}`)
                          ? tr(`steps.${e.status}`)
                          : e.kind === "no_photo" && tn.has(`steps.${e.status}`)
                            ? tn(`steps.${e.status}`)
                            : to(`eventKinds.${e.kind}`)}
                    {e.by.name ? <span className="text-muted"> · {e.by.name}</span> : e.by.type !== "admin" ? <span className="text-muted"> · {to(`actors.${e.by.type}`)}</span> : null}
                    {noteOf(e) && <span className="text-muted block">{noteOf(e)}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Dialog>
  );
}
