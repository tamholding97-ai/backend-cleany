import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { CompanyGuestOnly } from "@/features/company-auth/components/company-auth-guard";
import { SignupForm } from "@/features/company-auth/components/signup-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.auth.signup" });
  return { title: t("title") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("company.auth.signup");

  return (
    <CompanyGuestOnly>
      <AuthScreen title={t("title")} subtitle={t("subtitle")}>
        <SignupForm />
      </AuthScreen>
    </CompanyGuestOnly>
  );
}
