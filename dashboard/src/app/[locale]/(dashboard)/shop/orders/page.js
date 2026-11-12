import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { ShopOrdersView } from "@/features/shop/orders-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("shopOrders") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="shopOrders.manage">
      <ShopOrdersView />
    </RequirePermission>
  );
}
