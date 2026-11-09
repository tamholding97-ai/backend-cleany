import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("notFound");
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-sm text-center">
        <p className="text-5xl font-semibold text-gold">404</p>
        <h1 className="mt-3 text-xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("description")}</p>
        <Link href="/dashboard" className="mt-5 inline-block text-sm font-medium text-brand hover:underline">
          {t("back")}
        </Link>
      </div>
    </main>
  );
}
