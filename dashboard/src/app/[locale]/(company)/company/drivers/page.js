import { getTranslations, setRequestLocale } from "next-intl/server";
import { CompanyDriversPage } from "@/features/team/drivers-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("drivers") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CompanyDriversPage />;
}
