"use client";

import { useTranslations } from "next-intl";
import { Hammer } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/ui/panel";
import { StateMessage } from "@/components/ui/state-message";

export function ComingSoon({ navKey }) {
  const t = useTranslations();
  const section = t(`nav.items.${navKey}`);
  return (
    <>
      <PageHeader title={section} />
      <Panel>
        <StateMessage icon={Hammer} title={t("comingSoon.title", { section })} description={t("comingSoon.description")} />
      </Panel>
    </>
  );
}
