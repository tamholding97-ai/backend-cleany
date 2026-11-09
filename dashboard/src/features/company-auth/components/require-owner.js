"use client";

import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { StateMessage } from "@/components/ui/state-message";
import { useCompanyAuth } from "../company-auth-provider";

/** A page only the company's owner opens (the logins, the wallet's money); a manager sees why not */
export function RequireOwner({ children }) {
  const { isOwner } = useCompanyAuth();
  const t = useTranslations("company.forbidden");
  if (isOwner) return children;
  return (
    <Panel>
      <StateMessage icon={Lock} title={t("title")} description={t("ownerOnly")} />
    </Panel>
  );
}
