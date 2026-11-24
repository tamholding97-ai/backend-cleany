"use client";

import { useEffect, useRef, useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { Bell } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { useNotices, useReadAllNotices } from "../hooks/use-company-partner";

/** Where a notice takes the company (by its kind) */
const PAGE = [
  [/^(applied|info_requested|approved|declined)$/, "/company/getting-started"],
  [/^(agreement_|terms_changed|document_)/, "/company/documents"],
  // Delivery 7: a driver's licence expiring or expired (Team, where its driver details are)
  [/^driver_licence_/, "/company/team"],
  [/^(profile_|changes_)/, "/company/profile"],
  [/^(transfer_|funds_added)/, "/company/wallet"],
  [/^(service_|categories_changed)/, "/company/services"],
  // After delivery 8: an order running late, and a driver asking to deliver without the photo, open their tabs
  [/^shop_late$/, "/company/shop-orders?tab=late"],
  [/^shop_no_photo$/, "/company/shop-orders?tab=out"],
  // Cleany Mart: the shop's orders and (delivery 7) its returns
  [/^shop_(new|cancelled|moved|unpaid|failed|return_)/, "/company/shop-orders"],
];
/** A notice's page (after delivery 8: a complaint about a shop order opens that order) */
const pageOf = (n) => (n.kind === "shop_complaint" && n.data?.shopOrderId ? `/company/shop-orders?order=${n.data.shopOrderId}` : (PAGE.find(([re]) => re.test(n.kind))?.[1] ?? "/company"));

/** The bell: Cleany's notices to the company (newest first); opening it marks them read */
export function NoticesBell({ unread }) {
  const t = useTranslations("company.notices");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const [open, setOpen] = useState(false);
  const { data, isPending } = useNotices({ enabled: open });
  const readAll = useReadAllNotices();
  const panel = useRef(null);

  // Opening the bell marks everything read (once the list has loaded)
  useEffect(() => {
    if (open && data?.unread > 0 && !readAll.isPending) readAll.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening with unread notices
  }, [open, data?.unread]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={unread ? t("labelUnread", { count: unread }) : t("label")}
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
        className="bg-brand-soft/70 text-brand hover:bg-brand-soft relative grid size-9 place-items-center rounded-full transition-colors"
      >
        <Bell className="size-[17px]" />
        {unread > 0 && <span className="bg-gold ring-topbar absolute end-2 top-2 size-2 rounded-full ring-2" aria-hidden />}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden />
          <div
            ref={panel}
            role="dialog"
            aria-label={t("title")}
            className="border-line bg-surface fixed inset-x-3 top-16 z-50 max-h-[70vh] overflow-y-auto rounded-[var(--radius-panel)] border shadow-[0_24px_60px_-24px_rgb(19_35_43/0.5)] sm:absolute sm:inset-x-auto sm:end-0 sm:top-11 sm:w-96"
          >
            <p className="border-line text-ink sticky top-0 border-b bg-inherit px-4 py-3 text-sm font-semibold">{t("title")}</p>
            {isPending ? (
              <div className="grid h-24 place-items-center">
                <Spinner />
              </div>
            ) : !data?.notices.length ? (
              <p className="text-muted px-4 py-8 text-center text-sm">{t("empty")}</p>
            ) : (
              <ul className="divide-line divide-y">
                {data.notices.map((n) => (
                  <li key={n.id}>
                    <Link href={pageOf(n)} onClick={() => setOpen(false)} className={cn("hover:bg-paper/70 block px-4 py-3", !n.read && "bg-brand-soft/30")}>
                      <p className="text-ink flex items-start gap-2 text-[13.5px] font-semibold">
                        {!n.read && <span className="bg-gold mt-1.5 size-2 shrink-0 rounded-full" aria-hidden />}
                        {n.title}
                      </p>
                      <p className="text-muted mt-0.5 line-clamp-3 text-[13px] leading-5 whitespace-pre-line">{n.body}</p>
                      <p className="text-muted mt-1 text-[11.5px]">{format.relativeTime(new Date(n.createdAt), now)}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
