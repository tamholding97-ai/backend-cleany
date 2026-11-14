import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { AllReports } from "@/features/reports/all-reports";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("reports") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="reports.view">
      <AllReports />
    </RequirePermission>
  );
}
