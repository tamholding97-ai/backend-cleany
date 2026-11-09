import { useTranslations } from "next-intl";
import { BRAND_INITIALS, BRAND_LOGO } from "@/config/site";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";

/** The logo (or initials) and the name, linking home. */
export function Brand({ className, inverted = false }) {
  const t = useTranslations("brand");
  return (
    <Link href="/" className={cn("inline-flex items-center gap-3", className)}>
      {BRAND_LOGO ? (
        // eslint-disable-next-line @next/next/no-img-element -- a small local file
        <img src={BRAND_LOGO} alt="" width={40} height={40} className="size-10 rounded-full object-contain" />
      ) : (
        <span aria-hidden className="bg-gold grid size-10 place-items-center rounded-full text-sm font-extrabold text-white">
          {BRAND_INITIALS}
        </span>
      )}
      <span className={cn("text-lg font-extrabold", inverted ? "text-white" : "text-ink")}>{t("name")}</span>
    </Link>
  );
}
