import { useTranslations } from "next-intl";
import { buttonClass } from "@/components/page";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("notFound");
  return (
    <section className="mx-auto flex max-w-xl flex-col items-center px-4 py-28 text-center">
      <p className="text-brand text-6xl font-extrabold">404</p>
      <h1 className="text-ink mt-4 text-3xl font-extrabold">{t("title")}</h1>
      <p className="text-muted mt-3">{t("text")}</p>
      <Link href="/" className={`${buttonClass()} mt-8`}>
        {t("home")}
      </Link>
    </section>
  );
}
