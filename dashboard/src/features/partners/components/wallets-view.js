"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, Landmark, Pencil, Wallet } from "lucide-react";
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
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { formatMoney } from "@/lib/money";
import { useSaveWalletSettings, useTransfers, useWalletSettings } from "../hooks/use-partners";
import { Fact } from "../partners-ui";
import { TransfersTable } from "./transfers-table";

/**
 * Partners -> Wallets: the bank transfers companies sent to add funds (confirm each against Cleany's bank
 * account, or reject it with a reason), and the wallets' settings. The ledger, adjustments, refunds and payouts
 * come with the Wallets section.
 */
export function WalletsView() {
  const t = useTranslations("partners.wallets");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const { data, isPending, isError, error, refetch, isFetching } = useTransfers({ status, page, pageSize });
  const pending = data?.counts.pending ?? 0;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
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
    </>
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
