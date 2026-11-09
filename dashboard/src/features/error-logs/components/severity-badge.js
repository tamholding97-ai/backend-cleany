"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

export const SEVERITY_TONES = { info: "neutral", warning: "warning", error: "danger", critical: "danger" };

export function SeverityBadge({ severity }) {
  const t = useTranslations("errorLogs.severities");
  return (
    <Badge tone={SEVERITY_TONES[severity] ?? "neutral"} dot className={severity === "critical" ? "font-bold uppercase" : undefined}>
      {t(severity)}
    </Badge>
  );
}
