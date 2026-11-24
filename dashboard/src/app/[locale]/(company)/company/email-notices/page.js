import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmailNoticesView } from "@/features/company/components/email-notices-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("emailNotices") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <EmailNoticesView />;
}
