"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { membersService } from "@/services/members.service";

export function useMembers(params, { enabled = true } = {}) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["members", locale, params],
    queryFn: () => membersService.list(params),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** How many members are in each segment (inactive, new). */
export function useMemberSegments() {
  return useQuery({ queryKey: ["members", "segments"], queryFn: () => membersService.segments() });
}

export function useMemberProfile(id) {
  const locale = useLocale();
  return useQuery({ queryKey: ["members", "profile", id, locale], queryFn: () => membersService.profile(id) });
}

export function useMemberSection(id, section, page, pageSize) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["members", "history", id, section, page, pageSize, locale],
    queryFn: () => membersService.history(id, section, { page, pageSize }),
    placeholderData: keepPreviousData,
  });
}

function useMemberChange(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["members"] });
      queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}

export const useUpdateMember = () => useMemberChange(({ id, ...payload }) => membersService.update(id, payload));
export const useDisableMemberTwoFactor = () => useMemberChange((id) => membersService.disableTwoFactor(id));
export const useChangeMemberStatus = () => useMemberChange(({ id, ...payload }) => membersService.changeStatus(id, payload));
