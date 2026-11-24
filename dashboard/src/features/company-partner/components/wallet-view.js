"use client";

import { useRef, useState } from "react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { AlertCircle, ArrowLeftRight, Copy, Landmark, Paperclip, Send, Wallet } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, controlClass } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { MoveMoneyDialog } from "@/features/company-services/components/move-money-dialog";
import { useCompanyWallets } from "@/features/company-services/hooks/use-company-services";
import { FilePreviewDialog, pickName, TRANSFER_TONE } from "@/features/partners/partners-ui";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { companyPartnerService } from "@/services/company-partner.service";
import { DOCUMENT_ACCEPT, MAX_DOCUMENT_BYTES } from "./document-upload";
import { useCompanyTransfers, useSendTransfer } from "../hooks/use-company-partner";
import { WalletHistory } from "@/features/wallet/wallet-history";
import { companyWalletHistory } from "@/services/wallet-history.service";

/**
 * Wallet: the main wallet and each category's, money moved between them (the owner), and adding funds by bank
 * transfer (the owner sends the amount, the bank's reference and the slip; Cleany confirms it). A shop's card sales
 * (Mart delivery 8): what Cleany can pay out now and what's coming. The ledger with every row.
 */
export function WalletView() {
  const t = useTranslations("company.wallet");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const { account } = useCompanyAuth();
  const { data: wallets, isPending, isError, error, refetch } = useCompanyWallets();
  const { data: transfers } = useCompanyTransfers();
  const [moving, setMoving] = useState(false);
  const { checklist } = account;

  if (isPending)
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
        <Panel className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      </>
    );
  if (isError || !wallets)
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
        <Panel>
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        </Panel>
      </>
    );
  if (!wallets.needed)
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
        <Panel>
          <StateMessage icon={Wallet} title={t("cleanyTitle")} description={t("cleanyText")} />
        </Panel>
      </>
    );

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          wallets.canMove && (
            <Button variant="secondary" onClick={() => setMoving(true)}>
              <ArrowLeftRight className="size-4" aria-hidden />
              {t("move")}
            </Button>
          )
        }
      />
      {!checklist.activated && !checklist.funded && (
        <p className="bg-brand-soft/50 text-brand-strong mb-5 rounded-xl px-4 py-3 text-[14px]">{t("activationNote", { amount: formatMoney(checklist.activationAmount, locale), needed: formatMoney(checklist.needed, locale) })}</p>
      )}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel>
            <PanelHeader title={t("balances")} description={t("balancesText")} />
            <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
              <Tile label={t("total")} value={formatMoney(wallets.total, locale)} strong />
              <Tile label={t("main")} value={formatMoney(wallets.main.balance, locale)} sub={wallets.pendingDeposits.count ? t("pending", { amount: formatMoney(wallets.pendingDeposits.amount, locale) }) : t("mainSub")} />
              {wallets.categories.map((c) => (
                <Tile
                  key={c.key}
                  label={pickName(locale, c.nameEn, c.nameAr)}
                  value={formatMoney(c.balance, locale)}
                  sub={!c.yours ? t("notYours") : c.open ? t("open") : t("closed")}
                  tone={c.yours && !c.open ? "warning" : undefined}
                />
              ))}
            </div>
          </Panel>
          {wallets.cards && <CardSales cards={wallets.cards} />}
          <TransfersPanel transfers={transfers} />
          <Panel>
            <PanelHeader title={t("history")} description={t("historyText")} />
            <div className="p-5">
              <WalletHistory service={companyWalletHistory} wallets={wallets.categories} errorMessage={errorMessage} />
            </div>
          </Panel>
        </div>
        <aside className="flex flex-col gap-5">
          <AddFunds transfers={transfers} />
        </aside>
      </div>
      {moving && <MoveMoneyDialog wallets={wallets} onClose={() => setMoving(false)} />}
    </>
  );
}

/** Mart delivery 8, part 2: the shop's card sales in the main wallet, what Cleany can pay out now and what's coming */
function CardSales({ cards }) {
  const t = useTranslations("company.wallet.cards");
  const locale = useLocale();
  const format = useFormatter();
  const day = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", year: "numeric" });
  return (
    <Panel>
      <PanelHeader title={t("title")} description={t("text")} />
      <div className="grid gap-3 p-5 sm:grid-cols-3">
        <Tile label={t("payableNow")} value={formatMoney(cards.payableNow, locale)} sub={t("payableNowSub")} strong />
        <Tile label={t("coming")} value={formatMoney(cards.coming, locale)} sub={cards.nextAt ? t("next", { date: day(cards.nextAt) }) : t("nothingComing")} />
        <Tile label={t("paidOut")} value={formatMoney(cards.paidOut, locale)} sub={t("orders", { count: cards.orders })} />
      </div>
    </Panel>
  );
}

function Tile({ label, value, sub, strong = false, tone }) {
  return (
    <div className={cn("border-line rounded-xl border p-4", strong && "bg-paper/60")}>
      <p className="text-muted truncate text-[12px] font-semibold tracking-wide uppercase">{label}</p>
      <p className={cn("font-display mt-1 font-bold tabular-nums", strong ? "text-2xl" : "text-lg")}>{value}</p>
      {sub && <p className={cn("text-[12.5px]", tone === "warning" ? "text-warning" : "text-muted")}>{sub}</p>}
    </div>
  );
}

/** Cleany's bank details and the transfer form (the owner) */
function AddFunds({ transfers }) {
  const t = useTranslations("company.wallet.add");
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const send = useSendTransfer();
  const slipInput = useRef(null);
  const [v, setV] = useState({ amount: "", reference: "", note: "" });
  const [slip, setSlip] = useState(null);
  const [error, setError] = useState(null);
  if (!transfers)
    return (
      <Panel className="grid h-40 place-items-center">
        <Spinner />
      </Panel>
    );
  const s = transfers.settings;
  const bank = s.bank;
  const copy = (text) => navigator.clipboard?.writeText(text).then(() => toast.success(t("copied")));
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    const amount = Number(String(v.amount).trim().replace(",", "."));
    if (!(amount > 0) || Math.round(amount * 100) !== amount * 100) return setError(t("badAmount"));
    if (amount < s.minDeposit) return setError(t("belowMin", { amount: formatMoney(s.minDeposit, locale) }));
    if (amount > s.maxDeposit) return setError(t("aboveMax", { amount: formatMoney(s.maxDeposit, locale) }));
    if (!v.reference.trim() && !slip) return setError(t("referenceOrSlip"));
    send.mutate(
      { amount, reference: v.reference.trim(), note: v.note.trim(), slip },
      {
        onSuccess: () => {
          toast.success(t("sent"));
          setV({ amount: "", reference: "", note: "" });
          setSlip(null);
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };
  const row = (label, value, mono = false) =>
    value ? (
      <div className="flex items-center justify-between gap-3 py-1.5">
        <div className="min-w-0">
          <p className="text-muted text-[11.5px] font-medium tracking-wide uppercase">{label}</p>
          <p className={cn("text-ink text-sm break-all", mono && "tracking-wide tabular-nums")} dir={mono ? "ltr" : undefined}>
            {value}
          </p>
        </div>
        <Button variant="ghost" size="icon" onClick={() => copy(value.replace(/\s+/g, mono ? "" : " "))} aria-label={t("copy", { what: label })}>
          <Copy className="size-4" />
        </Button>
      </div>
    ) : null;

  return (
    <Panel>
      <PanelHeader title={t("title")} description={t("text")} />
      <div className="p-5">
        <div className="bg-paper/60 rounded-xl px-4 py-3">
          <p className="text-ink flex items-center gap-2 text-sm font-semibold">
            <Landmark className="size-4" aria-hidden />
            {t("bankTitle")}
          </p>
          {bank.iban ? (
            <div className="divide-line mt-1 divide-y">
              {row(t("bank"), bank.bank)}
              {row(t("accountName"), bank.name)}
              {row(t("iban"), bank.iban.replace(/(.{4})/g, "$1 ").trim(), true)}
              {row(t("swift"), bank.swift, true)}
            </div>
          ) : (
            <p className="text-muted mt-1 text-[13px]">{t("bankSoon")}</p>
          )}
        </div>

        {transfers.canSend ? (
          <form onSubmit={submit} noValidate className="mt-5 flex flex-col gap-4">
            <Field label={t("amount")} htmlFor="tr-amount" hint={t("amountHint", { min: formatMoney(s.minDeposit, locale) })}>
              <Input id="tr-amount" inputMode="decimal" dir="ltr" value={v.amount} onChange={(e) => setV((x) => ({ ...x, amount: e.target.value }))} />
            </Field>
            <Field label={t("reference")} htmlFor="tr-ref" hint={t("referenceHint")}>
              <Input id="tr-ref" dir="ltr" maxLength={100} value={v.reference} onChange={(e) => setV((x) => ({ ...x, reference: e.target.value }))} />
            </Field>
            <div>
              <p className="text-ink mb-1.5 text-sm font-medium">{t("slip")}</p>
              <input
                ref={slipInput}
                type="file"
                accept={DOCUMENT_ACCEPT}
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file && file.size > MAX_DOCUMENT_BYTES) return setError(t("slipTooLarge"));
                  setSlip(file ?? null);
                }}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => slipInput.current?.click()}>
                  <Paperclip className="size-4" aria-hidden />
                  {slip ? t("changeSlip") : t("attachSlip")}
                </Button>
                {slip && (
                  <span className="text-muted max-w-48 truncate text-[12.5px]" dir="auto">
                    {slip.name}
                  </span>
                )}
              </div>
              <p className="text-muted mt-1.5 text-[12.5px]">{t("slipHint")}</p>
            </div>
            <Field label={t("note")} htmlFor="tr-note">
              <textarea id="tr-note" rows={2} maxLength={500} className={cn(controlClass, "h-auto min-h-16 py-2 leading-relaxed")} value={v.note} onChange={(e) => setV((x) => ({ ...x, note: e.target.value }))} dir="auto" />
            </Field>
            {error && (
              <p role="alert" className="text-danger text-sm">
                {error}
              </p>
            )}
            <Button type="submit" loading={send.isPending}>
              <Send className="size-4" aria-hidden />
              {t("send")}
            </Button>
          </form>
        ) : (
          <p className="text-muted mt-5 text-[13.5px]">{t(`cant.${transfers.cantSend}`, { count: s.maxPending })}</p>
        )}
      </div>
    </Panel>
  );
}

function TransfersPanel({ transfers }) {
  const t = useTranslations("company.wallet.transfers");
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const [slip, setSlip] = useState(null);
  return (
    <Panel>
      <PanelHeader title={t("title")} description={t("text")} />
      {!transfers ? (
        <div className="grid h-32 place-items-center">
          <Spinner />
        </div>
      ) : transfers.transfers.length === 0 ? (
        <p className="text-muted px-5 py-6 text-sm">{t("none")}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t("transfer")}</Th>
              <Th className="text-end">{t("amount")}</Th>
              <Th className="max-sm:hidden">{t("reference")}</Th>
              <Th>{t("status")}</Th>
            </tr>
          </thead>
          <tbody>
            {transfers.transfers.map((x) => (
              <tr key={x.id} className="align-top">
                <Td>
                  <span className="text-ink block font-medium">
                    <bdi>{x.ref}</bdi>
                  </span>
                  <span className="text-muted block text-[12.5px]">{format.relativeTime(new Date(x.createdAt), now)}</span>
                </Td>
                <Td className="text-end font-semibold whitespace-nowrap tabular-nums">{formatMoney(x.amount, locale)}</Td>
                <Td className="max-sm:hidden">
                  <span className="text-ink block" dir="ltr">
                    {x.reference || "—"}
                  </span>
                  {x.slip && (
                    <button type="button" onClick={() => setSlip(x.slip)} className="text-brand mt-0.5 inline-flex items-center gap-1 text-[12.5px] font-medium hover:underline">
                      <Paperclip className="size-3.5" aria-hidden />
                      {t("slip")}
                    </button>
                  )}
                </Td>
                <Td>
                  <Badge tone={TRANSFER_TONE[x.status]} dot>
                    {t(`statuses.${x.status}`)}
                  </Badge>
                  {x.reason && (
                    <span className="text-danger mt-1 block max-w-64 text-[12.5px]" dir="auto">
                      {x.reason}
                    </span>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {slip && <FilePreviewDialog file={{ ...slip, kindLabel: t("slip") }} load={companyPartnerService.file} onClose={() => setSlip(null)} />}
    </Panel>
  );
}
