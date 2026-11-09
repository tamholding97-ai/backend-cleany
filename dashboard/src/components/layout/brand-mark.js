"use client";

import { useTranslations } from "next-intl";
import { BRAND_LOGO } from "@/lib/brand";
import { cn } from "@/lib/cn";

/** The app's champagne sparkle (the collapsed menu, small places) */
export function BrandBadge({ className }) {
  // eslint-disable-next-line @next/next/no-img-element -- a small local file, no optimisation needed
  return <img src={BRAND_LOGO} alt="" aria-hidden width={40} height={40} className={cn("size-10 shrink-0 rounded-[12px]", className)} />;
}

/**
 * The Cleany wordmark in champagne (the logo's shape filled with the champagne gradient, never blue) and,
 * under it, what this is (`tagline`, or messages brand.tagline). `compact`: the sparkle only.
 */
export function BrandMark({ className, inverted = false, compact = false, tagline }) {
  const t = useTranslations("brand");
  if (compact) return <BrandBadge className={className} />;
  return (
    <span className={cn("inline-flex flex-col items-start gap-0.5", className)}>
      <span role="img" aria-label={t("name")} className="cleany-wordmark h-9" />
      <span className={cn("ps-1 text-[11px] font-semibold uppercase tracking-[0.14em]", inverted ? "text-white/55" : "text-muted")}>{tagline ?? t("tagline")}</span>
    </span>
  );
}
