"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { rolesService } from "@/services/roles.service";

/** Every role that isn't deleted (active and inactive; each has `isActive`). */
export function useRoles({ enabled = true } = {}) {
  const locale = useLocale();
  return useQuery({ queryKey: ["roles", locale], queryFn: rolesService.list, enabled });
}

function useRoleMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles"] });
      queryClient.invalidateQueries({ queryKey: ["permissions"] });
    },
  });
}

export const useCreateRole = () => useRoleMutation(rolesService.create);
export const useUpdateRole = () => useRoleMutation(({ id, ...payload }) => rolesService.update(id, payload));
export const useDeleteRole = () => useRoleMutation((id) => rolesService.remove(id));
