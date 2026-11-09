import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChevronDown } from "lucide-react";
import { PageHero, Section } from "@/components/page";
import { pageOn } from "@/config/site";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "faq" });
  return pageMetadata(locale, "faq", { title: t("title"), description: t("intro") });
}

export default async function FaqPage({ params }) {
  if (!pageOn("faq")) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("faq");
  const items = t.raw("items");
  // Structured data: search engines can show the questions and answers directly
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })),
  };
  return (
    <>
      <PageHero title={t("title")} intro={t("intro")} />
      <Section className="max-w-3xl">
        {/* Native details / summary: opens without any JavaScript */}
        <div className="flex flex-col gap-3">
          {items.map((i) => (
            <details key={i.q} className="group border-line bg-surface rounded-[var(--radius-card)] border">
              <summary className="text-ink flex items-center justify-between gap-4 px-5 py-4 font-bold [&::-webkit-details-marker]:hidden">
                {i.q}
                <ChevronDown className="text-muted size-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <p className="text-muted px-5 pb-5">{i.a}</p>
            </details>
          ))}
        </div>
      </Section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </>
  );
}
