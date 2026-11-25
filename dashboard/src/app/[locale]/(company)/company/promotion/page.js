import { getTranslations, setRequestLocale } from "next-intl/server";
import { PromotionView } from "@/features/company-partner/components/promotion-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("promotion") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <PromotionView />;
}
