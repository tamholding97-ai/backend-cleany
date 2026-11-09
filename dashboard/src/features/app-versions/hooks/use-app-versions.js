"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { appVersionsService } from "@/services/app-versions.service";

export function useAppVersions() {
  return useQuery({ queryKey: ["app-versions"], queryFn: appVersionsService.get });
}

export function useSaveAppVersion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ platform, ...payload }) => appVersionsService.save(platform, payload),
    onSuccess: (data) => queryClient.setQueryData(["app-versions"], data),
  });
}
