"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { DriverAvatar, FailedNote, Info, PrivatePhoto } from "./order-parts";

// Cleany Mart's returns (delivery 7, part 1), in both dashboards' Shop orders → Returns. The shop's company (`side`
// "company"; partner-api/src/modules/shop/returns.ts) accepts or rejects each new one, chooses what goes back in stock,
// gives it to a driver (who collects it and gives the money back in cash in the Team app) or marks it refunded itself.
// Cleany's team (`side` "team"; dashboard-api/src/modules/shop/returns.ts) sees every shop's and decides the ones a
// customer took to Cleany after the shop's rejection (final). `api`: the side's calls (list, detail, file, and its steps).

export const COMPANY_RETURN_TABS = ["new", "accepted", "escalated", "done"];
export const TEAM_RETURN_TABS = ["escalated", "open", "done", "all"];

export const RETURN_TONE = { requested: "warning", accepted: "brand", rejected: "neutral", escalated: "danger", refunded: "success", cancelled: "neutral" };
const STATE_TONE = { requested: "warning", partial: "brand", returned: "neutral" };
const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);
const text = (locale, t) => (t ? t[locale] || t.en : "");

export function ReturnBadge({ r }) {
  const locale = useLocale();
  return (
    <Badge tone={RETURN_TONE[r.status] ?? "neutral"} dot>
      {text(locale, r.statusText) || r.status}
    </Badge>
  );
}

/** An order's returns at a glance (none: nothing) */
export function ReturnStateBadge({ state }) {
  const t = useTranslations("shop.returns.state");
  if (!state || state === "none") return null;
  return (
    <Badge tone={STATE_TONE[state] ?? "neutral"}>
      <Undo2 className="size-3" aria-hidden />
      {t(state)}
    </Badge>
  );
}

/** An order's returns in its dialog: each one's reference, status and money back */
export function OrderReturns({ returns }) {
  const t = useTranslations("shop.returns");
  const locale = useLocale();
  const format = useFormatter();
  if (!returns?.list?.length) return null;
  const money = (n) => format.number(n, { style: "currency", currency: "QAR" });
  return (
    <div className="border-line flex flex-col gap-2 rounded-xl border p-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-ink text-[13px] font-semibold">{t("orderReturns")}</h3>
        <ReturnStateBadge state={returns.state} />
        {returns.refunded > 0 && <span className="text-muted">{t("refundedSoFar", { amount: money(returns.refunded) })}</span>}
      </div>
      <ul className="flex flex-col gap-1">
        {returns.list.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-ink font-medium tabular-nums">{r.ref}</span>
            <ReturnBadge r={r} />
            <span className="text-muted">{text(locale, r.reasonText)}</span>
            <span className="text-muted">{t("itemsCount", { count: r.itemCount })}</span>
            <span className="text-ink ms-auto tabular-nums">{money(r.refund.total)}</span>
          </li>
        ))}
      </ul>
      <p className="text-muted text-[12px]">{t("seeInReturns")}</p>
    </div>
  );
}

/**
 * The returns list with its own tabs (the page's shop and search filters come in `store` and `q`), each one opening in
 * a dialog. `keyBase`: the queries' first key ("company-shop" or "shop").
 */
export function ReturnsList({ side, api, keyBase, store, q, initialTab }) {
  const t = useTranslations("shop.returns");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const tabs = side === "company" ? COMPANY_RETURN_TABS : TEAM_RETURN_TABS;
  // `initialTab`: the tab a link opened (one of `tabs`)
  const [tab, setTab] = useState(() => (tabs.includes(initialTab) ? initialTab : tabs[0]));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [open, setOpen] = useState(null);
  useEffect(() => setPage(1), [store, q]);
  const query = { tab, store, q, page, pageSize };
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: [keyBase, "returns", query],
    queryFn: () => api.list(query),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const rows = data ? (data.returns ?? data.items) : [];
  const money = (n) => format.number(n, { style: "currency", currency: "QAR" });
  const when = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

  return (
    <>
      <div className="border-line border-b px-5 py-3">
        <StatusTabs
          label={t("tabsLabel")}
          value={tab}
          onChange={(s) => (setTab(s), setPage(1))}
          options={tabs.map((s) => ({ value: s, label: `${t(`${side}Tabs.${s}`)}${data?.counts?.[s] !== undefined ? ` ${data.counts[s]}` : ""}` }))}
        />
      </div>
      {isPending ? (
        <div className="grid h-64 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      ) : rows.length === 0 ? (
        <StateMessage icon={Undo2} title={t(`${side}Empty.${tab}`)} />
      ) : (
        <>
          <Table dense>
            <thead>
              <tr>
                <Th>{t("return")}</Th>
                <Th>{t("customer")}</Th>
                <Th>{t("reason")}</Th>
                <Th className="text-end">{t("refund")}</Th>
                <Th>{side === "company" ? t("driver") : t("shop")}</Th>
                <Th>{t("status")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-paper/60 cursor-pointer" onClick={() => setOpen(r.id)}>
                  <Td>
                    <button type="button" className="text-brand-strong font-medium hover:underline" onClick={(e) => (e.stopPropagation(), setOpen(r.id))}>
                      {r.ref}
                    </button>
                    <p className="text-muted text-[12px]">
                      {t("forOrder", { ref: r.order.ref })} · {when(r.createdAt)}
                    </p>
                  </Td>
                  <Td>
                    <p className="text-ink">{r.customer.name}</p>
                    <p className="text-muted text-[12px]" dir="ltr">
                      {r.customer.phone}
                    </p>
                  </Td>
                  <Td>
                    <p className="text-ink">{text(locale, r.reasonText)}</p>
                    <p className="text-muted text-[12px]">
                      {t("itemsCount", { count: r.itemCount })}
                      {r.photoCount > 0 && ` · ${t("photosCount", { count: r.photoCount })}`}
                    </p>
                  </Td>
                  <Td className="text-end tabular-nums">{money(r.refund.total)}</Td>
                  <Td>
                    {side === "company" ? (
                      r.driver ? (
                        pick(locale, r.driver.name, r.driver.nameAr)
                      ) : (
                        <span className="text-muted">{r.failed && r.status === "accepted" ? t("pickupFailed") : t("noDriver")}</span>
                      )
                    ) : (
                      <>
                        <p className="text-ink">{pick(locale, r.store.nameEn, r.store.nameAr)}</p>
                        {r.branch && <p className="text-muted text-[12px]">{pick(locale, r.branch.nameEn, r.branch.nameAr)}</p>}
                      </>
                    )}
                  </Td>
                  <Td>
                    <ReturnBadge r={r} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </>
      )}
      {open && <ReturnDialog id={open} side={side} api={api} keyBase={keyBase} onClose={() => setOpen(null)} />}
    </>
  );
}

/** One return: what comes back and why, the customer's photos, the money, the decisions, the timeline and the next step */
function ReturnDialog({ id, side, api, keyBase, onClose }) {
  const t = useTranslations("shop.returns");
  const tco = useTranslations("shop.companyOrders");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const { data: r, isPending, isError, error } = useQuery({ queryKey: [keyBase, "return", id], queryFn: () => api.detail(id) });
  const company = side === "company";
  const canPickDriver = company && Boolean(r?.can.assign);
  const candidates = useQuery({ queryKey: [keyBase, "return-candidates", id], queryFn: () => api.candidates(id), enabled: canPickDriver });
  // The products that go back in stock when it's refunded (the shop's choice; a wrong item by default)
  const [restock, setRestock] = useState(null);
  const [staffId, setStaffId] = useState("");
  const [mode, setMode] = useState(null);
  const [words, setWords] = useState("");
  useEffect(() => {
    if (r) setRestock(new Set(r.items.filter((i) => i.restock).map((i) => i.productId)));
  }, [r]);
  const after = (fresh, message) => {
    queryClient.setQueryData([keyBase, "return", id], fresh);
    queryClient.invalidateQueries({ queryKey: [keyBase, "returns"] });
    queryClient.invalidateQueries({ queryKey: [keyBase, "return-counts"] });
    queryClient.invalidateQueries({ queryKey: [keyBase, "orders"] });
    setMode(null);
    setWords("");
    toast.success(message);
  };
  const onError = (err) => toast.error(errorMessage(err));
  const chosen = () => [...(restock ?? [])];
  const accept = useMutation({ mutationFn: () => api.accept({ id, restock: chosen() }), onSuccess: (fresh) => after(fresh, t("acceptedDone")), onError });
  const reject = useMutation({ mutationFn: () => api.reject({ id, reason: words.trim() }), onSuccess: (fresh) => after(fresh, t("rejectedDone")), onError });
  const assign = useMutation({
    mutationFn: () => api.assign({ id, staffId, restock: chosen() }),
    onSuccess: (fresh) => (after(fresh, t("assignedDone")), setStaffId(""), queryClient.invalidateQueries({ queryKey: [keyBase, "return-candidates", id] })),
    onError,
  });
  const refund = useMutation({ mutationFn: () => api.refund({ id, restock: chosen() }), onSuccess: (fresh) => after(fresh, t("refundedDone")), onError });
  const decide = useMutation({
    mutationFn: (decision) => api.decide({ id, decision, note: words.trim() || undefined }),
    onSuccess: (fresh, decision) => after(fresh, decision === "accept" ? t("decidedAccept") : t("decidedReject")),
    onError,
  });
  const busy = accept.isPending || reject.isPending || assign.isPending || refund.isPending || decide.isPending;
  const money = (n) => format.number(n, { style: "currency", currency: "QAR" });
  const when = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  // The shop chooses what goes back in stock until it's refunded (nothing comes back for a missing item)
  const choosing = company && r && (r.can.accept || r.can.assign || r.can.refund) && r.reason !== "missing";
  const toggle = (productId) =>
    setRestock((cur) => {
      const next = new Set(cur);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });

  return (
    <Dialog open onClose={onClose} title={r ? t("dialogTitle", { ref: r.ref }) : t("return")} closeLabel={tc("close")} wide>
      {isPending ? (
        <div className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <ReturnBadge r={r} />
            <span className="text-muted text-[13px]">{t("askedAt", { when: when(r.createdAt) })}</span>
            <Badge>{t("forOrder", { ref: r.order.ref })}</Badge>
            {!company && <Badge tone="brand">{pick(locale, r.store.nameEn, r.store.nameAr)}</Badge>}
            {r.branch && <Badge>{pick(locale, r.branch.nameEn, r.branch.nameAr)}</Badge>}
          </div>

          {r.shopDecision && !r.shopDecision.accepted && (
            <Note tone="neutral" title={company ? t("youRejected") : t("shopRejected")}>
              “{r.shopDecision.reason}”{r.shopDecision.by ? ` · ${r.shopDecision.by}` : ""}
            </Note>
          )}
          {r.cleany && (
            <Note tone={r.cleany.decision ? "neutral" : "danger"} title={r.cleany.decision ? t(`cleany.${r.cleany.decision}`) : t("cleany.waiting")}>
              {r.cleany.note && <span className="block">{t("customerSaid", { note: r.cleany.note })}</span>}
              {r.cleany.decisionNote && <span className="block">{t("cleanySaid", { note: r.cleany.decisionNote })}</span>}
            </Note>
          )}
          {r.status === "accepted" && <FailedNote failed={r.failed} hint={false} />}

          <div className="grid gap-4 md:grid-cols-3">
            <Info title={t("customer")}>
              <p className="text-ink">{r.customer.name}</p>
              <p dir="ltr" className="text-start">
                {r.customer.phone}
              </p>
              <p>{[r.address.area && pick(locale, r.address.area.nameEn, r.address.area.nameAr), r.address.street, r.address.building, r.address.unit].filter(Boolean).join(", ")}</p>
              {typeof r.address.lat === "number" && typeof r.address.lng === "number" && (
                <a href={`https://www.google.com/maps?q=${r.address.lat},${r.address.lng}`} target="_blank" rel="noreferrer" className="text-brand-strong hover:underline">
                  {t("map")}
                </a>
              )}
            </Info>
            <Info title={t("reason")}>
              <p className="text-ink">{text(locale, r.reasonText)}</p>
              {r.note ? <p>“{r.note}”</p> : <p>{t("noNote")}</p>}
            </Info>
            <Info title={t("refund")}>
              <p className="text-ink tabular-nums">{money(r.refund.total)}</p>
              {r.refund.deliveryFee > 0 && <p>{t("withDeliveryFee", { amount: money(r.refund.deliveryFee) })}</p>}
              <p>{t(`methods.${r.refund.method}`)}</p>
              {r.driver && (
                <p>
                  {t("driver")}: {pick(locale, r.driver.name, r.driver.nameAr)}
                </p>
              )}
              {r.refunded && <p>{t("refundedBy", { when: when(r.refunded.at), by: r.refunded.by ?? "" })}</p>}
              {r.refunded?.feeBack > 0 && <p>{t("feeBack", { amount: money(r.refunded.feeBack) })}</p>}
            </Info>
          </div>

          <div>
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("product")}</Th>
                  <Th className="text-end">{t("qty")}</Th>
                  <Th className="text-end">{t("price")}</Th>
                  <Th className="text-end">{t("total")}</Th>
                  {company && r.reason !== "missing" && <Th className="text-end">{t("restock")}</Th>}
                </tr>
              </thead>
              <tbody>
                {r.items.map((i) => (
                  <tr key={i.productId}>
                    <Td>
                      {pick(locale, i.nameEn, i.nameAr)} <span className="text-muted text-[12px]">{pick(locale, i.sizeEn, i.sizeAr)}</span>
                    </Td>
                    <Td className="text-end tabular-nums">{i.qty}</Td>
                    <Td className="text-end tabular-nums">{money(i.price)}</Td>
                    <Td className="text-end tabular-nums">{money(i.total)}</Td>
                    {company && r.reason !== "missing" && (
                      <Td className="text-end">
                        {choosing ? (
                          <input
                            type="checkbox"
                            className="accent-brand size-4 align-middle"
                            checked={restock?.has(i.productId) ?? false}
                            onChange={() => toggle(i.productId)}
                            aria-label={t("restockItem", { name: pick(locale, i.nameEn, i.nameAr) })}
                          />
                        ) : (
                          <span className="text-muted">{i.restock ? t("yes") : t("no")}</span>
                        )}
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
            {choosing && <p className="text-muted mt-1.5 text-[12px]">{t("restockHint")}</p>}
          </div>

          <div>
            <h3 className="text-ink mb-2 text-[13px] font-semibold">{t("photos")}</h3>
            {r.photos.length ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {r.photos.map((f, n) => (
                  <PrivatePhoto key={f.id} file={f} label={t("photo", { n: n + 1 })} load={api.file} />
                ))}
              </div>
            ) : (
              <p className="text-muted text-[13px]">{t("noPhotos")}</p>
            )}
          </div>

          {company && (r.can.accept || r.can.assign) && mode === null && (
            <div className="border-line bg-paper/50 flex flex-wrap items-end gap-3 rounded-xl border p-3">
              {r.can.accept && (
                <Button loading={accept.isPending} disabled={busy} onClick={() => accept.mutate()}>
                  {t("accept")}
                </Button>
              )}
              {r.can.assign && (
                <>
                  <Field label={r.driver ? t("changeDriver") : t("assign")} htmlFor="rt-driver" className="min-w-64">
                    <Select id="rt-driver" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                      <option value="">{candidates.isPending ? tc("loading") : t("chooseDriver")}</option>
                      {(candidates.data?.members ?? [])
                        .filter((m) => !m.current)
                        .map((m) => (
                          // Delivery 7: a driver whose licence has expired can't be chosen (greyed out)
                          <option key={m.id} value={m.id} disabled={m.assignable === false}>
                            {pick(locale, m.name, m.nameAr)}
                            {m.driver?.isDriver ? ` · ${tco("driverTag")}` : ""}
                            {m.driver?.isDriver && !m.driver.available ? ` · ${tco("notAvailable")}` : ""}
                            {m.driver?.isDriver && !m.driver.servesBranch ? ` · ${tco("otherBranch")}` : ""}
                            {m.driver?.licence === "expired" ? ` · ${tco("licenceExpired")}` : ""}
                            {m.pickups ? ` · ${t("pickups", { count: m.pickups })}` : ""}
                            {m.appLogin ? "" : ` · ${tco("noApp")}`}
                          </option>
                        ))}
                    </Select>
                  </Field>
                  {/* After delivery 8: the chosen driver's photo, to be sure who collects it */}
                  {(() => {
                    const pickedOne = (candidates.data?.members ?? []).find((m) => m.id === staffId);
                    return pickedOne?.driver?.photo ? (
                      <DriverAvatar photo={pickedOne.driver.photo} name={pick(locale, pickedOne.name, pickedOne.nameAr)} load={api.file} size="size-10" />
                    ) : null;
                  })()}
                  <Button variant="secondary" disabled={!staffId || busy} loading={assign.isPending} onClick={() => assign.mutate()}>
                    {t("give")}
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => setMode("refund")}>
                    {t("markRefunded")}
                  </Button>
                </>
              )}
              {r.can.reject && (
                <Button variant="ghost" className="text-danger ms-auto" disabled={busy} onClick={() => setMode("reject")}>
                  {t("reject")}
                </Button>
              )}
            </div>
          )}
          {company && mode === "reject" && (
            <form noValidate className="border-danger/40 flex flex-col gap-3 rounded-xl border p-3" onSubmit={(e) => (e.preventDefault(), words.trim() && reject.mutate())}>
              <Field label={t("rejectReason")} htmlFor="rt-reason" hint={t("rejectHint")}>
                <textarea id="rt-reason" rows={2} maxLength={500} className={cn(controlClass, "h-auto py-2")} value={words} onChange={(e) => setWords(e.target.value)} />
              </Field>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setMode(null)}>
                  {tc("cancel")}
                </Button>
                <Button type="submit" variant="danger" disabled={!words.trim()} loading={reject.isPending}>
                  {t("reject")}
                </Button>
              </div>
            </form>
          )}
          {company && mode === "refund" && (
            <div className="border-brand/40 flex flex-col gap-3 rounded-xl border p-3">
              <p className="text-ink text-[13.5px]">{t(r.refund.method === "card" ? "refundConfirmCard" : "refundConfirm", { amount: money(r.refund.total) })}</p>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setMode(null)}>
                  {tc("cancel")}
                </Button>
                <Button loading={refund.isPending} onClick={() => refund.mutate()}>
                  {t("refundYes")}
                </Button>
              </div>
            </div>
          )}

          {!company && r.can.decide && (
            <div className="border-danger/40 flex flex-col gap-3 rounded-xl border p-3">
              <div>
                <p className="text-ink text-[13.5px] font-semibold">{t("decideTitle")}</p>
                <p className="text-muted text-[12.5px]">{t("decideHint")}</p>
              </div>
              <Field label={t("decideNote")} htmlFor="rt-note" hint={t("decideNoteHint")}>
                <textarea id="rt-note" rows={2} maxLength={500} className={cn(controlClass, "h-auto py-2")} value={words} onChange={(e) => setWords(e.target.value)} />
              </Field>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="danger" disabled={busy || !words.trim()} loading={decide.isPending && decide.variables === "reject"} onClick={() => decide.mutate("reject")}>
                  {t("decideReject")}
                </Button>
                <Button disabled={busy} loading={decide.isPending && decide.variables === "accept"} onClick={() => decide.mutate("accept")}>
                  {t("decideAccept")}
                </Button>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-ink mb-2 text-[13px] font-semibold">{t("timeline")}</h3>
            <ol className="flex flex-col gap-1.5 text-[13px]">
              {r.history.map((h) => (
                <li key={`${h.step}-${h.at}`} className="flex gap-3">
                  <span className="text-muted w-28 shrink-0 tabular-nums">{when(h.at)}</span>
                  <span className="text-ink">{text(locale, h.label) || h.step}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Note({ tone, title, children }) {
  return (
    <div className={cn("rounded-xl border px-3 py-2 text-[13px]", tone === "danger" ? "border-danger/40 bg-danger-soft/40" : "border-line bg-paper/60")}>
      <p className="text-ink font-medium">{title}</p>
      <div className="text-muted">{children}</div>
    </div>
  );
}
