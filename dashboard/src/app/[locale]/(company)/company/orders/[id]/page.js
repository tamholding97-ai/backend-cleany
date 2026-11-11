import { getTranslations, setRequestLocale } from "next-intl/server";
import { OrderPage } from "@/features/orders/order-page";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("orders") };
}

// One order, with its next step
export default async function Page({ params }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <OrderPage id={id} />;
}
