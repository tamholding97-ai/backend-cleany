"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { permissionsService } from "@/services/permissions.service";

export function usePermissions() {
  const locale = useLocale();
  return useQuery({ queryKey: ["permissions", locale], queryFn: permissionsService.get });
}

export function useSavePermissions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: permissionsService.saveMatrix,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["permissions"] });
      queryClient.invalidateQueries({ queryKey: ["roles"] });
    },
  });
}
