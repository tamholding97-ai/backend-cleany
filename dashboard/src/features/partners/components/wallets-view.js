"use client";

import { useEffect, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Banknote, Landmark, Pencil, Wallet } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";
import { usePayouts, useRecordPayout, useSaveWalletSettings, useTransfers, useWalletSettings } from "../hooks/use-partners";
import { Fact, pickName } from "../partners-ui";
import { TransfersTable } from "./transfers-table";

/**
 * Partners -> Wallets: the bank transfers companies sent to add funds (confirm each against Cleany's bank
 * account, or reject it with a reason), and the wallets' settings. Payouts (Mart delivery 8): what Cleany owes each
 * shop's company for its card sales, the payouts the team records once it has paid them, and the recent ones.
 */
export function WalletsView() {
  const t = useTranslations("partners.wallets");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const [view, setView] = useState("transfers");
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const { data, isPending, isError, error, refetch, isFetching } = useTransfers({ status, page, pageSize });
  const payouts = usePayouts();
  const pending = data?.counts.pending ?? 0;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="mb-4">
        <StatusTabs
          label={t("views")}
          value={view}
          onChange={setView}
          options={[
            { value: "transfers", label: t("view.transfers") },
            { value: "payouts", label: t("view.payouts", { count: payouts.data?.totals.owed ?? 0 }) },
          ]}
        />
      </div>
      {view === "payouts" ? (
        <PayoutsView query={payouts} />
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0">
            <div className="mb-4">
              <StatusTabs
                label={t("tabs")}
                value={status}
                onChange={(k) => (setStatus(k), setPage(1))}
                options={[
                  { value: "pending", label: t("tab.pending", { count: pending }) },
                  { value: "decided", label: t("tab.decided") },
                  { value: "all", label: t("tab.all") },
                ]}
              />
            </div>
            <Panel>
              {isPending ? (
                <div className="grid h-40 place-items-center">
                  <Spinner label={tc("loading")} />
                </div>
              ) : isError ? (
                <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
              ) : data.transfers.length === 0 ? (
                <StateMessage icon={Wallet} title={t(`empty.${status}`)} description={t("emptyText")} />
              ) : (
                <div className={isFetching ? "opacity-70 transition-opacity" : undefined}>
                  <TransfersTable transfers={data.transfers} />
                </div>
              )}
              {data?.transfers?.length > 0 && <Pagination page={page} pageSize={pageSize} total={data.total ?? 0} onPageChange={setPage} onPageSizeChange={(n) => (setPageSize(n), setPage(1))} />}
            </Panel>
          </div>
          <SettingsPanel />
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- payouts (Mart delivery 8)

function Tile({ label, value, sub }) {
  return (
    <div className="border-line rounded-xl border p-4">
      <p className="text-muted truncate text-[12px] font-semibold tracking-wide uppercase">{label}</p>
      <p className="font-display mt-1 text-xl font-bold tabular-nums">{value}</p>
      {sub && <p className="text-muted text-[12.5px]">{sub}</p>}
    </div>
  );
}

/** What Cleany owes each shop's company for its card sales, Record payout, and the recent payouts */
function PayoutsView({ query }) {
  const t = useTranslations("partners.wallets.payouts");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const [paying, setPaying] = useState(null);
  const { data, isPending, isError, error, refetch } = query;
  const money = (v) => formatMoney(v, locale);
  const day = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", year: "numeric" });
  // A payout's day (YYYY-MM-DD, Qatar)
  const paidDay = (d) => (d ? day(`${d}T12:00:00+03:00`) : "—");

  if (isPending)
    return (
      <Panel className="grid h-40 place-items-center">
        <Spinner label={tc("loading")} />
      </Panel>
    );
  if (isError)
    return (
      <Panel>
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      </Panel>
    );
  return (
    <div className="flex flex-col gap-5">
      <Panel>
        <div className="grid gap-3 p-5 sm:grid-cols-2">
          <Tile label={t("owedNow")} value={money(data.totals.payableNow)} sub={t("owedCompanies", { count: data.totals.owed })} />
          <Tile label={t("coming")} value={money(data.totals.coming)} sub={t("comingSub")} />
        </div>
      </Panel>
      <Panel>
        <PanelHeader title={t("shopsTitle")} description={t("shopsText")} />
        {data.companies.length === 0 ? (
          <StateMessage icon={Banknote} title={t("none")} description={t("noneText")} />
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[760px]">
              <thead>
                <tr>
                  <Th>{t("company")}</Th>
                  <Th className="text-end">{t("payableNow")}</Th>
                  <Th className="text-end">{t("coming")}</Th>
                  <Th>{t("bank")}</Th>
                  <Th>{t("lastPayout")}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {data.companies.map((c) => (
                  <tr key={c.company.id} className="align-top">
                    <Td>
                      <Link href={`/companies/${c.company.id}`} className="text-ink hover:text-brand font-medium hover:underline">
                        {pickName(locale, c.company.nameEn, c.company.nameAr)}
                      </Link>
                      <span className="text-muted block text-[12.5px]">
                        <bdi>{c.company.ref}</bdi>
                        {c.shops.length > 0 && ` · ${c.shops.map((s) => pickName(locale, s.nameEn, s.nameAr)).join("، ")}`}
                      </span>
                    </Td>
                    <Td className="text-end font-semibold whitespace-nowrap tabular-nums">{money(c.cards.payableNow)}</Td>
                    <Td className="text-end whitespace-nowrap tabular-nums">
                      {money(c.cards.coming)}
                      {c.cards.nextAt && <span className="text-muted block text-[12.5px]">{t("next", { date: day(c.cards.nextAt) })}</span>}
                    </Td>
                    <Td>
                      {c.bank ? (
                        <>
                          <span className="text-ink block">{c.bank.bankName || "—"}</span>
                          {c.bank.iban && (
                            <span className="text-muted block text-[12.5px] tracking-wide tabular-nums" dir="ltr">
                              {c.bank.iban}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-warning text-[13px]">{t("noBank")}</span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap">
                      {c.lastPayout ? (
                        <>
                          <span className="tabular-nums">{money(c.lastPayout.amount)}</span>
                          <span className="text-muted block text-[12.5px]">{paidDay(c.lastPayout.paidOn)}</span>
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                    <Td className="text-end">
                      {can("wallets.manage") && c.cards.payableNow > 0 && (
                        <Button size="sm" onClick={() => setPaying(c)}>
                          {t("record")}
                        </Button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Panel>
      <Panel>
        <PanelHeader title={t("recentTitle")} />
        {data.recent.length === 0 ? (
          <p className="text-muted px-5 py-6 text-sm">{t("noPayouts")}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[680px]">
              <thead>
                <tr>
                  <Th>{t("paidOn")}</Th>
                  <Th>{t("company")}</Th>
                  <Th className="text-end">{t("amount")}</Th>
                  <Th>{t("reference")}</Th>
                  <Th>{t("by")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((p) => (
                  <tr key={p.id} className="align-top">
                    <Td className="whitespace-nowrap">
                      {paidDay(p.paidOn)}
                      <span className="text-muted block text-[12.5px]">
                        <bdi>{p.ref}</bdi>
                      </span>
                    </Td>
                    <Td>
                      <Link href={`/companies/${p.company.id}`} className="text-ink hover:text-brand font-medium hover:underline">
                        {pickName(locale, p.company.nameEn, p.company.nameAr)}
                      </Link>
                    </Td>
                    <Td className="text-end font-semibold whitespace-nowrap tabular-nums">{money(p.amount)}</Td>
                    <Td>
                      <span className="text-ink block" dir="ltr">
                        {p.reference || "—"}
                      </span>
                      {p.note && (
                        <span className="text-muted block max-w-56 truncate text-[12.5px]" title={p.note} dir="auto">
                          {p.note}
                        </span>
                      )}
                    </Td>
                    <Td className="text-muted">{p.by || "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Panel>
      {paying && <RecordPayoutDialog row={paying} onClose={() => setPaying(null)} />}
    </div>
  );
}

/** Record a payout already made by bank transfer: the amount (up to what's payable now), its bank reference and day */
function RecordPayoutDialog({ row, onClose }) {
  const t = useTranslations("partners.wallets.payouts");
  const ts = useTranslations("partners.wallets.settings");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const record = useRecordPayout();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" });
  const [v, setV] = useState({ amount: String(row.cards.payableNow), reference: "", paidOn: today, note: "" });
  const [error, setError] = useState(null);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const owed = formatMoney(row.cards.payableNow, locale);
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    const amount = Number(String(v.amount).trim().replace(",", "."));
    if (!(amount > 0) || Math.round(amount * 100) !== amount * 100) return setError(t("badAmount"));
    if (amount > row.cards.payableNow) return setError(t("tooMuch", { amount: owed }));
    if (!v.reference.trim()) return setError(t("referenceNeeded"));
    record.mutate(
      { companyId: row.company.id, amount, reference: v.reference.trim(), paidOn: v.paidOn || today, note: v.note.trim() || undefined },
      {
        onSuccess: () => {
          toast.success(t("recorded"));
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };
  return (
    <Dialog open onClose={onClose} title={t("dialogTitle", { company: pickName(locale, row.company.nameEn, row.company.nameAr) })} description={t("dialogText")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {row.bank ? (
          <dl className="bg-paper/60 grid gap-3 rounded-xl p-4 sm:grid-cols-2">
            <Fact label={ts("bankName")}>{row.bank.bankName || "—"}</Fact>
            <Fact label={ts("accountName")}>{row.bank.accountName || "—"}</Fact>
            {row.bank.iban && (
              <Fact label={ts("iban")} dir="ltr">
                <span className="tracking-wide tabular-nums">{row.bank.iban}</span>
              </Fact>
            )}
            {row.bank.swift && (
              <Fact label={ts("swift")} dir="ltr">
                <span className="tracking-wide">{row.bank.swift}</span>
              </Fact>
            )}
          </dl>
        ) : (
          <p className="bg-warning-soft/60 text-warning rounded-lg px-3 py-2 text-[13px]">{t("noBankText")}</p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("amount")} htmlFor="po-amount" hint={t("amountHint", { amount: owed })}>
            <Input id="po-amount" inputMode="decimal" dir="ltr" value={v.amount} onChange={set("amount")} />
          </Field>
          <Field label={t("paidOn")} htmlFor="po-day" hint={t("paidOnHint")}>
            <Input id="po-day" type="date" dir="ltr" max={today} value={v.paidOn} onChange={set("paidOn")} />
          </Field>
        </div>
        <Field label={t("reference")} htmlFor="po-ref" hint={t("referenceHint")}>
          <Input id="po-ref" dir="ltr" maxLength={100} value={v.reference} onChange={set("reference")} />
        </Field>
        <Field label={t("note")} htmlFor="po-note">
          <Input id="po-note" maxLength={500} value={v.note} onChange={set("note")} />
        </Field>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={record.isPending}>
            {t("record")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function SettingsPanel() {
  const t = useTranslations("partners.wallets.settings");
  const locale = useLocale();
  const { can } = useAuth();
  const { data, isPending } = useWalletSettings();
  const [editing, setEditing] = useState(false);
  return (
    <aside>
      <Panel>
        <PanelHeader
          title={t("title")}
          description={t("description")}
          actions={
            can("wallets.manage") &&
            data && (
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="size-4" aria-hidden />
                {t("edit")}
              </Button>
            )
          }
        />
        {isPending || !data ? (
          <div className="grid h-32 place-items-center">
            <Spinner />
          </div>
        ) : (
          <div className="p-5">
            <dl className="grid grid-cols-2 gap-4">
              <Fact label={t("activationAmount")}>{formatMoney(data.activationAmount, locale)}</Fact>
              <Fact label={t("minDeposit")}>{formatMoney(data.minDeposit, locale)}</Fact>
              <Fact label={t("maxPending")}>{data.maxPendingTransfers}</Fact>
              <Fact label={t("lowBalance")}>{formatMoney(data.lowBalance, locale)}</Fact>
            </dl>
            <div className="border-line mt-5 border-t pt-4">
              <p className="text-ink flex items-center gap-2 text-sm font-semibold">
                <Landmark className="size-4" aria-hidden />
                {t("bank")}
              </p>
              <p className="text-muted mt-0.5 text-[12.5px]">{t("bankHint")}</p>
              {data.bank.iban ? (
                <dl className="mt-3 grid gap-3">
                  <Fact label={t("bankName")}>{data.bank.bank}</Fact>
                  <Fact label={t("accountName")}>{data.bank.name}</Fact>
                  <Fact label={t("iban")} dir="ltr">
                    <span className="tracking-wide tabular-nums">{data.bank.iban.replace(/(.{4})/g, "$1 ").trim()}</span>
                  </Fact>
                  <Fact label={t("swift")} dir="ltr">
                    <span className="tracking-wide">{data.bank.swift}</span>
                  </Fact>
                </dl>
              ) : (
                <p className="bg-warning-soft/60 text-warning mt-3 rounded-lg px-3 py-2 text-[13px]">{t("noBank")}</p>
              )}
            </div>
          </div>
        )}
      </Panel>
      {editing && data && <SettingsDialog settings={data} onClose={() => setEditing(false)} />}
    </aside>
  );
}

function SettingsDialog({ settings, onClose }) {
  const t = useTranslations("partners.wallets.settings");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const save = useSaveWalletSettings();
  const [v, setV] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    setV({
      activationAmount: String(settings.activationAmount),
      minDeposit: String(settings.minDeposit),
      maxPendingTransfers: String(settings.maxPendingTransfers),
      lowBalance: String(settings.lowBalance),
      bank: settings.bank.bank,
      name: settings.bank.name,
      iban: settings.bank.iban.replace(/(.{4})/g, "$1 ").trim(),
      swift: settings.bank.swift,
    });
  }, [settings]);
  if (!v) return null;
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const n = (x) => Number(String(x).trim().replace(",", "."));
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    const body = {
      activationAmount: n(v.activationAmount),
      minDeposit: n(v.minDeposit),
      maxPendingTransfers: n(v.maxPendingTransfers),
      lowBalance: n(v.lowBalance),
      bank: { bank: v.bank.trim(), name: v.name.trim(), iban: v.iban.replace(/\s+/g, "").toUpperCase(), swift: v.swift.trim().toUpperCase() },
    };
    if ([body.activationAmount, body.lowBalance].some((x) => !(x >= 0 && x <= 100000)) || !(body.minDeposit >= 1 && body.minDeposit <= 100000)) return setError(t("badAmount"));
    if (!(Number.isInteger(body.maxPendingTransfers) && body.maxPendingTransfers >= 1 && body.maxPendingTransfers <= 20)) return setError(t("badPending"));
    save.mutate(body, {
      onSuccess: () => {
        toast.success(t("saved"));
        onClose();
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };
  return (
    <Dialog open onClose={onClose} title={t("title")} description={t("dialogText")} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("activationAmount")} htmlFor="ws-activation" hint={t("activationHint")}>
            <Input id="ws-activation" inputMode="decimal" dir="ltr" value={v.activationAmount} onChange={set("activationAmount")} />
          </Field>
          <Field label={t("minDeposit")} htmlFor="ws-min">
            <Input id="ws-min" inputMode="decimal" dir="ltr" value={v.minDeposit} onChange={set("minDeposit")} />
          </Field>
          <Field label={t("maxPending")} htmlFor="ws-pending">
            <Input id="ws-pending" inputMode="numeric" dir="ltr" value={v.maxPendingTransfers} onChange={set("maxPendingTransfers")} />
          </Field>
          <Field label={t("lowBalance")} htmlFor="ws-low">
            <Input id="ws-low" inputMode="decimal" dir="ltr" value={v.lowBalance} onChange={set("lowBalance")} />
          </Field>
        </div>
        <p className="text-ink mt-1 text-sm font-semibold">{t("bank")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("bankName")} htmlFor="ws-bank">
            <Input id="ws-bank" value={v.bank} onChange={set("bank")} />
          </Field>
          <Field label={t("accountName")} htmlFor="ws-name">
            <Input id="ws-name" value={v.name} onChange={set("name")} />
          </Field>
          <Field label={t("iban")} htmlFor="ws-iban">
            <Input id="ws-iban" dir="ltr" className="tracking-wide uppercase" value={v.iban} onChange={set("iban")} placeholder="QA00 XXXX 0000 0000 0000 0000 0000 0" />
          </Field>
          <Field label={t("swift")} htmlFor="ws-swift">
            <Input id="ws-swift" dir="ltr" className="tracking-wide uppercase" value={v.swift} onChange={set("swift")} />
          </Field>
        </div>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={save.isPending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
