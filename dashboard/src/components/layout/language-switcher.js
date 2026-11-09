"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { cn } from "@/lib/cn";

/** English <-> Arabic. Not shown when the project has one language (i18n/routing.js). */
export function LanguageSwitcher({ className }) {
  const locale = useLocale();
  const t = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const next = routing.locales.find((l) => l !== locale);

  if (!next) return null;
  return (
    <button
      type="button"
      lang={next}
      disabled={pending}
      onClick={() => startTransition(() => router.replace(pathname, { locale: next }))}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition-colors hover:border-brand/40 disabled:opacity-60",
        className,
      )}
    >
      {pending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
      {t("switchLanguage")}
    </button>
  );
}
