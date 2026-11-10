import { getTranslations, setRequestLocale } from "next-intl/server";
import { ApplicationView } from "@/features/company-partner/components/application-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.application" });
  return { title: t("title") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ApplicationView />;
}
