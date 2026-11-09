"use client";

import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { StateMessage } from "@/components/ui/state-message";
import { useAuth } from "../auth-provider";

// Page-level gate: `ownerOnly` pages are for the company's owner (a manager sees why not)
export function RequirePermission({ ownerOnly = false, children }) {
  const { can } = useAuth();
  const t = useTranslations("forbidden");
  if (can({ ownerOnly })) return children;
  return (
    <Panel>
      <StateMessage icon={Lock} title={t("title")} description={t("ownerOnly")} />
    </Panel>
  );
}
