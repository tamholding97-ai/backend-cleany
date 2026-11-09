"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";

const fullFormat = { dateStyle: "medium", timeStyle: "short" };
const ACTIVE_NOW_MS = 5 * 60_000;

/** Last active: "3 hours ago", the exact time on hover; "Active now" within 5 minutes. */
export function LastActiveCell({ at }) {
  const t = useTranslations("members.activity");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });

  if (!at) return <span className="whitespace-nowrap text-[13px] text-muted">{t("never")}</span>;
  const date = new Date(at);
  const recent = now - date < ACTIVE_NOW_MS;
  return (
    <Tooltip content={format.dateTime(date, fullFormat)}>
      <time
        tabIndex={0}
        dateTime={at}
        className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]", recent ? "font-medium text-success" : "text-ink")}
      >
        {recent && <span className="size-2 rounded-full bg-success" aria-hidden />}
        {recent ? t("now") : format.relativeTime(date, now)}
      </time>
    </Tooltip>
  );
}

/** Total time in the app: "2 hr 15 min" style, in the page's language. */
export function TimeOnAppCell({ seconds }) {
  const t = useTranslations("members.activity");
  const format = useFormatter();

  if (!seconds) return <span className="text-[13px] text-muted">—</span>;
  if (seconds < 60) return <span className="whitespace-nowrap text-[13px]">{t("underAMinute")}</span>;

  const unit = (value, name) => format.number(value, { style: "unit", unit: name, unitDisplay: "short" });
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const text = [hours && unit(hours, "hour"), (minutes || !hours) && unit(minutes, "minute")].filter(Boolean).join(" ");
  return (
    <Tooltip content={t("timeOnAppHelp")} wide>
      <span tabIndex={0} className="whitespace-nowrap text-[13px] tabular-nums">
        {text}
      </span>
    </Tooltip>
  );
}
