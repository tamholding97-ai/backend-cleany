"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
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
        <main className="mx-auto w-full max-w-[1680px] px-4 py-5 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
