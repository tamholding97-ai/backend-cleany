import { getTranslations, setRequestLocale } from "next-intl/server";
import { OrdersView } from "@/features/orders/orders-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("orders") };
}

// The company's orders (a partner's, and Cleany's own company's)
export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <OrdersView />;
}
