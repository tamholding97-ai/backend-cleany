import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { OrderPage } from "@/features/orders/order-page";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("bookings") };
}

// One booking, as Cleany's team sees it (read-only: the company runs it in its own pages)
export default async function Page({ params }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="bookings.view">
      <OrderPage id={id} admin />
    </RequirePermission>
  );
}
