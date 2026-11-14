import { getTranslations, setRequestLocale } from "next-intl/server";
import { CompanyReports } from "@/features/reports/all-reports";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("reports") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CompanyReports />;
}
