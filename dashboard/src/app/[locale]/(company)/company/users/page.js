import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequireOwner } from "@/features/company-auth/components/require-owner";
import { UsersView } from "@/features/company-partner/components/users-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("users") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequireOwner>
      <UsersView />
    </RequireOwner>
  );
}
