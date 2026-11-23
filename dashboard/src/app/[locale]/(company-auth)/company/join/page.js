import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { JoinTeamForm } from "@/features/company-auth/components/join-team-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.auth.join" });
  return { title: t("title"), referrer: "no-referrer" };
}

// Cleany Mart step 5: a team member's invitation to the Team app, sent by their company (WhatsApp, SMS):
// /<locale>/company/join?code=ABCD-EF23
export default async function Page({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { code } = await searchParams;
  const t = await getTranslations("company.auth.join");
  return (
    <AuthScreen title={t("title")} subtitle={t("subtitle")}>
      <JoinTeamForm code={typeof code === "string" ? code : ""} />
    </AuthScreen>
  );
}
