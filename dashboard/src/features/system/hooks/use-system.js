"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { systemService } from "@/services/system.service";

export const useMaintenance = () => useQuery({ queryKey: ["maintenance"], queryFn: systemService.maintenance });

export function useSetMaintenance() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: systemService.setMaintenance, onSuccess: (data) => queryClient.setQueryData(["maintenance"], data) });
}

/** The jobs and their last runs; refreshed every 30 seconds while open. */
export const useJobs = () => useQuery({ queryKey: ["jobs"], queryFn: systemService.jobs, refetchInterval: 30_000 });

export function useRunJob() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: systemService.runJob, onSettled: () => queryClient.invalidateQueries({ queryKey: ["jobs"] }) });
}

export const useAuditLog = (query) => useQuery({ queryKey: ["audit-log", query], queryFn: () => systemService.auditLog(query), placeholderData: keepPreviousData });
export const useAuditActions = () => useQuery({ queryKey: ["audit-log", "actions"], queryFn: systemService.auditActions, staleTime: 60_000 });

export const useLegal = () => useQuery({ queryKey: ["legal"], queryFn: systemService.legal });

export function usePublishLegal() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: ({ kind, ...payload }) => systemService.publishLegal(kind, payload), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["legal"] }) });
}
