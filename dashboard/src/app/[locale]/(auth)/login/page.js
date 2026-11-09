import { getTranslations, setRequestLocale } from "next-intl/server";
import { GuestOnly } from "@/features/auth/components/auth-guard";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { LoginForm } from "@/features/auth/components/login-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth" });
  return { title: t("signIn") };
}

export default async function LoginPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("auth");

  return (
    <GuestOnly>
      <AuthScreen title={t("title")} subtitle={t("subtitle")}>
        <LoginForm />
      </AuthScreen>
    </GuestOnly>
  );
}
