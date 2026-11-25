import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { PageHero, Paragraphs, Section } from "@/components/page";
import { pageOn } from "@/config/site";
import { API_URL } from "@/lib/partner-api";
import { pageMetadata } from "@/lib/seo";

/** The Partner terms in force (published in the dashboard: Content -> Legal pages); null when the API can't be reached */
async function partnerTerms() {
  try {
    const res = await fetch(`${API_URL}/api/v1/apply/terms`, { next: { revalidate: 300 } });
    const json = await res.json();
    return json?.success ? json.data : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "partnerTerms" });
  return pageMetadata(locale, "partner/terms", { title: t("title") });
}

// Partner terms: what a company reads and accepts before sending its application (the form links here)
export default async function PartnerTermsPage({ params }) {
  if (!pageOn("partner")) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("partnerTerms");
  const format = await getFormatter();
  const terms = await partnerTerms();
  const ar = locale === "ar";
  return (
    <>
      <PageHero
        title={(terms && (ar ? terms.titleAr : terms.titleEn)) || t("title")}
        intro={terms ? t("updated", { version: terms.version, date: format.dateTime(new Date(terms.publishedAt), { dateStyle: "long" }) }) : t("unavailable")}
      />
      <Section className="max-w-3xl">
        {terms && <Paragraphs text={ar ? terms.bodyAr : terms.bodyEn} className="text-ink" />}
        <p className="mt-10">
          <Link href="/partner" className="text-brand font-bold hover:underline">
            {t("back")}
          </Link>
        </p>
      </Section>
    </>
  );
}
