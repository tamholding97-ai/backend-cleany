import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHero, Paragraphs, Section } from "@/components/page";
import { pageOn } from "@/config/site";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "about" });
  return pageMetadata(locale, "about", { title: t("title"), description: t("intro") });
}

export default async function AboutPage({ params }) {
  if (!pageOn("about")) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("about");
  return (
    <>
      <PageHero title={t("title")} intro={t("intro")} />
      <Section className="grid gap-12 lg:grid-cols-[1.3fr_1fr]">
        <Paragraphs text={t("story")} className="text-ink text-lg" />
        <div>
          <h2 className="text-ink mb-4 text-2xl font-extrabold">{t("valuesTitle")}</h2>
          <ul className="flex flex-col gap-4">
            {t.raw("values").map((v) => (
              <li key={v.title} className="border-line bg-surface rounded-[var(--radius-card)] border p-5">
                <h3 className="text-ink font-bold">{v.title}</h3>
                <p className="text-muted mt-1">{v.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </Section>
    </>
  );
}
