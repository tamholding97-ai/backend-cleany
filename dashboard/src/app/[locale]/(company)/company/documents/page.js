import { getTranslations, setRequestLocale } from "next-intl/server";
import { DocumentsView } from "@/features/company-partner/components/documents-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("documents") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <DocumentsView />;
}
