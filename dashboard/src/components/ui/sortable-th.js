"use client";

import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { Th } from "./table";
import { Tooltip } from "./tooltip";

/**
 * Table header that sorts by `column` when clicked. `sort` is { by, dir }; `onSort(column)`
 * flips the direction for the current column. Without `onSort` it's a plain header.
 */
export function SortableTh({ column, sort, onSort, className, children }) {
  const t = useTranslations("common.sort");
  if (!onSort) return <Th className={className}>{children}</Th>;

  const active = sort?.by === column;
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  const next = active && sort.dir === "asc" ? "desc" : "asc";
  return (
    <Th className={className} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <Tooltip content={t(next === "asc" ? "ascending" : "descending", { column: typeof children === "string" ? children : "" })}>
        <button
          type="button"
          onClick={() => onSort(column)}
          className={cn("-mx-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-ink/5 hover:text-ink", active && "text-ink")}
        >
          {children}
          <Icon className={cn("size-3.5", !active && "opacity-40")} aria-hidden />
        </button>
      </Tooltip>
    </Th>
  );
}
