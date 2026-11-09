"use client";

import { useFormatter, useTranslations } from "next-intl";
import { BellRing, Moon, Sparkles } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { useAuth } from "@/features/auth/auth-provider";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { useMemberSegments } from "../hooks/use-members";

// The same groups as the API's member-segments (a project adds its own in both)
export const SEGMENTS = [
  { key: "inactive", icon: Moon },
  { key: "new", icon: Sparkles },
];

/**
 * Groups of members to act on, with how many are in each now: a click filters the list to them (again:
 * shows everyone), and "Message them" opens Notifications with that group chosen.
 */
export function SegmentBar({ value, onChange }) {
  const t = useTranslations("members.segments");
  const format = useFormatter();
  const { can } = useAuth();
  const { data: counts } = useMemberSegments();

  return (
    <div className="border-line flex flex-wrap items-center gap-2 border-b px-5 py-3">
      <span className="text-muted me-1 text-[13px] font-medium">{t("label")}</span>
      {SEGMENTS.map(({ key, icon: Icon }) => {
        const active = value === key;
        return (
          <Tooltip key={key} content={t(`${key}.hint`)}>
            <button
              type="button"
              aria-pressed={active}
              onClick={() => onChange(active ? "" : key)}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium transition-colors",
                active ? "border-brand bg-brand-soft text-brand-strong" : "border-line text-ink hover:border-brand/40 hover:bg-paper",
              )}
            >
              <Icon className="size-3.5" aria-hidden />
              {t(`${key}.label`)}
              <span className={cn("rounded-full px-1.5 text-xs tabular-nums", active ? "bg-surface" : "bg-paper text-muted")}>
                {counts ? format.number(counts[key]) : "…"}
              </span>
            </button>
          </Tooltip>
        );
      })}
      {value && can("notifications.send") && (
        <Link
          href={`/notifications?segment=${value}`}
          className="bg-brand hover:bg-brand-strong ms-auto inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-on-brand transition-colors"
        >
          <BellRing className="size-3.5" aria-hidden />
          {t("message", { group: t(`${value}.label`) })}
        </Link>
      )}
    </div>
  );
}
