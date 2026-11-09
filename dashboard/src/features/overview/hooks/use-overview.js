"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { dashboardService } from "@/services/dashboard.service";

/** The Overview's figures; refreshed every minute while open. */
export function useOverview() {
  const locale = useLocale();
  return useQuery({ queryKey: ["overview", locale], queryFn: dashboardService.overview, refetchInterval: 60_000 });
}
