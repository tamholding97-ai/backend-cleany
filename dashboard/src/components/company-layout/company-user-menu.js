"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, KeyRound, LogOut } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { Link } from "@/i18n/navigation";
import { shortName } from "@/lib/initials";

/** The signed-in company login in the top bar: its company, Password & sign-in, and Log out. */
export function CompanyUserMenu() {
  const t = useTranslations();
  const locale = useLocale();
  const { user, company, logout } = useCompanyAuth();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event) => ref.current && !ref.current.contains(event.target) && setOpen(false);
    const onKey = (event) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-[13.5px] hover:bg-paper focus-visible:bg-paper focus-visible:outline-none";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t("company.auth.accountMenu")}
        className="flex cursor-pointer items-center gap-2.5 rounded-full py-1 pe-2 ps-1 transition-colors hover:bg-ink/5"
      >
        <Avatar name={user?.name || user?.email} variant="solid" />
        <div className="hidden text-start leading-tight sm:block">
          <p className="text-[13px] font-bold">{user?.name ? <bdi>{shortName(user.name, locale)}</bdi> : t(`company.roles.${user?.role ?? "owner"}`)}</p>
          <p className="max-w-[180px] truncate text-xs text-muted">{(locale === "ar" ? company?.nameAr || company?.nameEn : company?.nameEn) || company?.ref}</p>
        </div>
        <ChevronDown className="size-4 text-muted" aria-hidden />
      </button>

      {open && (
        <div id={menuId} role="menu" className="absolute end-0 top-full z-40 mt-2 w-64 rounded-xl border border-line bg-surface p-1.5 shadow-lg">
          <div className="border-b border-line px-3 pb-2.5 pt-1.5">
            <p className="truncate text-[13px] font-bold">{user?.name ? <bdi>{user.name}</bdi> : t(`company.roles.${user?.role ?? "owner"}`)}</p>
            <p className="truncate text-xs text-muted" dir="ltr">{user?.email}</p>
          </div>
          <div className="pt-1.5">
            <Link href="/company/security" role="menuitem" className={item} onClick={() => setOpen(false)}>
              <KeyRound className="size-4 text-muted" aria-hidden />
              {t("company.nav.items.security")}
            </Link>
            <button type="button" role="menuitem" className={`${item} text-danger`} onClick={() => logout()}>
              <LogOut className="size-4 rtl:rotate-180" aria-hidden />
              {t("company.nav.logOut")}
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
