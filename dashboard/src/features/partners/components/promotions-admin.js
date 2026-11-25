"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Gift, Megaphone } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { useAuth } from "@/features/auth/auth-provider";
import { PromotionTable } from "@/features/company-partner/components/promotion-view";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { apiFetch } from "@/lib/api-client";
import { formatMoney } from "@/lib/money";

// Paid promotion (25 November 2026), Cleany's side: Partners -> Promotions (the prices, and every company's promotions),
// and on a company's page its own, with a free one to give and one to cancel (a paid one not started yet is refunded).

const api = {
  prices: () => apiFetch("/api/v1/promotions/prices"),
  savePrices: (body) => apiFetch("/api/v1/promotions/prices", { method: "PUT", body }),
  list: (status) => apiFetch("/api/v1/promotions", { query: { status } }),
  company: (id) => apiFetch(`/api/v1/companies/${id}/promotions`),
  give: ({ id, ...body }) => apiFetch(`/api/v1/companies/${id}/promotions`, { method: "POST", body }),
  cancel: ({ id, promotionId, reason }) => apiFetch(`/api/v1/companies/${id}/promotions/${promotionId}/cancel`, { method: "POST", body: { reason } }),
};
const KEY = ["admin-promotions"];

function useDay() {
  const format = useFormatter();
  return (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** The cancel button of a promotion running or to come (companies.manage) */
function useCancel(companyIdOf) {
  const t = useTranslations("partners.promotions");
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const cancel = useMutation({
    mutationFn: api.cancel,
    onSuccess: (out) => {
      toast.success(out.refunded ? t("cancelledRefund", { amount: formatMoney(out.refunded) }) : t("cancelled"));
      return queryClient.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const ask = async (p) => {
    const ok = await confirm({
      title: t("cancelTitle", { ref: p.ref }),
      description: p.status === "upcoming" && p.source === "purchase" ? t("cancelRefund", { amount: formatMoney(p.price) }) : t("cancelNoRefund"),
      confirmLabel: t("cancel"),
    });
    if (ok) cancel.mutate({ id: companyIdOf(p), promotionId: p.id, reason: "" });
  };
  const button = (p) =>
    p.status === "running" || p.status === "upcoming" ? (
      <Button variant="ghost" size="sm" className="text-danger" loading={cancel.isPending && cancel.variables?.promotionId === p.id} onClick={() => ask(p)}>
        {t("cancel")}
      </Button>
    ) : null;
  return { button, confirmDialog };
}

/** A company's page: how it shows now, its promotions, a free one to give */
export function CompanyPromotionsPanel({ companyId }) {
  const t = useTranslations("partners.promotions");
  const tp = useTranslations("company.promotion");
  const tc = useTranslations("common");
  const locale = useLocale();
  const day = useDay();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const { can } = useAuth();
  const canManage = can("companies.manage");
  const { data, isPending, isError, error } = useQuery({ queryKey: [...KEY, "company", companyId], queryFn: () => api.company(companyId) });
  const [v, setV] = useState({ level: "featured", days: "7", note: "" });
  const give = useMutation({
    mutationFn: api.give,
    onSuccess: (p) => {
      toast.success(t("given", { level: tp(`levels.${p.level}`), date: day(p.endsAt) }));
      setV((x) => ({ ...x, note: "" }));
      return queryClient.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const { button, confirmDialog } = useCancel(() => companyId);
  const money = (x) => formatMoney(x, locale);
  if (isPending)
    return (
      <Panel className="grid h-24 place-items-center">
        <Spinner label={tc("loading")} />
      </Panel>
    );
  if (isError) return <Panel className="text-danger p-5 text-sm">{errorMessage(error)}</Panel>;
  if (!data.canBuy) return null;
  const days = Number(v.days);
  return (
    <div className="flex flex-col gap-4">
      <Panel>
        <PanelHeader title={t("companyTitle")} description={t("companyText", { now: tp(`levels.${data.listing}`), set: tp(`levels.${data.cleanyListing}`), wallet: money(data.wallet) })} />
        {canManage && (
          <form
            className="grid gap-3 p-5 sm:grid-cols-[10rem_8rem_1fr_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              give.mutate({ id: companyId, level: v.level, days, note: v.note.trim() });
            }}
          >
            <Field label={t("level")} htmlFor={`pr-level-${companyId}`}>
              <Select id={`pr-level-${companyId}`} value={v.level} onChange={(e) => setV((x) => ({ ...x, level: e.target.value }))}>
                {["featured", "premium"].map((l) => (
                  <option key={l} value={l}>
                    {tp(`levels.${l}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("days")} htmlFor={`pr-days-${companyId}`}>
              <Input id={`pr-days-${companyId}`} type="number" inputMode="numeric" min={1} max={366} value={v.days} onChange={(e) => setV((x) => ({ ...x, days: e.target.value }))} />
            </Field>
            <Field label={t("note")} htmlFor={`pr-note-${companyId}`}>
              <Input id={`pr-note-${companyId}`} maxLength={500} value={v.note} onChange={(e) => setV((x) => ({ ...x, note: e.target.value }))} placeholder={t("notePlaceholder")} />
            </Field>
            <Button type="submit" loading={give.isPending} disabled={!(days >= 1 && days <= 366)}>
              <Gift className="size-4" aria-hidden />
              {t("give")}
            </Button>
          </form>
        )}
      </Panel>
      <PromotionTable title={tp("current")} empty={tp("noneCurrent")} items={data.current} day={day} money={money} actions={canManage ? button : undefined} />
      {data.past.length > 0 && <PromotionTable title={tp("past")} empty={tp("nonePast")} items={data.past} day={day} money={money} />}
      {confirmDialog}
    </div>
  );
}

/** Partners -> Promotions: the prices companies pay, and every company's promotions */
export function PromotionsView() {
  const t = useTranslations("partners.promotions");
  const tp = useTranslations("company.promotion");
  const tc = useTranslations("common");
  const locale = useLocale();
  const day = useDay();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("companies.manage");
  const [status, setStatus] = useState("running");
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: [...KEY, "list", status], queryFn: () => api.list(status) });
  const { button, confirmDialog } = useCancel((p) => p.company.id);
  const money = (x) => formatMoney(x, locale);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Prices canManage={canManage} />
      {data && (
        <p className="text-muted mb-3 text-[13px]">{t("totals", { running: data.totals.running, upcoming: data.totals.upcoming, paid: money(data.totals.paid30) })}</p>
      )}
      <div className="mb-3">
        <StatusTabs label={t("title")} value={status} onChange={setStatus} options={["running", "upcoming", "past", "all"].map((s) => ({ value: s, label: t(`tabs.${s}`) }))} />
      </div>
      {isPending ? (
        <Panel className="grid h-32 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      ) : isError ? (
        <Panel>
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        </Panel>
      ) : (
        <PromotionTable
          title={t(`tabs.${status}`)}
          empty={t("none")}
          items={data.items}
          day={day}
          money={money}
          actions={canManage ? button : undefined}
          company={(p) => (
            <Link href={`/companies/${p.company.id}`} className="text-brand-strong font-medium hover:underline">
              {locale === "ar" ? p.company.nameAr || p.company.nameEn : p.company.nameEn}
            </Link>
          )}
        />
      )}
      {confirmDialog}
      <p className="text-muted mt-4 flex items-start gap-2 text-[13px]">
        <Megaphone className="mt-0.5 size-4 shrink-0" aria-hidden />
        {tp("howItWorks")}
      </p>
    </>
  );
}

/** The four prices (QAR): Featured and Premium, a week and a month */
function Prices({ canManage }) {
  const t = useTranslations("partners.promotions");
  const tp = useTranslations("company.promotion");
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: [...KEY, "prices"], queryFn: api.prices });
  const [v, setV] = useState(null);
  useEffect(() => {
    if (data) setV({ featured: { ...data.featured }, premium: { ...data.premium } });
  }, [data]);
  const save = useMutation({
    mutationFn: api.savePrices,
    onSuccess: (fresh) => {
      queryClient.setQueryData([...KEY, "prices"], fresh);
      toast.success(t("pricesSaved"));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!v) return null;
  const set = (level, period) => (e) => setV((x) => ({ ...x, [level]: { ...x[level], [period]: e.target.value } }));
  const body = { featured: { week: Number(v.featured.week), month: Number(v.featured.month) }, premium: { week: Number(v.premium.week), month: Number(v.premium.month) } };
  const valid = Object.values(body).every((p) => Object.values(p).every((n) => Number.isFinite(n) && n >= 0));
  return (
    <Panel className="mb-5">
      <PanelHeader title={t("prices")} description={t("pricesText")} />
      <form
        className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(body);
        }}
      >
        {["featured", "premium"].flatMap((level) =>
          ["week", "month"].map((period) => (
            <Field key={`${level}-${period}`} label={`${tp(`levels.${level}`)} · ${tp(`periods.${period}`)}`} htmlFor={`pp-${level}-${period}`}>
              <Input id={`pp-${level}-${period}`} type="number" inputMode="decimal" min={0} step="0.01" dir="ltr" disabled={!canManage} value={v[level][period]} onChange={set(level, period)} />
            </Field>
          )),
        )}
        {canManage && (
          <Button type="submit" loading={save.isPending} disabled={!valid}>
            {t("savePrices")}
          </Button>
        )}
      </form>
    </Panel>
  );
}
