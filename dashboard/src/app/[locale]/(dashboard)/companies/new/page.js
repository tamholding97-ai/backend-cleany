import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { AddCompanyView } from "@/features/partners/components/add-company";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "partners.add" });
  return { title: t("title") };
}

// Partners -> Add company: invite a company to apply, or add one approved (Super admin and Admin)
export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="companies.add">
      <AddCompanyView />
    </RequirePermission>
  );
}
