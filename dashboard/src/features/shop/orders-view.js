"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { Switch } from "@/components/ui/switch";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { shopService } from "@/services/shop.service";
import { FailedNote, Info, LiveDriver, NoPhotoRequest, PrivatePhoto, ProofNote, StageBadge, Stages, useEventNote, useLiveOrders } from "./order-parts";
import { DeliveryMap } from "./delivery-map";
import { OrderReturns, ReturnsList, ReturnStateBadge } from "./returns-parts";

// Cleany Shop -> Shop orders: by delivery day and time, the waiting ones soonest first. Each order moves on one step at
// a time: accepted → packed → out for delivery (with a driver; an order coming with a visit goes with the team; one
// given to a team member in the Team app goes with them) → delivered (paid on delivery: collected). Cancelling puts the
// stock back and refunds an online payment. The customer is told when it's accepted, on its way and delivered. Cleany
// Mart step 4: each order's stage and timeline, a failed delivery, the delivery photo's place and (live service) where
// its driver is; the list and the open order follow the changes as they happen. Delivery 7: every shop's returns (the
// last tab; ./returns-parts), Cleany deciding the ones a customer took to it.

const TABS = ["to_accept", "to_pack", "to_send", "out", "delivered", "cancelled", "all", "returns"];
/** Cleany's return calls (dashboard-api/src/modules/shop/returns.ts) */
const RETURNS_API = { list: shopService.returns, detail: shopService.returnDetail, file: shopService.file, decide: shopService.decideReturn };
const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);

export function ShopOrdersView() {
  const t = useTranslations("shop.orders");
  const tr = useTranslations("shop.returns");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [tab, setTab] = useState("to_accept");
  const [day, setDay] = useState("");
  const [slot, setSlot] = useState("");
  const [store, setStore] = useState("");
  const stores = useQuery({ queryKey: ["shop", "stores"], queryFn: shopService.stores });
  const several = (stores.data?.length ?? 0) > 1;
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [open, setOpen] = useState(null);
  const query = { tab, store, day, slot, q: q.trim(), page, pageSize };
  const live = useLiveOrders(shopService.live, (m) => [["shop", "orders"], ["shop", "order", m.id]]);
  const returns = tab === "returns";
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["shop", "orders", query], queryFn: () => shopService.orders(query), placeholderData: keepPreviousData, refetchInterval: 60_000, enabled: !returns });
  // The Returns tab's number: the ones waiting for Cleany's decision
  const returnCounts = useQuery({ queryKey: ["shop", "return-counts"], queryFn: () => shopService.returns({ tab: "escalated", pageSize: 1 }), refetchInterval: 60_000 });
  const countOf = (s) => (s === "returns" ? returnCounts.data?.counts.escalated : data?.counts?.[s]);
  const money = (n) => format.number(n, { style: "currency", currency: "QAR" });
  const reset = (fn) => (e) => (fn(e.target.value), setPage(1));

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel>
        <div className="border-line flex flex-col gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("tabsLabel")}
            value={tab}
            onChange={(s) => (setTab(s), setPage(1))}
            options={TABS.map((s) => ({ value: s, label: `${t(`tabs.${s}`)}${countOf(s) !== undefined ? ` ${countOf(s)}` : ""}` }))}
          />
          <div className="flex flex-wrap gap-2">
            {several && (
              <Select aria-label={t("shop")} value={store} onChange={reset(setStore)} className="w-48">
                <option value="">{t("allShops")}</option>
                {stores.data.map((x) => (
                  <option key={x.key} value={x.key}>
                    {pick(locale, x.nameEn, x.nameAr)}
                  </option>
                ))}
              </Select>
            )}
            {!returns && (
              <>
                <Input type="date" aria-label={t("day")} value={day} onChange={reset(setDay)} className="w-44" />
                <Select aria-label={t("window")} value={slot} onChange={reset(setSlot)} className="w-48">
                  <option value="">{t("anyWindow")}</option>
                  {["w10", "w14", "w18", "visit"].map((s) => (
                    <option key={s} value={s}>
                      {t(`slots.${s}`)}
                    </option>
                  ))}
                </Select>
              </>
            )}
            <Input type="search" aria-label={tc("searchList")} placeholder={returns ? tr("search") : t("search")} value={q} onChange={reset(setQ)} className="w-64" />
          </div>
        </div>
        {returns ? (
          <ReturnsList side="team" api={RETURNS_API} keyBase="shop" store={store} q={q.trim()} />
        ) : isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : data.items.length === 0 ? (
          <StateMessage icon={ShoppingBag} title={t("empty")} />
        ) : (
          <>
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("order")}</Th>
                  <Th>{t("customer")}</Th>
                  <Th>{t("delivery")}</Th>
                  <Th className="text-end">{t("total")}</Th>
                  <Th>{t("payment")}</Th>
                  <Th>{t("status")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((o) => (
                  <tr key={o.id} className="hover:bg-paper/60 cursor-pointer" onClick={() => setOpen(o.id)}>
                    <Td>
                      <button type="button" className="text-brand-strong font-medium hover:underline" onClick={(e) => (e.stopPropagation(), setOpen(o.id))}>
                        {o.ref}
                      </button>
                      <p className="text-muted text-[12px]">
                        {several && `${pick(locale, o.store.nameEn, o.store.nameAr)} · `}
                        {t("items", { count: o.itemCount })}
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
                        {o.delivery.type === "visit" ? t("withVisit", { ref: o.delivery.visit?.ref ?? "" }) : t(`types.${o.delivery.type}`)}
                        {o.address.area && ` · ${pick(locale, o.address.area.nameEn, o.address.area.nameAr)}`}
                      </p>
                    </Td>
                    <Td className="text-end tabular-nums">{money(o.total)}</Td>
                    <Td>
                      <p className="text-ink">{t(`payMethods.${o.payment.method}`)}</p>
                      <p className="text-muted text-[12px]">{t(`payStatus.${o.payment.status}`)}</p>
                    </Td>
                    <Td>
                      <StageBadge stage={o.stage} />
                      {o.late && <p className="text-danger mt-1 text-[12px] font-medium">{t("lateBy", { minutes: o.late.minutes })}</p>}
                      {o.noPhoto === "pending" && <p className="text-warning mt-1 text-[12px] font-medium">{t("noPhotoWaiting")}</p>}
                      {o.returnState && o.returnState !== "none" && (
                        <div className="mt-1">
                          <ReturnStateBadge state={o.returnState} />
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
      {open && <OrderDialog id={open} onClose={() => setOpen(null)} live={live} />}
    </>
  );
}

function OrderDialog({ id, onClose, live }) {
  const t = useTranslations("shop.orders");
  const tr = useTranslations("shop.returns");
  const tn = useTranslations("shop.noPhoto");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const noteOf = useEventNote();
  const { data: o, isPending, isError, error } = useQuery({ queryKey: ["shop", "order", id], queryFn: () => shopService.order(id) });
  // Sending it out needs a driver, unless it goes with a visit's team or with its team member (given in the Team app)
  const needsDriver = o?.next === "out_for_delivery" && o?.delivery.type !== "visit" && !o?.staff;
  const drivers = useQuery({ queryKey: ["shop", "drivers"], queryFn: shopService.drivers, enabled: needsDriver });
  const [driverId, setDriverId] = useState("");
  const [collected, setCollected] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const after = (fresh, message) => {
    queryClient.setQueryData(["shop", "order", id], fresh);
    queryClient.invalidateQueries({ queryKey: ["shop", "orders"] });
    toast.success(message);
  };
  const step = useMutation({
    mutationFn: () => shopService.step({ id, status: o.next, driverId: needsDriver ? driverId : undefined, collected }),
    onSuccess: (fresh) => after(fresh, t(`done.${fresh.status}`)),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const cancel = useMutation({
    mutationFn: () => shopService.cancel({ id, reason: reason.trim() }),
    onSuccess: (fresh) => (after(fresh, t("cancelled")), setCancelling(false)),
    onError: (err) => toast.error(errorMessage(err)),
  });
  // After delivery 8: a driver's request to deliver without the photo (Cleany's team decides it as the shop can)
  const noPhoto = useMutation({
    mutationFn: (v) => shopService.noPhoto({ id, ...v }),
    onSuccess: (fresh, v) => after(fresh, tn(v.decision === "approve" ? "approvedDone" : "refusedDone")),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const money = (n) => format.number(n, { style: "currency", currency: "QAR" });
  const when = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

  return (
    <Dialog open onClose={onClose} title={o ? t("orderTitle", { ref: o.ref }) : t("order")} closeLabel={tc("close")} wide>
      {isPending ? (
        <div className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <StageBadge stage={o.stage} />
            <span className="text-muted text-[13px]">{t("placedAt", { when: when(o.createdAt) })}</span>
            {o.store.key !== "cleany" && (
              <Badge tone="brand">
                {t("fromShop", { name: pick(locale, o.store.nameEn, o.store.nameAr) })}
                {o.orderFee !== null && ` · ${t("orderFee", { amount: format.number(o.orderFee, { style: "currency", currency: "QAR" }) })}`}
              </Badge>
            )}
          </div>

          <Stages stages={o.stages} />
          <FailedNote failed={o.failed} hint={false} />
          <NoPhotoRequest
            request={o.photoException}
            delivered={o.status === "delivered"}
            onDecide={o.canDecideNoPhoto ? (v) => noPhoto.mutate(v) : undefined}
            deciding={noPhoto.isPending ? noPhoto.variables?.decision : null}
          />
          <LiveDriver live={live.positions[o.id] ?? o.live} connected={live.connected} />
          {/* 25 November 2026: the branch, the customer and the driver on a map (Google Maps, when set up) */}
          <DeliveryMap branch={o.branch} address={o.address} driver={live.positions[o.id] ?? o.live} />

          <div className="grid gap-4 md:grid-cols-3">
            <Info title={t("customer")}>
              <p className="text-ink">{o.customer.name}</p>
              <p dir="ltr" className="text-start">
                {o.contactPhone || o.customer.phone}
              </p>
              {o.customer.email && <p>{o.customer.email}</p>}
            </Info>
            <Info title={t("delivery")}>
              <p className="text-ink">{o.delivery.label[locale] ?? o.delivery.label.en}</p>
              <p>{o.delivery.type === "visit" ? t("withVisit", { ref: o.delivery.visit?.ref ?? "" }) : t(`types.${o.delivery.type}`)}</p>
              <p>{[o.address.area && pick(locale, o.address.area.nameEn, o.address.area.nameAr), o.address.zone && t("zone", { n: o.address.zone }), o.address.street, o.address.building, o.address.unit].filter(Boolean).join(", ")}</p>
              {o.address.notes && <p>{o.address.notes}</p>}
              {o.address.mapLink && (
                <a href={o.address.mapLink} target="_blank" rel="noreferrer" className="text-brand-strong hover:underline">
                  {t("map")}
                </a>
              )}
            </Info>
            <Info title={t("payment")}>
              <p className="text-ink">{t(`payMethods.${o.payment.method}`)}</p>
              <p>{t(`payStatus.${o.payment.status}`)}</p>
              {/* Mart delivery 8: paid by card: its reference, what went back to the card */}
              {o.card?.ref && (
                <p className="text-muted text-[12px]" dir="ltr">
                  {t("cardRef", { ref: o.card.ref })}
                </p>
              )}
              {o.card?.refunded > 0 && <p className="text-[12px]">{t("cardRefunded", { amount: money(o.card.refunded) })}</p>}
              {o.card?.refunds.some((r) => r.status !== "done") && <p className="text-warning text-[12px]">{t("cardRefunding")}</p>}
              {o.driver && (
                <p>
                  {t("driver")}: {o.driver.name} · <span dir="ltr">{o.driver.phone}</span>
                  {o.driver.plate && ` · ${o.driver.plate}`}
                </p>
              )}
              {o.staff && !o.driver && (
                <p>
                  {t("driver")}: {pick(locale, o.staff.name, o.staff.nameAr)}
                  {o.staff.phone && (
                    <>
                      {" · "}
                      <span dir="ltr" className="whitespace-nowrap">
                        {o.staff.phone}
                      </span>
                    </>
                  )}{" "}
                  ({t("teamApp")})
                </p>
              )}
            </Info>
          </div>

          <Table dense>
            <thead>
              <tr>
                <Th>{t("product")}</Th>
                <Th className="text-end">{t("qty")}</Th>
                <Th className="text-end">{t("price")}</Th>
                <Th className="text-end">{t("total")}</Th>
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
                    {i.free > 0 && <span className="text-success block text-[12px]">{t("freeUnits", { count: i.free })}</span>}
                  </Td>
                  <Td className="text-end tabular-nums">{money(i.price)}</Td>
                  <Td className="text-end tabular-nums">{money(i.total)}</Td>
                </tr>
              ))}
              <tr>
                <Td colSpan={3} className="text-muted text-end">
                  {t("deliveryFee")}
                </Td>
                <Td className="text-end tabular-nums">{o.fee ? money(o.fee) : t("free")}</Td>
              </tr>
              <tr>
                <Td colSpan={3} className="text-ink text-end font-semibold">
                  {t("total")}
                </Td>
                <Td className="text-ink text-end font-semibold tabular-nums">{money(o.total)}</Td>
              </tr>
            </tbody>
          </Table>
          {o.notes && <p className="text-muted text-[13px]">{t("customerNote", { note: o.notes })}</p>}
          <OrderReturns returns={o.returns} />

          {o.deliveryPhotos?.length > 0 && (
            <div>
              <h3 className="text-ink mb-2 text-[13px] font-semibold">{t("deliveryPhotos")}</h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {o.deliveryPhotos.map((f, i) => (
                  <PrivatePhoto key={f.id} file={f} label={t("deliveryPhoto", { n: i + 1 })} load={shopService.file} />
                ))}
              </div>
              <ProofNote proof={o.proof} />
            </div>
          )}

          {(o.next || o.canCancel) && !cancelling && (
            <div className="border-line bg-paper/50 flex flex-wrap items-end gap-3 rounded-xl border p-3">
              {needsDriver && (
                <Field label={t("driver")} htmlFor="so-driver" className="min-w-52">
                  <Select id="so-driver" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                    <option value="">{t("chooseDriver")}</option>
                    {(drivers.data ?? [])
                      .filter((d) => d.active)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                          {d.vanPlate ? ` · ${d.vanPlate}` : ""}
                        </option>
                      ))}
                  </Select>
                </Field>
              )}
              {o.next === "delivered" && o.payment.status === "due" && (
                <div className="text-ink flex items-center gap-2 pb-2 text-[13px]">
                  <Switch checked={collected} onChange={setCollected} label={t("collected")} />
                  {t("collected")}
                </div>
              )}
              {o.next && (
                <Button disabled={needsDriver && !driverId} loading={step.isPending} onClick={() => step.mutate()}>
                  {t(`next.${o.next === "out_for_delivery" && o.delivery.type === "visit" ? "with_team" : o.next}`)}
                </Button>
              )}
              {o.canCancel && (
                <Button variant="ghost" className="text-danger ms-auto" onClick={() => setCancelling(true)}>
                  {t("cancelOrder")}
                </Button>
              )}
            </div>
          )}
          {cancelling && (
            <form noValidate className="border-danger/40 flex flex-col gap-3 rounded-xl border p-3" onSubmit={(e) => (e.preventDefault(), reason.trim() && cancel.mutate())}>
              <Field label={t("cancelReason")} htmlFor="so-reason" hint={o.payment.status === "paid" ? t("refundHint") : t("stockBackHint")}>
                <textarea id="so-reason" rows={2} maxLength={500} className={cn(controlClass, "h-auto py-2")} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setCancelling(false)}>
                  {tc("cancel")}
                </Button>
                <Button type="submit" variant="danger" disabled={!reason.trim()} loading={cancel.isPending}>
                  {t("cancelOrder")}
                </Button>
              </div>
            </form>
          )}

          <div>
            <h3 className="text-ink mb-2 text-[13px] font-semibold">{t("timeline")}</h3>
            <ol className="flex flex-col gap-1.5 text-[13px]">
              {o.events.map((e) => (
                <li key={e.id} className="flex gap-3">
                  <span className="text-muted w-28 shrink-0 tabular-nums">{when(e.at)}</span>
                  <span className="text-ink">
                    {e.kind === "status"
                      ? t(`statuses.${e.status}`)
                      : e.kind === "payment"
                        ? t(`payStatus.${e.status}`)
                        : e.kind === "return" && tr.has(`steps.${e.status}`)
                          ? tr(`steps.${e.status}`)
                          : e.kind === "no_photo" && tn.has(`steps.${e.status}`)
                            ? tn(`steps.${e.status}`)
                            : t(`eventKinds.${e.kind}`)}
                    {e.by.name ? (
                      <span className="text-muted">
                        {" "}
                        · {e.by.name}
                        {e.by.type !== "admin" && ` (${t(`actors.${e.by.type}`)})`}
                      </span>
                    ) : e.by.type !== "admin" ? (
                      <span className="text-muted"> · {t(`actors.${e.by.type}`)}</span>
                    ) : null}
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
