import { getTranslations, setRequestLocale } from "next-intl/server";
import { GuestOnly } from "@/features/auth/components/auth-guard";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth.forgot" });
  return { title: t("title") };
}

export default async function ForgotPasswordPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("auth.forgot");

  return (
    <GuestOnly>
      <AuthScreen title={t("title")} subtitle={t("subtitle")}>
        <ForgotPasswordForm />
      </AuthScreen>
    </GuestOnly>
  );
}
