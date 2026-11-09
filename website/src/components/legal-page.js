import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { PageHero, Paragraphs, Section } from "@/components/page";
import { LEGAL_UPDATED, pageOn } from "@/config/site";
import { pageMetadata } from "@/lib/seo";

/** Privacy policy and Terms of use: the same page with different texts (messages privacy.* / terms.*). */
export const legalMetadata = (kind) =>
  async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: kind });
    return pageMetadata(locale, kind, { title: t("title") });
  };

export async function LegalPage({ params, kind }) {
  if (!pageOn(kind)) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations(kind);
  const format = await getFormatter();
  return (
    <>
      <PageHero title={t("title")} intro={t("updated", { date: format.dateTime(new Date(`${LEGAL_UPDATED}T00:00:00`), { dateStyle: "long" }) })} />
      <Section className="max-w-3xl">
        <Paragraphs text={t("body")} className="text-ink" />
      </Section>
    </>
  );
}
