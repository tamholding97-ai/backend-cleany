import { getTranslations, setRequestLocale } from "next-intl/server";
import { OverviewView } from "@/features/overview/components/overview-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("overview") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <OverviewView />;
}
