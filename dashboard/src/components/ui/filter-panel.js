"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { SlidersHorizontal, X } from "lucide-react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/cn";
import { Button } from "./button";

/** "Filters" toggle; shows how many filters are set. */
export function FiltersButton({ open, onToggle, count, controls }) {
  const t = useTranslations("common.filters");
  return (
    <Button
      variant={open || count > 0 ? "primary" : "secondary"}
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={controls}
      tooltip={t(open ? "hide" : "show")}
    >
      <SlidersHorizontal className="size-4" aria-hidden />
      {t("button")}
      {count > 0 && (
        <span className="grid min-w-5 place-items-center rounded-full bg-white/25 px-1.5 text-xs font-bold tabular-nums">
          {count}
        </span>
      )}
    </Button>
  );
}

/** The filter fields, shown only while open. */
export function FilterPanel({ id, open, onClear, canClear, children, className }) {
  const t = useTranslations("common.filters");
  if (!open) return null;
  return (
    <div id={id} className={cn("border-b border-line bg-paper/40 px-5 py-4", className)}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
      <div className="mt-3 flex justify-end">
        <Button variant="ghost" size="sm" onClick={onClear} disabled={!canClear}>
          <X className="size-3.5" aria-hidden />
          {t("clear")}
        </Button>
      </div>
    </div>
  );
}

/**
 * Filter values for a list. `applied` is what to send to the API: the same values, debounced so
 * typing doesn't fire a request per key. `onChange` runs on every edit (e.g. back to page 1).
 */
export function useFilters(initial, { onChange } = {}) {
  const [filters, setFilters] = useState(initial);
  const [open, setOpen] = useState(false); // hidden until asked for

  const set = (key) => (e) => {
    const value = e.target.value;
    setFilters((current) => ({ ...current, [key]: value }));
    onChange?.();
  };
  const clear = () => {
    setFilters(initial);
    onChange?.();
  };

  const debounced = useDebouncedValue(JSON.stringify(filters));
  const applied = useMemo(() => JSON.parse(debounced), [debounced]);
  const activeCount = Object.values(filters).filter(Boolean).length;

  return { filters, set, clear, applied, activeCount, open, toggle: () => setOpen((o) => !o) };
}
