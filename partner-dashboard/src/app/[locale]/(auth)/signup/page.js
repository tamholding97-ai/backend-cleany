import { getTranslations, setRequestLocale } from "next-intl/server";
import { GuestOnly } from "@/features/auth/components/auth-guard";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { SignupForm } from "@/features/auth/components/signup-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth.signup" });
  return { title: t("title") };
}

export default async function SignupPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("auth.signup");
  return (
    <GuestOnly>
      <AuthScreen title={t("title")} subtitle={t("subtitle")}>
        <SignupForm />
      </AuthScreen>
    </GuestOnly>
  );
}
