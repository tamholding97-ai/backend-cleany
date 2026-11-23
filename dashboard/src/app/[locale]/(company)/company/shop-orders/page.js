import { getTranslations, setRequestLocale } from "next-intl/server";
import { CompanyShopOrdersView } from "@/features/shop/company-orders-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("shopOrders") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CompanyShopOrdersView />;
}
