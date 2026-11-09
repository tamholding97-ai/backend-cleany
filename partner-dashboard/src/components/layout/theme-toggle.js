"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FEATURES } from "@/lib/features";

// Light / dark: "system" (the computer's setting, the default), "light" or "dark", kept per browser.
const KEY = "app.theme";
const ORDER = ["system", "light", "dark"];
const ICONS = { system: Monitor, light: Sun, dark: Moon };

/** Runs before the page paints (see the root layout): applies the saved theme. */
export const THEME_SCRIPT = FEATURES.darkMode
  ? `try{var t=localStorage.getItem("${KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`
  : `document.documentElement.dataset.theme="light"`;

function apply(theme) {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

/** The top bar's button: system -> light -> dark. Hidden when the project has no dark mode. */
export function ThemeToggle() {
  const t = useTranslations("theme");
  const [theme, setTheme] = useState("system");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {}
  }, []);
  if (!FEATURES.darkMode) return null;
  const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
  const Icon = ICONS[theme];
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t("label", { theme: t(theme) })}
      tooltip={t("label", { theme: t(theme) })}
      onClick={() => {
        setTheme(next);
        apply(next);
        try {
          if (next === "system") localStorage.removeItem(KEY);
          else localStorage.setItem(KEY, next);
        } catch {}
      }}
    >
      <Icon className="size-4" />
    </Button>
  );
}
