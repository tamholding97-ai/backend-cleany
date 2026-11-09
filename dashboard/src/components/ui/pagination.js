"use client";

import { useEffect, useId, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { Select } from "./input";

export const PAGE_SIZES = [10, 20, 50, 100];

/** 1 … 4 5 6 … 20: first, last, and the pages around the current one. */
function pageItems(page, pageCount) {
  const pages = new Set([1, pageCount, page - 1, page, page + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b);
  return sorted.flatMap((p, i) => (i > 0 && p - sorted[i - 1] > 1 ? [`gap-${p}`, p] : [p]));
}

/**
 * Footer for a paged list: rows-per-page choice, "Showing x–y of z", and page buttons.
 * Moves back to the last page when the list shrinks (e.g. after approving the last pending row).
 */
export function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange, className }) {
  const t = useTranslations("common");
  const format = useFormatter();
  const sizeId = useId();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    if (page > pageCount) onPageChange(pageCount);
  }, [page, pageCount, onPageChange]);

  if (total === 0) return null;

  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm text-muted", className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-2">
          <label htmlFor={sizeId} className="whitespace-nowrap">
            {t("rowsPerPage")}
          </label>
          <Select
            id={sizeId}
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="h-8 w-auto min-w-[4.5rem] text-[13px]"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {format.number(size)}
              </option>
            ))}
          </Select>
        </div>
        <p aria-live="polite">
          {t("pagination", {
            from: format.number((Math.min(page, pageCount) - 1) * pageSize + 1),
            to: format.number(Math.min(page * pageSize, total)),
            total: format.number(total),
          })}
        </p>
      </div>

      {pageCount > 1 && (
        <nav aria-label={t("paginationLabel")} className="flex items-center gap-1">
          <Button variant="secondary" size="icon" disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label={t("previous")}>
            <ChevronLeft className="size-4 rtl:rotate-180" />
          </Button>
          {pageItems(page, pageCount).map((item) =>
            typeof item === "string" ? (
              <span key={item} className="px-1" aria-hidden>
                …
              </span>
            ) : (
              <Button
                key={item}
                variant={item === page ? "primary" : "ghost"}
                size="icon"
                className="hidden text-[13px] tabular-nums sm:inline-flex"
                onClick={() => onPageChange(item)}
                aria-label={t("goToPage", { page: format.number(item) })}
                aria-current={item === page ? "page" : undefined}
              >
                {format.number(item)}
              </Button>
            ),
          )}
          <Button
            variant="secondary"
            size="icon"
            disabled={page >= pageCount}
            onClick={() => onPageChange(page + 1)}
            aria-label={t("next")}
          >
            <ChevronRight className="size-4 rtl:rotate-180" />
          </Button>
        </nav>
      )}
    </div>
  );
}

/** Page + page size for one list. The page size is remembered per list in this browser. */
export function usePagination(storageKey, defaultSize = PAGE_SIZES[0]) {
  const key = `app.pageSize.${storageKey}`;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(defaultSize);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      if (PAGE_SIZES.includes(saved)) setPageSizeState(saved);
    } catch {
      // Storage blocked (private mode etc.): keep the default
    }
  }, [key]);

  const setPageSize = (size) => {
    setPageSizeState(size);
    setPage(1);
    try {
      localStorage.setItem(key, String(size));
    } catch {
      // Not remembered, still applied
    }
  };

  return { page, setPage, pageSize, setPageSize, resetPage: () => setPage(1) };
}
