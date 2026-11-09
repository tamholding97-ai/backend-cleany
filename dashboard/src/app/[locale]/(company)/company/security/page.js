import { getTranslations, setRequestLocale } from "next-intl/server";
import { SecurityView } from "@/features/company/components/security-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("security") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <SecurityView />;
}
