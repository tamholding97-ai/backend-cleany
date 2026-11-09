"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { errorLogsService } from "@/services/error-logs.service";

export function useErrorLogs(params) {
  return useQuery({
    queryKey: ["error-logs", params],
    queryFn: () => errorLogsService.list(params),
    placeholderData: keepPreviousData,
  });
}

export function useErrorLogSummary() {
  return useQuery({ queryKey: ["error-logs", "summary"], queryFn: errorLogsService.summary, refetchInterval: 60_000 });
}

export function useErrorLog(id) {
  return useQuery({ queryKey: ["error-logs", "one", id], queryFn: () => errorLogsService.get(id), enabled: Boolean(id) });
}
