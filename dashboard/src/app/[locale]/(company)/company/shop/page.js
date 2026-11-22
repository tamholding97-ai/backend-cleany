import { getTranslations, setRequestLocale } from "next-intl/server";
import { CompanyProductsView } from "@/features/shop/products-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("shop") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CompanyProductsView />;
}
