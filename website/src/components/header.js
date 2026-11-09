"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Menu, X } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { cn } from "@/lib/cn";
import { hrefOf, MENU } from "@/lib/links";

/** The top bar: the brand, the menu (a drawer on phones) and the language switch. */
export function Header({ brand }) {
  const t = useTranslations("nav");
  const locale = useLocale();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const other = routing.locales.find((l) => l !== locale);
  const isActive = (href) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const links = MENU.map((key) => {
    const href = hrefOf(key);
    return (
      <Link
        key={key}
        href={href}
        aria-current={isActive(href) ? "page" : undefined}
        className={cn("rounded-full px-4 py-2 font-semibold transition-colors", isActive(href) ? "bg-brand-soft text-brand-strong" : "text-ink hover:text-brand")}
      >
        {t(key)}
      </Link>
    );
  });
  const language = other && (
    <Link href={pathname} locale={other} lang={other} className="border-line text-ink hover:border-brand/50 rounded-full border px-4 py-2 text-sm font-semibold">
      {t("language")}
    </Link>
  );

  return (
    <header className="bg-paper/90 border-line sticky top-0 z-40 border-b backdrop-blur">
      <a href="#main" className="bg-brand sr-only rounded-md px-3 py-2 text-white focus:not-sr-only focus:absolute focus:start-4 focus:top-3">
        {t("skip")}
      </a>
      <div className="mx-auto flex h-18 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        {brand}
        <nav className="hidden items-center gap-1 md:flex" aria-label={t("menu")}>
          {links}
        </nav>
        <div className="flex items-center gap-2">
          <span className="hidden md:block">{language}</span>
          <button
            type="button"
            className="text-ink hover:bg-brand-soft grid size-10 place-items-center rounded-full md:hidden"
            aria-label={open ? t("close") : t("menu")}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X className="size-6" /> : <Menu className="size-6" />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobile-menu" className="border-line flex flex-col gap-1 border-t px-4 py-3 md:hidden" aria-label={t("menu")}>
          {links}
          {language && <div className="pt-2">{language}</div>}
        </nav>
      )}
    </header>
  );
}
