"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

const TONES = { active: "success", invited: "warning", suspended: "danger" };

export function StatusBadge({ status }) {
  const t = useTranslations("users.status");
  return (
    <Badge tone={TONES[status] ?? "neutral"} dot>
      {t(status)}
    </Badge>
  );
}
