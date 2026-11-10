"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { companyServicesService } from "@/services/company-services.service";

const SERVICES = ["company-services"];
const WALLETS = ["company-wallets"];

export function useCompanyServices() {
  const locale = useLocale();
  return useQuery({ queryKey: [...SERVICES, locale], queryFn: companyServicesService.list });
}

export function useCompanyWallets() {
  const locale = useLocale();
  return useQuery({ queryKey: [...WALLETS, locale], queryFn: companyServicesService.wallets });
}

/** A change to the services or the wallets: both lists, and the account (its balance and "visible to customers") */
function useChange(mutationFn) {
  const queryClient = useQueryClient();
  const { refresh } = useCompanyAuth();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: SERVICES }),
        queryClient.invalidateQueries({ queryKey: WALLETS }),
        refresh().catch(() => {}),
      ]),
  });
}

export const useCreateCompanyService = () => useChange(companyServicesService.create);
export const useUpdateCompanyService = () => useChange(companyServicesService.update);
export const useRemoveCompanyService = () => useChange(companyServicesService.remove);
export const useSaveCompanyMaterials = () => useChange(companyServicesService.saveMaterials);
export const useMoveMoney = () => useChange(companyServicesService.move);
