import { getTranslations } from "next-intl/server";
import { BrandMark } from "@/components/layout/brand-mark";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { BRAND_PHOTO } from "@/lib/brand";

/** The signed-out layout: the Cleany team at work and the champagne wordmark on large screens, the form beside it. */
export async function AuthScreen({ title, subtitle, children }) {
  const t = await getTranslations("auth");

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {/* Brand side */}
      <aside
        className="relative hidden overflow-hidden bg-sidebar-to bg-cover bg-center p-12 text-white lg:flex lg:flex-col"
        style={{ backgroundImage: `linear-gradient(180deg, rgb(23 18 14 / 0.55) 0%, rgb(23 18 14 / 0.35) 40%, rgb(17 13 10 / 0.92) 100%), url(${BRAND_PHOTO})` }}
      >
        <BrandMark inverted />
        <div className="mt-auto max-w-md">
          <p className="mb-4 flex items-center gap-3 text-[12px] font-semibold uppercase tracking-[0.2em] text-gold-bright">
            <span className="h-px w-8 bg-gold" aria-hidden />
            {t("brandEyebrow")}
          </p>
          <p className="font-display text-[40px] font-bold leading-[1.05] tracking-tight">
            {t("brandLine")} <span className="text-champ">{t("brandLine2")}</span>
          </p>
          <p className="mt-4 text-white/70">{t("brandSub")}</p>
        </div>
      </aside>

      {/* Form side */}
      <main className="flex flex-col px-6 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <BrandMark className="lg:invisible" />
          <LanguageSwitcher />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-[28px] font-bold">{title}</h1>
          {subtitle && <p className="mb-8 mt-1 text-sm text-muted">{subtitle}</p>}
          {children}
        </div>
      </main>
    </div>
  );
}
