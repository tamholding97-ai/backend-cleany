import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { buttonClass, Section } from "@/components/page";
import { pageOn } from "@/config/site";
import { Link } from "@/i18n/navigation";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return pageMetadata(locale, "home");
}

export default async function HomePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("home");
  const highlights = t.raw("highlights");
  return (
    <>
      <section className="from-brand-soft to-paper bg-gradient-to-b">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28">
          <p className="text-brand-strong mb-3 text-sm font-bold tracking-widest uppercase">{t("eyebrow")}</p>
          <h1 className="text-ink max-w-3xl text-4xl leading-tight font-extrabold tracking-tight sm:text-6xl">{t("title")}</h1>
          <p className="text-muted mt-6 max-w-2xl text-lg sm:text-xl">{t("subtitle")}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            {pageOn("contact") && (
              <Link href="/contact" className={buttonClass()}>
                {t("primary")}
                <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
              </Link>
            )}
            {pageOn("services") && (
              <Link href="/services" className={buttonClass("secondary")}>
                {t("secondary")}
              </Link>
            )}
          </div>
        </div>
      </section>

      <Section>
        <h2 className="text-ink mb-8 text-3xl font-extrabold">{t("highlightsTitle")}</h2>
        <ul className="grid gap-5 md:grid-cols-3">
          {highlights.map((h) => (
            <li key={h.title} className="border-line bg-surface rounded-[var(--radius-card)] border p-6">
              <CheckCircle2 className="text-brand mb-3 size-7" aria-hidden />
              <h3 className="text-ink text-lg font-bold">{h.title}</h3>
              <p className="text-muted mt-2">{h.text}</p>
            </li>
          ))}
        </ul>
      </Section>

      {pageOn("contact") && (
        <Section>
          <div className="bg-brand rounded-[var(--radius-card)] px-6 py-12 text-center text-white sm:px-12">
            <h2 className="text-3xl font-extrabold">{t("ctaTitle")}</h2>
            <p className="mx-auto mt-3 max-w-xl text-white/85">{t("ctaText")}</p>
            <Link href="/contact" className="text-brand-strong mt-6 inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 font-bold hover:bg-white/90">
              {t("primary")}
              <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
            </Link>
          </div>
        </Section>
      )}
    </>
  );
}
