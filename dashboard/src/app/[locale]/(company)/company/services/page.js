import { getTranslations, setRequestLocale } from "next-intl/server";
import { CompanyServicesView } from "@/features/company-services/components/services-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("services") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CompanyServicesView />;
}
