import { getTranslations, setRequestLocale } from "next-intl/server";
import { CompanyMemberPage } from "@/features/team/team-pages";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.nav.items" });
  return { title: t("team") };
}

// A member of the company's team (/company/team/:id), or a new one (/company/team/new)
export default async function Page({ params }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <CompanyMemberPage id={id} />;
}
