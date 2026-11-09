"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

const COLLAPSE_KEY = "up_sidebar_collapsed";

export function AppShell({ children }) {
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
      <Sidebar
        open={menuOpen}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
        onNavigate={() => setMenuOpen(false)}
      />
      {menuOpen && <div className="fixed inset-0 z-30 bg-ink/40 lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden />}
      <div className={cn("transition-[padding] duration-200", collapsed ? "lg:ps-20" : "lg:ps-64")}>
        <Topbar onMenu={() => setMenuOpen(true)} />
        <main className="mx-auto w-full max-w-[1680px] px-4 py-5 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
