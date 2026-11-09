"use client";

import { useTranslations } from "next-intl";
import { Bell, Menu } from "lucide-react";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { usePathname } from "@/i18n/navigation";
import { findCompanyRoute } from "./company-nav-items";
import { CompanyUserMenu } from "./company-user-menu";

export function CompanyTopbar({ onMenu }) {
  const t = useTranslations();
  const pathname = usePathname();

  const { account } = useCompanyAuth();
  const unread = account?.unreadNotices ?? 0;
  const route = findCompanyRoute(pathname);
  const title = route
    ? t.has(`company.nav.titles.${route.key}`)
      ? t(`company.nav.titles.${route.key}`)
      : t(`company.nav.items.${route.key}`)
    : "";

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-topbar/95 px-4 backdrop-blur sm:px-6">
      <button
        type="button"
        className="grid size-9 place-items-center rounded-full text-ink hover:bg-ink/5 lg:hidden"
        onClick={onMenu}
        aria-label={t("common.openMenu")}
      >
        <Menu className="size-5" />
      </button>
      <h1 className="truncate text-[15px] font-bold">{title}</h1>

      <div className="ms-auto flex items-center gap-3">
        <ThemeToggle />
        <LanguageSwitcher />
        <button
          type="button"
          aria-label={t("common.notifications")}
          className="relative grid size-9 place-items-center rounded-full bg-brand-soft/70 text-brand transition-colors hover:bg-brand-soft"
        >
          <Bell className="size-[17px]" />
          {unread > 0 && <span className="absolute end-2 top-2 size-2 rounded-full bg-gold ring-2 ring-topbar" aria-hidden />}
        </button>
        <div className="h-7 w-px bg-line" aria-hidden />
        <CompanyUserMenu />
      </div>
    </header>
  );
}
