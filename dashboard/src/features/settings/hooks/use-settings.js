"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { settingsService } from "@/services/settings.service";

export function useSettings() {
  return useQuery({ queryKey: ["settings"], queryFn: settingsService.get });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: settingsService.update,
    onSuccess: (data) => queryClient.setQueryData(["settings"], data),
  });
}
