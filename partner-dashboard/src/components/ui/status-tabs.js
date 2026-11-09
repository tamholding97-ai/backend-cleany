"use client";

import { cn } from "@/lib/cn";
import { Tooltip } from "./tooltip";

/**
 * Pill tabs for filtering a list by status (Card Requests, Members).
 * `options`: [{ value, label, tooltip? }]; "" is "All".
 */
export function StatusTabs({ label, options, value, onChange }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <Tooltip key={option.value || "all"} content={option.tooltip}>
          <button
            type="button"
            role="tab"
            aria-selected={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              "h-8 rounded-full px-3.5 text-[13px] font-semibold transition-colors",
              value === option.value ? "bg-brand text-on-brand" : "text-muted hover:bg-paper",
            )}
          >
            {option.label}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
