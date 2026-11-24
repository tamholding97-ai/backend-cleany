"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { MessageSquareWarning } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import { PrivatePhoto } from "./order-parts";

// Cleany Mart, after delivery 8: a customer's complaints about a shop order (their support requests about it, the app's
// Help & Support), on the order for the shop's company, read-only: Cleany's team answers them in Support requests.

const TONE = { open: "warning", in_review: "brand", resolved: "success" };

export function OrderComplaints({ complaints, load }) {
  const t = useTranslations("shop.complaints");
  const locale = useLocale();
  const format = useFormatter();
  if (!complaints?.length) return null;
  const when = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const named = (n) => (n ? (locale === "ar" ? n.ar || n.en : n.en) : "");
  const photos = (list, label) =>
    list.length > 0 && (
      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {list.map((f, i) => (
          <PrivatePhoto key={f.id} file={f} label={label(i + 1)} load={load} />
        ))}
      </div>
    );
  return (
    <div>
      <h3 className="text-ink text-[13px] font-semibold">{t("title")}</h3>
      <p className="text-muted mb-2 text-[12px]">{t("hint")}</p>
      <div className="flex flex-col gap-3">
        {complaints.map((c) => (
          <div key={c.id} className="border-line rounded-xl border p-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-2">
              <MessageSquareWarning className={cn("size-4 shrink-0", c.status === "resolved" ? "text-muted" : "text-danger")} aria-hidden />
              <span className="text-ink font-semibold">
                <bdi>{c.ref}</bdi>
              </span>
              <span className="text-muted">
                {named(c.type.name)} · {when(c.createdAt)}
              </span>
              <Badge tone={TONE[c.status] ?? "neutral"} dot>
                {t(`statuses.${c.status}`)}
              </Badge>
              {c.resolution && <Badge>{named(c.resolution.name)}</Badge>}
            </div>
            <p className="text-ink mt-2 whitespace-pre-line" dir="auto">
              {c.description}
            </p>
            {photos(c.photos, (n) => t("photo", { n }))}
            {c.messages.length > 0 && (
              <ol className="border-line mt-3 flex flex-col gap-2 border-t pt-3">
                {c.messages.map((m) => (
                  <li key={m.id} className="flex gap-3">
                    <span className="text-muted w-28 shrink-0 tabular-nums">{when(m.createdAt)}</span>
                    <div className="min-w-0 flex-1">
                      {m.kind === "status" ? (
                        <span className="text-muted">{t("statusChanged", { status: t(`statuses.${m.status}`) })}</span>
                      ) : (
                        <>
                          <span className={cn("font-medium", m.from === "cleany" ? "text-brand-strong" : "text-ink")}>{t(`from.${m.from}`)}: </span>
                          <span className="text-ink whitespace-pre-line" dir="auto">
                            {m.body}
                          </span>
                          {photos(m.photos, (n) => t("photo", { n }))}
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
