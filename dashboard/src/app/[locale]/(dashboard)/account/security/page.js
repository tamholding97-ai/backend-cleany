import { getTranslations, setRequestLocale } from "next-intl/server";
import { SecurityView } from "@/features/account/components/security-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "account" });
  return { title: t("title") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <SecurityView />;
}
