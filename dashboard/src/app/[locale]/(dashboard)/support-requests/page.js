import { getTranslations, setRequestLocale } from "next-intl/server";
import { ComingSoon } from "@/components/layout/coming-soon";
import { RequirePermission } from "@/features/auth/components/require-permission";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("supportRequests") };
}

// Built in its section (BUILD-PLAN.md); until then it says what it will do
export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="supportRequests.manage">
      <ComingSoon navKey="supportRequests" />
    </RequirePermission>
  );
}
