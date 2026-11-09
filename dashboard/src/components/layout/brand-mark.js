"use client";

import { useTranslations } from "next-intl";
import { BRAND_INITIALS, BRAND_LOGO } from "@/lib/brand";
import { cn } from "@/lib/cn";

export function BrandBadge({ className }) {
  if (BRAND_LOGO) {
    // eslint-disable-next-line @next/next/no-img-element -- a small local file, no optimisation needed
    return <img src={BRAND_LOGO} alt="" aria-hidden width={40} height={40} className={cn("size-10 shrink-0 rounded-full object-contain", className)} />;
  }
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-full bg-gold text-sm font-extrabold text-white shadow-[0_4px_12px_-4px_rgb(201_168_106/0.7)]",
        className,
      )}
    >
      {BRAND_INITIALS}
    </span>
  );
}

export function BrandMark({ className, inverted = false, compact = false }) {
  const t = useTranslations("brand");
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <BrandBadge />
      {!compact && (
        <span className="leading-tight">
          <span className={cn("block text-[15px] font-extrabold", inverted ? "text-white" : "text-ink")}>{t("name")}</span>
          <span className={cn("block text-xs", inverted ? "text-white/65" : "text-muted")}>{t("tagline")}</span>
        </span>
      )}
    </span>
  );
}
