"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { StateMessage } from "@/components/ui/state-message";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { findCompanyRoute } from "./company-nav-items";
import { CompanySidebar } from "./company-sidebar";
import { CompanyTopbar } from "./company-topbar";

const COLLAPSE_KEY = "up_sidebar_collapsed";

/** The company area's frame: its own menu and top bar, the same look as Cleany's side */
export function CompanyAppShell({ children }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {}
  }, []);

  const toggleCollapse = () =>
    setCollapsed((value) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, value ? "0" : "1");
      } catch {}
      return !value;
    });

  return (
    <div className="min-h-dvh">
      <CompanySidebar
        open={menuOpen}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
        onNavigate={() => setMenuOpen(false)}
      />
      {menuOpen && <div className="fixed inset-0 z-30 bg-ink/40 lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden />}
      <div className={cn("transition-[padding] duration-200", collapsed ? "lg:ps-20" : "lg:ps-64")}>
        <CompanyTopbar onMenu={() => setMenuOpen(true)} />
        <main className="mx-auto w-full max-w-[1680px] px-4 py-5 sm:px-6">
          <RoleGate>{children}</RoleGate>
        </main>
      </div>
    </div>
  );
}

/** Mart step 5: a page the login's role doesn't open (its menu item's `area`) says why, instead of failing calls */
function RoleGate({ children }) {
  const t = useTranslations("company.forbidden");
  const locale = useLocale();
  const { allows, user, company } = useCompanyAuth();
  const route = findCompanyRoute(usePathname());
  // Mart step 6: a company that only runs a shop has no bookings, services or profile
  if (route?.services && company?.offersServices === false) {
    return (
      <Panel>
        <StateMessage icon={Lock} title={t("shopOnlyTitle")} description={t("shopOnly")} />
      </Panel>
    );
  }
  if (!route?.area || allows(route.area)) return children;
  return (
    <Panel>
      <StateMessage icon={Lock} title={t("roleTitle")} description={t("role", { role: user?.roleName?.[locale] ?? user?.roleName?.en ?? "" })} />
    </Panel>
  );
}
