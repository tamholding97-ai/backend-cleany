"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { supportService } from "@/services/support.service";

export function useHelpArticles() {
  const locale = useLocale();
  return useQuery({ queryKey: ["help-articles", locale], queryFn: supportService.articles });
}

function useArticleMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["help-articles"] }) });
}

export const useCreateArticle = () => useArticleMutation(supportService.createArticle);
export const useUpdateArticle = () => useArticleMutation(supportService.updateArticle);
export const useDeleteArticle = () => useArticleMutation(supportService.deleteArticle);
export const useOrderArticles = () => useArticleMutation(supportService.orderArticles);

export function useSupportContact() {
  return useQuery({ queryKey: ["support-contact"], queryFn: supportService.contact });
}

export function useSaveSupportContact() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: supportService.saveContact, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-contact"] }) });
}
