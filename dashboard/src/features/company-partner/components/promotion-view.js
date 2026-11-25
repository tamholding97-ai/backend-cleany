"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Crown, Megaphone, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { companyPartnerService } from "@/services/company-partner.service";

const KEY = ["company-promotion"];
const LEVELS = [
  { key: "premium", icon: Crown },
  { key: "featured", icon: Sparkles },
];
export const PROMOTION_TONE = { running: "success", upcoming: "brand", ended: "neutral", cancelled: "danger" };

/**
 * Promotion (25 November 2026): Featured or Premium for a week or a month puts the company and its services above the
 * others in the customer app until it ends, by itself; paid from the main wallet. Seen with the wallet; bought by the
 * logins that spend its money (the owner, accounts).
 */
export function PromotionView() {
  const t = useTranslations("company.promotion");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useCompanyErrorMessage();
  const { allows } = useCompanyAuth();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: [...KEY, locale], queryFn: companyPartnerService.promotion });
  const buy = useMutation({
    mutationFn: companyPartnerService.buyPromotion,
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: KEY }), queryClient.invalidateQueries({ queryKey: ["company-wallets"] })]),
  });
  const money = (v) => formatMoney(v, locale);
  const day = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

  const header = <PageHeader title={t("title")} description={t("description")} />;
  if (isPending)
    return (
      <>
        {header}
        <Panel className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      </>
    );
  if (isError || !data)
    return (
      <>
        {header}
        <Panel>
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        </Panel>
      </>
    );
  if (!data.canBuy)
    return (
      <>
        {header}
        <Panel>
          <StateMessage icon={Megaphone} title={t("cleanyTitle")} description={t("cleanyText")} />
        </Panel>
      </>
    );

  const mayBuy = allows ? allows("money") : true;
  const running = data.current.filter((p) => p.status === "running");
  const until = running.length ? running.reduce((a, b) => (a.endsAt > b.endsAt ? a : b)).endsAt : null;

  const purchase = async (level, period) => {
    const price = data.prices[level][period];
    const ok = await confirm({
      title: t("confirm.title", { level: t(`levels.${level}`), days: data.periods[period] }),
      description:
        data.wallet < price
          ? t("confirm.low", { price: money(price), wallet: money(data.wallet) })
          : t("confirm.text", { price: money(price), wallet: money(data.wallet - price), days: data.periods[period] }),
      confirmLabel: t("confirm.button", { price: money(price) }),
    });
    if (!ok) return;
    buy.mutate(
      { level, period },
      { onSuccess: (p) => toast.success(t("bought", { level: t(`levels.${p.level}`), date: day(p.endsAt) })), onError: (e) => toast.error(errorMessage(e)) },
    );
  };

  return (
    <>
      {header}
      {/* How it shows now */}
      <Panel className="mb-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-muted text-[13px]">{t("now")}</p>
            <p className="text-ink mt-1 flex items-center gap-2 text-lg font-semibold">
              {t(`levels.${data.listing}`)}
              {data.listing !== "standard" && <Badge tone="success">{t("onTop")}</Badge>}
            </p>
            {until && <p className="text-muted mt-1 text-[13px]">{t("until", { date: day(until) })}</p>}
          </div>
          <div className="text-end">
            <p className="text-muted text-[13px]">{t("wallet")}</p>
            <p className="text-ink mt-1 text-lg font-semibold tabular-nums">{money(data.wallet)}</p>
            <Link href="/company/wallet" className="text-brand text-[13px] font-medium hover:underline">
              {t("addFunds")}
            </Link>
          </div>
        </div>
        {!data.live && <p className="bg-warning-soft/60 text-warning mt-4 rounded-xl px-4 py-3 text-[13.5px]">{t("notLive")}</p>}
      </Panel>

      {/* What to buy */}
      <div className="mb-5 grid gap-4 md:grid-cols-2">
        {LEVELS.map(({ key, icon: Icon }) => (
          <Panel key={key} className={cn("flex flex-col p-5", key === "premium" && "border-brand/40")}>
            <div className="flex items-center gap-3">
              <span className="bg-brand/10 text-brand grid size-10 place-items-center rounded-full">
                <Icon className="size-5" aria-hidden />
              </span>
              <div>
                <h2 className="text-ink text-[16px] font-semibold">{t(`levels.${key}`)}</h2>
                <p className="text-muted text-[13px]">{t(`about.${key}`)}</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {["week", "month"].map((period) => (
                <Button key={period} variant={period === "month" ? "primary" : "secondary"} disabled={!mayBuy || buy.isPending} onClick={() => purchase(key, period)} className="h-auto flex-col py-3">
                  <span className="text-[13px] font-medium">{t(`periods.${period}`)}</span>
                  <span className="text-[15px] font-semibold tabular-nums">{money(data.prices[key][period])}</span>
                </Button>
              ))}
            </div>
          </Panel>
        ))}
      </div>
      <p className="text-muted mb-5 text-[13px]">{mayBuy ? t("howItWorks") : t("noMoney")}</p>

      <PromotionTable title={t("current")} empty={t("noneCurrent")} items={data.current} day={day} money={money} />
      <div className="h-5" />
      <PromotionTable title={t("past")} empty={t("nonePast")} items={data.past} day={day} money={money} />
      {confirmDialog}
    </>
  );
}

/** A list of promotions: level, when, price, how it came, status (shared with Cleany's side) */
export function PromotionTable({ title, empty, items, day, money, actions, company }) {
  const t = useTranslations("company.promotion");
  return (
    <Panel>
      <PanelHeader title={title} />
      {items.length === 0 ? (
        <p className="text-muted px-5 py-6 text-[13.5px]">{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>{t("columns.ref")}</Th>
                {company && <Th>{t("columns.company")}</Th>}
                <Th>{t("columns.level")}</Th>
                <Th>{t("columns.from")}</Th>
                <Th>{t("columns.to")}</Th>
                <Th>{t("columns.price")}</Th>
                <Th>{t("columns.status")}</Th>
                {actions && <Th />}
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <Td className="font-medium tabular-nums">{p.ref}</Td>
                  {company && <Td>{company(p)}</Td>}
                  <Td>{t(`levels.${p.level}`)}</Td>
                  <Td className="whitespace-nowrap text-[13px]">{day(p.startsAt)}</Td>
                  <Td className="whitespace-nowrap text-[13px]">{day(p.endsAt)}</Td>
                  <Td className="whitespace-nowrap tabular-nums">{p.source === "cleany" ? t("free") : money(p.price)}</Td>
                  <Td>
                    <Badge tone={PROMOTION_TONE[p.status]}>{t(`statuses.${p.status}`)}</Badge>
                    {p.cancelReason && <span className="text-muted block text-[12px]">{p.cancelReason}</span>}
                  </Td>
                  {actions && <Td className="text-end">{actions(p)}</Td>}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </Panel>
  );
}
