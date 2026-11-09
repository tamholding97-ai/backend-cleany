import { ArrowLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

/**
 * Where you are: each step but the last is a link (e.g. Categories › Food & Beverages), after a back
 * arrow to the step above.
 */
export function Breadcrumbs({ items, label = "Breadcrumb" }) {
  const t = useTranslations("common");
  // The step above this page: the last one with a link before it
  const up = items.slice(0, -1).findLast((item) => item.href);
  return (
    <nav aria-label={label} className="mb-3 flex items-center gap-2">
      {up && (
        <Link
          href={up.href}
          aria-label={t("backTo", { name: up.label })}
          title={t("backTo", { name: up.label })}
          className="text-muted hover:text-brand hover:bg-paper grid size-8 shrink-0 place-items-center rounded-lg transition-colors"
        >
          <ArrowLeft className="size-4.5 rtl:rotate-180" aria-hidden />
        </Link>
      )}
      <ol className="text-muted flex flex-wrap items-center gap-1 text-sm">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${item.href ?? ""}-${item.label}`} className="flex items-center gap-1">
              {item.href && !last ? (
                <Link href={item.href} className="hover:text-brand rounded px-1 font-medium hover:underline">
                  {item.label}
                </Link>
              ) : (
                <span className={last ? "text-ink px-1 font-semibold" : "px-1"} aria-current={last ? "page" : undefined}>
                  {item.label}
                </span>
              )}
              {!last && <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
