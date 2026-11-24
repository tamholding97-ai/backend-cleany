"use client";

import { ArrowRight, BadgePercent, Bell, CircleCheck, CircleDashed, Wallet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { ActivationChecklist } from "./checklist";
import { ShopOverview } from "./shop-overview";

function Tile({ icon: Icon, label, value, sub }) {
  return (
    <Panel className="p-5">
      <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">
        <Icon className="size-4" aria-hidden />
        {label}
      </p>
      <p className="font-display mt-3 text-[28px] font-bold leading-none tabular-nums">{value}</p>
      {sub && <p className="mt-2 text-[13px] text-muted">{sub}</p>}
    </Panel>
  );
}

/** The company's home: who and where it stands, its wallet and the order fee; orders come with the Bookings section. */
export function OverviewView() {
  const t = useTranslations("company");
  const locale = useLocale();
  const { account, user, allows } = useCompanyAuth();
  const { company, checklist, visible } = account;
  const name = (locale === "ar" ? company.nameAr || company.nameEn : company.nameEn) || t("unnamed");

  return (
    <>
      <PageHeader title={t("overview.hello", { name: user.name || name })} description={t("overview.description")} />

      <Panel className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
        <div className="min-w-0">
          <p className="font-display truncate text-xl font-bold">{name}</p>
          <p className="text-[13px] text-muted" dir="ltr">
            {company.ref}
          </p>
        </div>
        <div className="ms-auto flex flex-wrap gap-2">
          <span className="rounded-full border border-line bg-paper px-3 py-1 text-[12.5px] font-semibold">{t(`accountStatus.${company.accountStatus}`)}</span>
          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-semibold", visible ? "bg-success-soft text-success" : "bg-warning-soft text-warning")}>
            {visible ? <CircleCheck className="size-3.5" aria-hidden /> : <CircleDashed className="size-3.5" aria-hidden />}
            {visible ? t("overview.visible") : t("overview.notVisible")}
          </span>
        </div>
      </Panel>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {/* Cleany's own company has no wallet and pays no order fee */}
        {company.kind !== "cleany" && allows("walletView") && <Tile icon={Wallet} label={t("overview.balance")} value={formatMoney(company.balance, locale)} sub={account.pendingDeposits ? t("overview.pendingDeposits", { count: account.pendingDeposits }) : t("overview.balanceSub")} />}
        {company.kind !== "cleany" && <Tile icon={BadgePercent} label={t("overview.fee")} value={`${company.commissionPct}%`} sub={t("overview.feeSub")} />}
        <Tile icon={Bell} label={t("overview.notices")} value={account.unreadNotices} sub={t("overview.noticesSub")} />
      </div>

      {!checklist.activated && company.kind !== "cleany" && (
        <Panel className="mt-5">
          <PanelHeader
            title={t("gettingStarted.title")}
            description={t("gettingStarted.short")}
            actions={
              <Link href="/company/getting-started" className="inline-flex h-9 items-center gap-1.5 rounded-full btn-champ px-4 text-[13px] font-semibold text-[#1e1914]">
                {t("gettingStarted.open")}
                <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
              </Link>
            }
          />
          <div className="p-5">
            <ActivationChecklist checklist={checklist} locale={locale} compact />
          </div>
        </Panel>
      )}

      {/* Cleany Mart: a partner that runs a shop gets its shop's overview (Cleany's own shop is kept in the main dashboard) */}
      {company.shop && company.kind !== "cleany" && <ShopOverview />}

      <Panel className="mt-5 p-5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand">{t("overview.nextTitle")}</p>
        <p className="mt-1.5 max-w-3xl text-[14.5px] leading-7">{t("overview.next")}</p>
      </Panel>
    </>
  );
}
