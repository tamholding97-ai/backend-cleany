"use client";

import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { StateMessage } from "@/components/ui/state-message";
import { useAuth } from "../auth-provider";

// Page-level gate. Shows a "no access" state instead of a page that would only fail to load.
// `superAdmin`: only the super admin role (the Super Admin section), whatever the permissions.
export function RequirePermission({ permission, superAdmin = false, children }) {
  const { can, isSuperAdmin } = useAuth();
  const t = useTranslations("forbidden");

  if (superAdmin ? isSuperAdmin : can(permission)) return children;
  return (
    <Panel>
      <StateMessage icon={Lock} title={t("title")} description={t(superAdmin ? "superAdminOnly" : "description")} />
    </Panel>
  );
}
