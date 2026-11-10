import { getTranslations, setRequestLocale } from "next-intl/server";
import { ProfileView } from "@/features/company-partner/components/profile-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("profile") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ProfileView />;
}
