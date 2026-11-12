import { getTranslations, setRequestLocale } from "next-intl/server";
import { CompanyReviewsView } from "@/features/reviews/reviews-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("reviews") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CompanyReviewsView />;
}
