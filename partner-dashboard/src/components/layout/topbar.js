"use client";

import { useTranslations } from "next-intl";
import { Bell, Menu } from "lucide-react";
import { useAuth } from "@/features/auth/auth-provider";
import { usePathname } from "@/i18n/navigation";
import { LanguageSwitcher } from "./language-switcher";
import { ThemeToggle } from "./theme-toggle";
import { findRoute } from "./nav-items";
import { UserMenu } from "./user-menu";

export function Topbar({ onMenu }) {
  const t = useTranslations();
  const pathname = usePathname();

  const { account } = useAuth();
  const unread = account?.unreadNotices ?? 0;
  const route = findRoute(pathname);
  const title = route
    ? t.has(`nav.titles.${route.key}`)
      ? t(`nav.titles.${route.key}`)
      : t(`nav.items.${route.key}`)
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
        <UserMenu />
      </div>
    </header>
  );
}
