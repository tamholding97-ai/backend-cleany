"use client";

import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

/** "Sending…", or: reached by push / in the inbox only / not delivered. */
export function DeliveryStatus({ broadcast: b }) {
  const t = useTranslations("notificationsPage.history");
  if (b.status === "sending") {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        {t("sending")}
      </span>
    );
  }
  return (
    <div className="leading-snug">
      {(b.delivery.pushed > 0 || (b.delivery.noDevice === 0 && b.delivery.failed === 0)) && (
        <p className="text-success">{t("pushed", { count: b.delivery.pushed })}</p>
      )}
      {b.delivery.noDevice > 0 && <p className="text-muted">{t("noDevice", { count: b.delivery.noDevice })}</p>}
      {b.delivery.failed > 0 && <p className="text-danger">{t("failed", { count: b.delivery.failed })}</p>}
    </div>
  );
}
