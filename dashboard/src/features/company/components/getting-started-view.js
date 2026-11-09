"use client";

import { useLocale, useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { ActivationChecklist } from "./checklist";

/** Until Cleany activates the company: where it stands, step by step (the application, the agreement and
 * funding the wallet are built in the Partners and Wallets sections). */
export function GettingStartedView() {
  const t = useTranslations("company");
  const locale = useLocale();
  const { account } = useCompanyAuth();
  const { checklist, company } = account;
  const tone = checklist.declined ? "declined" : checklist.suspended ? "suspended" : checklist.ready ? "ready" : checklist.activated ? "active" : "pending";

  return (
    <>
      <PageHeader title={t("gettingStarted.title")} description={t("gettingStarted.description")} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHeader title={t("gettingStarted.steps")} description={t(`gettingStarted.state.${tone}`)} />
          <div className="p-6">
            <ActivationChecklist checklist={checklist} locale={locale} />
          </div>
        </Panel>
        <div className="flex flex-col gap-5">
          <Panel className="p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{t("gettingStarted.yourCompany")}</p>
            <p className="font-display mt-1 text-lg font-bold">{(locale === "ar" ? company.nameAr || company.nameEn : company.nameEn) || t("unnamed")}</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13.5px]">
              <dt className="text-muted">{t("gettingStarted.ref")}</dt>
              <dd dir="ltr" className="text-end rtl:text-start">{company.ref}</dd>
              <dt className="text-muted">{t("gettingStarted.application")}</dt>
              <dd className="text-end rtl:text-start">{t(`partnerStatus.${company.partnerStatus}`)}</dd>
              <dt className="text-muted">{t("gettingStarted.account")}</dt>
              <dd className="text-end rtl:text-start">{t(`accountStatus.${company.accountStatus}`)}</dd>
            </dl>
          </Panel>
          <Panel className="p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand">{t("gettingStarted.howTitle")}</p>
            <p className="mt-1.5 text-[14px] leading-7">{t("gettingStarted.how")}</p>
          </Panel>
        </div>
      </div>
    </>
  );
}
