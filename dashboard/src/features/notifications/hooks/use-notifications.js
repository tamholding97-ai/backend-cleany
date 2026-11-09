"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { notificationsService } from "@/services/notifications.service";

export function useBroadcasts(params) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["broadcasts", locale, params],
    queryFn: () => notificationsService.list(params),
    placeholderData: keepPreviousData,
    // While a message is still being pushed, check again every few seconds
    refetchInterval: (query) => (query.state.data?.items?.some((b) => b.status === "sending") ? 3000 : false),
  });
}

export function useBroadcast(id) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["broadcasts", locale, "one", id],
    queryFn: () => notificationsService.get(id),
    // Still being pushed: check again every few seconds
    refetchInterval: (query) => (query.state.data?.status === "sending" ? 3000 : false),
  });
}

export function useSendBroadcast() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: notificationsService.send,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["broadcasts"] }),
  });
}

export const fetchAudienceSize = (params) => notificationsService.audience(params);

export function useNotificationTypes() {
  const locale = useLocale();
  return useQuery({ queryKey: ["notification-types", locale], queryFn: notificationsService.types });
}

export function useUpdateNotificationType() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: notificationsService.updateType,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notification-types"] }),
  });
}

export function useTestPush() {
  return useMutation({ mutationFn: notificationsService.test });
}
