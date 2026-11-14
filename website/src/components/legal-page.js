import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { PageHero, Paragraphs, Section } from "@/components/page";
import { LEGAL_UPDATED, pageOn } from "@/config/site";
import { APP_API_URL } from "@/lib/app-api";
import { pageMetadata } from "@/lib/seo";

/** The version published in the dashboard (Legal pages), the same the app shows; null when the App API can't be reached */
async function published(kind, locale) {
  try {
    const res = await fetch(`${APP_API_URL}/api/v1/legal/${kind}`, { headers: { "Accept-Language": locale }, next: { revalidate: 600 } });
    const json = await res.json();
    return json?.success ? json.data : null;
  } catch {
    return null;
  }
}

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
  const live = await published(kind, locale);
  const date = live?.publishedAt ? new Date(live.publishedAt) : new Date(`${LEGAL_UPDATED}T00:00:00`);
  return (
    <>
      <PageHero title={live?.title || t("title")} intro={t("updated", { date: format.dateTime(date, { dateStyle: "long" }) })} />
      <Section className="max-w-3xl">
        <Paragraphs text={live?.body || t("body")} className="text-ink" />
      </Section>
    </>
  );
}
