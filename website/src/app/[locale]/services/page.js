import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, Sparkles } from "lucide-react";
import { PageHero, Section } from "@/components/page";
import { pageOn } from "@/config/site";
import { Link } from "@/i18n/navigation";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "services" });
  return pageMetadata(locale, "services", { title: t("title"), description: t("intro") });
}

export default async function ServicesPage({ params }) {
  if (!pageOn("services")) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("services");
  return (
    <>
      <PageHero title={t("title")} intro={t("intro")} />
      <Section>
        <ul className="grid gap-5 sm:grid-cols-2">
          {t.raw("items").map((s) => (
            <li key={s.title} className="border-line bg-surface flex flex-col rounded-[var(--radius-card)] border p-6">
              <Sparkles className="text-gold mb-3 size-7" aria-hidden />
              <h2 className="text-ink text-xl font-bold">{s.title}</h2>
              <p className="text-muted mt-2 flex-1">{s.text}</p>
              {pageOn("contact") && (
                <Link href="/contact" className="text-brand mt-4 inline-flex items-center gap-1 font-bold hover:underline">
                  {t("ask")}
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
