"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, ReceiptText, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input, Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";

// A company's wallet history, for the company (its Wallet page) and for Cleany's team (Partners -> a company ->
// Wallet): each month's money in and out (a month opens its rows), filters by type and wallet, every row with its
// wallet and order, and a printable receipt for each successful one. `service` is companyWalletHistory or
// adminWalletHistory(companyId) (services/wallet-history.service.js); `wallets` the wallets to filter by
// ([{ key, nameEn, nameAr }]); `adjust` (Cleany's team, wallets.manage) adds the adjustment button.

const KINDS = ["deposit", "move", "order_fee", "order_payment", "payout", "refund", "adjustment", "promotion"];
const TONE = { successful: "success", pending: "warning", failed: "danger", refunded: "neutral" };
const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);

export function WalletHistory({ service, wallets = [], errorMessage, adjust = false }) {
  const t = useTranslations("walletHistory");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const [month, setMonth] = useState("");
  const [kind, setKind] = useState("");
  const [wallet, setWallet] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [adjusting, setAdjusting] = useState(false);
  const reset = (fn) => (e) => {
    fn(e.target.value);
    setPage(1);
  };
  const query = { month: month || undefined, kind: kind || undefined, wallet: wallet || undefined, page, pageSize };
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: [...service.key, query], queryFn: () => service.list(query), placeholderData: keepPreviousData });
  const money = (v) => formatMoney(v, locale);
  const monthName = (m) => format.dateTime(new Date(`${m}-15T12:00:00Z`), { month: "long", year: "numeric", timeZone: "UTC" });

  const openReceipt = async (id) => {
    // A window opened at once (not blocked), filled when the receipt arrives
    const win = window.open("", "_blank");
    try {
      const blob = await service.receipt(id);
      const url = URL.createObjectURL(blob);
      if (win) win.location.href = url;
      else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      win?.close();
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {data?.months?.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {data.months.map((m) => (
            <button
              key={m.month}
              type="button"
              onClick={() => {
                setMonth(month === m.month ? "" : m.month);
                setPage(1);
              }}
              className={cn("border-line min-w-40 shrink-0 rounded-xl border px-3.5 py-2.5 text-start", month === m.month ? "border-brand bg-brand/5" : "hover:bg-paper")}
            >
              <p className="text-ink text-[13px] font-semibold">{monthName(m.month)}</p>
              <p className="text-success text-[12.5px] tabular-nums">+ {money(m.in)}</p>
              <p className="text-danger text-[12.5px] tabular-nums">− {money(m.out)}</p>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label={t("type")} value={kind} onChange={reset(setKind)} className="w-48">
          <option value="">{t("allTypes")}</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`kinds.${k}`)}
            </option>
          ))}
        </Select>
        <Select aria-label={t("wallet")} value={wallet} onChange={reset(setWallet)} className="w-52">
          <option value="">{t("allWallets")}</option>
          <option value="main">{t("main")}</option>
          {wallets.map((w) => (
            <option key={w.key} value={w.key}>
              {pick(locale, w.nameEn, w.nameAr)}
            </option>
          ))}
        </Select>
        {month && (
          <Button size="sm" variant="ghost" onClick={() => setMonth("")}>
            {t("allMonths")}
          </Button>
        )}
        {adjust && (
          <Button size="sm" variant="secondary" className="ms-auto" onClick={() => setAdjusting(true)}>
            <SlidersHorizontal className="size-4" aria-hidden />
            {t("adjust")}
          </Button>
        )}
      </div>

      {isPending ? (
        <div className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      ) : data.items.length === 0 ? (
        <StateMessage icon={ReceiptText} title={t("empty")} />
      ) : (
        <div className="border-line overflow-hidden rounded-xl border">
          <Table dense className="min-w-[760px]">
            <thead>
              <tr>
                <Th>{t("columns.when")}</Th>
                <Th>{t("columns.what")}</Th>
                <Th>{t("columns.wallet")}</Th>
                <Th className="text-end">{t("columns.amount")}</Th>
                <Th>{t("columns.status")}</Th>
                <Th className="w-px" />
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap">
                    {format.dateTime(new Date(r.createdAt), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })}
                    <span className="text-muted block text-[12px]">{r.ref}</span>
                  </Td>
                  <Td className="max-w-80">
                    <span className="text-ink">{t(`kinds.${r.kind}`)}</span>
                    <span className="text-muted block truncate text-[12px]" dir="auto">
                      {[
                        r.booking?.ref,
                        r.shopOrder?.ref,
                        r.reference,
                        r.refundOf && t("refundOf", { ref: r.refundOf }),
                        r.payableAt && t("payableFrom", { date: format.dateTime(new Date(r.payableAt), { day: "numeric", month: "short", year: "numeric" }) }),
                        r.reason,
                        r.note,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </Td>
                  <Td>{r.wallet ? pick(locale, r.wallet.nameEn, r.wallet.nameAr) : t("main")}</Td>
                  <Td className={cn("text-end tabular-nums whitespace-nowrap", r.amount > 0 ? "text-success" : "text-ink")}>
                    {r.amount > 0 ? "+" : "−"} {money(Math.abs(r.amount))}
                  </Td>
                  <Td>
                    <Badge tone={TONE[r.status] ?? "neutral"}>{t(`statuses.${r.status}`)}</Badge>
                  </Td>
                  <Td>
                    {r.receipt && (
                      <Button size="sm" variant="ghost" onClick={() => openReceipt(r.id)} aria-label={t("receipt")}>
                        <ReceiptText className="size-4" aria-hidden />
                        {t("receipt")}
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </div>
      )}

      {adjusting && <AdjustDialog service={service} wallets={wallets} errorMessage={errorMessage} onClose={() => setAdjusting(false)} />}
    </div>
  );
}

/** Cleany's team credits or debits the company's main wallet or a category's, with the reason (the company is told) */
function AdjustDialog({ service, wallets, errorMessage, onClose }) {
  const t = useTranslations("walletHistory");
  const tc = useTranslations("common");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [v, setV] = useState({ direction: "credit", amount: "", category: "", reason: "" });
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const amount = Number(v.amount);
  const valid = amount > 0 && Math.round(amount * 100) === amount * 100 && v.reason.trim().length >= 3;
  const save = useMutation({
    mutationFn: service.adjust,
    onSuccess: (tx) => {
      toast.success(t("adjusted", { ref: tx.ref }));
      queryClient.invalidateQueries({ queryKey: ["wallet-history"] });
      queryClient.invalidateQueries({ queryKey: ["partners"] });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Dialog open onClose={onClose} title={t("adjustTitle")} description={t("adjustText")} closeLabel={tc("close")}>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save.mutate({ amount: v.direction === "credit" ? amount : -amount, category: v.category || undefined, reason: v.reason.trim() });
        }}
      >
        <div className="bg-paper flex rounded-full p-0.5" role="radiogroup" aria-label={t("direction")}>
          {["credit", "debit"].map((d) => (
            <button key={d} type="button" role="radio" aria-checked={v.direction === d} onClick={() => setV((x) => ({ ...x, direction: d }))} className={cn("h-8 flex-1 rounded-full text-[13px] font-semibold", v.direction === d ? "bg-surface text-ink shadow-sm" : "text-muted")}>
              {t(d)}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("amount")} htmlFor="adj-amount">
            <Input id="adj-amount" inputMode="decimal" dir="ltr" value={v.amount} onChange={set("amount")} />
          </Field>
          <Field label={t("wallet")} htmlFor="adj-wallet">
            <Select id="adj-wallet" value={v.category} onChange={set("category")}>
              <option value="">{t("main")}</option>
              {wallets.map((w) => (
                <option key={w.key} value={w.key}>
                  {pick(locale, w.nameEn, w.nameAr)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t("reason")} htmlFor="adj-reason" hint={t("reasonHint")}>
          <textarea id="adj-reason" rows={3} maxLength={500} className={cn(controlClass, "h-auto min-h-20 py-2")} value={v.reason} onChange={set("reason")} dir="auto" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={!valid} loading={save.isPending}>
            {t(v.direction === "credit" ? "creditButton" : "debitButton")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
