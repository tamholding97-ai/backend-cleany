import { getTranslations, setRequestLocale } from "next-intl/server";
import { CompanyChangeLog } from "@/features/change-log/change-log-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("changeLog") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CompanyChangeLog />;
}
