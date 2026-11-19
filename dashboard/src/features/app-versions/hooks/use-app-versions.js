"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { appVersionsService } from "@/services/app-versions.service";

export function useAppVersions(app) {
  return useQuery({ queryKey: ["app-versions", app], queryFn: () => appVersionsService.get(app) });
}

export function useSaveAppVersion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ app, platform, ...payload }) => appVersionsService.save(app, platform, payload),
    onSuccess: (data) => queryClient.setQueryData(["app-versions", data.app], data),
  });
}
