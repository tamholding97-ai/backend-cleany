import { getTranslations, setRequestLocale } from "next-intl/server";
import { SecurityView } from "@/features/company/components/security-view";
import { RequirePermission } from "@/features/auth/components/require-permission";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("security") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission>
      <SecurityView />
    </RequirePermission>
  );
}
