import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { CompanyGuestOnly } from "@/features/company-auth/components/company-auth-guard";
import { CompanyForgotPasswordForm } from "@/features/company-auth/components/company-forgot-password-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.auth.forgot" });
  return { title: t("title") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("company.auth.forgot");

  return (
    <CompanyGuestOnly>
      <AuthScreen title={t("title")} subtitle={t("subtitle")}>
        <CompanyForgotPasswordForm />
      </AuthScreen>
    </CompanyGuestOnly>
  );
}
