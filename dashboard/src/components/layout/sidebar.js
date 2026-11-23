"use client";

import { useTranslations } from "next-intl";
import { ChevronLeft, LogOut } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { useAuth } from "@/features/auth/auth-provider";
import { cn } from "@/lib/cn";
import { FEATURES } from "@/lib/features";
import { useServiceReviews } from "@/features/catalogue/hooks/use-catalogue";
import { useAppFeedbackList } from "@/features/feedback/hooks/use-feedback";
import { usePartnerCounts } from "@/features/partners/hooks/use-partners";
import { BrandMark } from "./brand-mark";
import { NAV_GROUPS } from "./nav-items";

export function Sidebar({ open, collapsed, onToggleCollapse, onNavigate }) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const { logout, can, isSuperAdmin } = useAuth();
  // The drawer on small screens always shows full labels
  const compact = collapsed && !open;
  // Counts shown beside menu items (nav-items.js `badge`)
  const badges = {};
  // The Feedback badge: feedback from the app not marked reviewed yet (the same query as the Feedback
  // page, so marking one reviewed updates both)
  const { data: feedback } = useAppFeedbackList({ view: "new", page: 1, pageSize: 1 }, { enabled: FEATURES.feedback && can("feedback.manage") });
  badges.feedback = feedback?.counts.new ?? 0;
  // Services to review: partners' new services and new text waiting for the team (the same query as the page)
  const { data: reviews } = useServiceReviews({ enabled: can("companies.view") });
  badges.serviceReviews = reviews?.counts.waiting ?? 0;
  // Partners: applications waiting for the team, companies to publish or activate, bank transfers to check
  const { data: partners } = usePartnerCounts({ enabled: can("applications.view") || can("companies.view") || can("wallets.view") });
  badges.applications = partners?.applications ?? 0;
  badges.companies = partners?.companies ?? 0;
  badges.transfers = partners?.transfers ?? 0;
  // Delivery 7: the renewals of CR certificates and trade licences the companies sent, to review
  badges.documents = partners?.documents ?? 0;
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((item) => (item.superAdmin ? isSuperAdmin : can(item.permission))) })).filter(
    (g) => g.items.length > 0,
  );

  return (
    <aside
      className={cn(
        "fixed inset-y-0 start-0 z-40 flex w-64 flex-col bg-linear-to-b from-sidebar-from to-sidebar-to text-white transition-[width,translate] duration-200",
        // Only the mobile drawer slides away; scoping to max-lg keeps rtl: from overriding the desktop position
        !open && "max-lg:-translate-x-full max-lg:rtl:translate-x-full",
        compact && "lg:w-20",
      )}
    >
      {/* Brand with the collapse arrow beside it; collapsed, the arrow sits under the badge */}
      <div className={cn("flex items-center justify-between gap-2 px-4 pt-4", compact && "lg:flex-col lg:gap-3 lg:px-2")}>
        <BrandMark inverted compact={compact} className="min-w-0" />
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? t("expand") : t("collapse")}
          className="hidden size-7 shrink-0 place-items-center rounded-full border border-white/15 bg-white/10 text-white/80 transition-colors hover:bg-white/20 lg:grid"
        >
          <ChevronLeft className={cn("size-4 transition-transform rtl:rotate-180", collapsed && "rotate-180 rtl:rotate-0")} />
        </button>
      </div>

      <nav aria-label={t("label")} className="scrollbar-thin mt-2 flex-1 overflow-y-auto px-2 pb-4">
        {groups.map(({ group, items }) => (
          <div key={group} className="mt-3 first:mt-1">
            {compact ? (
              <div className="mx-auto my-3 hidden h-px w-8 bg-white/15 lg:block" aria-hidden />
            ) : null}
            <p className={cn("px-3 pb-1.5 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-gold/60", compact && "lg:hidden")}>
              {t(`groups.${group}`)}
            </p>
            <ul className="flex flex-col gap-0.5">
              {items.map(({ key, href, icon: Icon, badge }) => {
                const count = badge ? badges[badge] : 0;
                const active = pathname === href || pathname.startsWith(`${href}/`);
                const label = t(`items.${key}`);
                return (
                  <li key={key}>
                    <Link
                      href={href}
                      onClick={onNavigate}
                      title={compact ? label : undefined}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex h-9 items-center gap-3 rounded-xl px-3 text-[13.5px] font-semibold transition-colors",
                        active
                          ? "bg-white/[0.07] text-gold-bright ring-1 ring-gold/30"
                          : "text-white/75 hover:bg-white/5 hover:text-white",
                        compact && "lg:justify-center lg:px-0",
                      )}
                    >
                      <span className="relative shrink-0">
                        <Icon className="size-[17px]" aria-hidden />
                        {count > 0 && compact && <span className="bg-gold absolute -end-1 -top-1 hidden size-2 rounded-full lg:block" aria-hidden />}
                      </span>
                      <span className={cn("truncate", compact && "lg:sr-only")}>{label}</span>
                      {count > 0 && (
                        <span className={cn("bg-gold ms-auto rounded-full px-1.5 text-[11px] leading-5 font-bold text-[#1e1914] tabular-nums", compact && "lg:hidden")} aria-label={t(`badges.${badge}`, { count })}>
                          {count > 99 ? "99+" : count}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 px-2 py-3">
        <button
          type="button"
          onClick={logout}
          title={compact ? t("logOut") : undefined}
          className={cn(
            "flex h-9 w-full items-center gap-3 rounded-xl px-3 text-[13.5px] font-semibold text-white/70 transition-colors hover:bg-white/8 hover:text-white",
            compact && "lg:justify-center lg:px-0",
          )}
        >
          <LogOut className="size-[17px] shrink-0 rtl:rotate-180" aria-hidden />
          <span className={cn(compact && "lg:sr-only")}>{t("logOut")}</span>
        </button>
      </div>
    </aside>
  );
}
