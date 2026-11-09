"use client";

import { useTranslations } from "next-intl";
import { Hammer } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/ui/panel";

/**
 * A page whose section isn't built yet: what it will do, from messages comingSoonDetails.<navKey>.
 * `area="company"`: a company's page (messages company.nav.items / company.comingSoonDetails).
 */
export function ComingSoon({ navKey, area }) {
  const t = useTranslations();
  const prefix = area === "company" ? "company." : "";
  const section = t(`${prefix}nav.items.${navKey}`);
  const details = t.has(`${prefix}comingSoonDetails.${navKey}`) ? t(`${prefix}comingSoonDetails.${navKey}`) : null;
  return (
    <>
      <PageHeader title={section} />
      <Panel className="overflow-hidden p-0">
        <div className="flex flex-col items-start gap-5 p-8 sm:flex-row sm:items-center">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gold-soft text-brand">
            <Hammer className="size-6" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand">{t("comingSoon.phase")}</p>
            <h2 className="mt-1 text-xl font-bold">{t("comingSoon.title", { section })}</h2>
            <p className="mt-1 text-sm text-muted">{t("comingSoon.description")}</p>
          </div>
        </div>
        {details && (
          <div className="border-t border-line bg-paper/60 px-8 py-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{t("comingSoon.what")}</p>
            <p className="mt-1.5 max-w-3xl text-[14.5px] leading-7">{details}</p>
          </div>
        )}
      </Panel>
    </>
  );
}
