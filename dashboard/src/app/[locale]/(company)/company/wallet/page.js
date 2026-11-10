import { getTranslations, setRequestLocale } from "next-intl/server";
import { WalletView } from "@/features/company-partner/components/wallet-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("wallet") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <WalletView />;
}
