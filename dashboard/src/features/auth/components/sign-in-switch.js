"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Building2, Sparkles } from "lucide-react";
import { CompanyLoginForm } from "@/features/company-auth/components/company-login-form";
import { cn } from "@/lib/cn";
import { LoginForm } from "./login-form";

// The last side chosen in this browser, so people pick it once
const KEY = "cleany.signIn.as";
const SIDES = [
  { key: "company", icon: Building2 },
  { key: "team", icon: Sparkles },
];

function savedSide() {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "team" || saved === "company" ? saved : null;
  } catch {
    return null;
  }
}

/**
 * The one sign-in page for everyone: a partner company (the Companies API) or Cleany's team (the Dashboard
 * API). `initial`: the side asked for in the address (?as=company / ?as=team), else the last one used here,
 * else Company. It renders in the browser only (behind SignedOutOnly), so reading storage first is safe.
 */
export function SignInSwitch({ initial }) {
  const t = useTranslations("auth.as");
  const [side, setSide] = useState(() => initial ?? savedSide() ?? "company");
  const id = useId();

  useEffect(() => {
    try {
      localStorage.setItem(KEY, side);
    } catch {}
  }, [side]);

  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label={t("label")} className="grid grid-cols-2 gap-1 rounded-full border border-line bg-paper/70 p-1">
        {SIDES.map(({ key, icon: Icon }) => {
          const active = side === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              id={`${id}-${key}`}
              aria-selected={active}
              aria-controls={`${id}-panel`}
              onClick={() => setSide(key)}
              className={cn(
                "flex h-9 items-center justify-center gap-2 rounded-full text-[13.5px] font-semibold transition-colors",
                active ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink",
              )}
            >
              <Icon className={cn("size-4", active ? "text-brand" : "text-muted")} aria-hidden />
              {t(key)}
            </button>
          );
        })}
      </div>
      <p className="-mt-2 text-[13px] text-muted">{t(`${side}Hint`)}</p>

      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${side}`}>
        {side === "company" ? <CompanyLoginForm key="company" /> : <LoginForm key="team" />}
      </div>
    </div>
  );
}
