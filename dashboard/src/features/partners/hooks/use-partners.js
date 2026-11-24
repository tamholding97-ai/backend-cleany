"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { partnersService } from "@/services/partners.service";

// Partners -> Applications, Companies and Wallets. A step on a company page answers with the page as it is now:
// it replaces the cached page, and the lists, counts and timeline refresh.

const KEYS = {
  applications: ["partner-applications"],
  companies: ["partner-companies"],
  company: ["partner-company"],
  timeline: ["partner-timeline"],
  counts: ["partner-counts"],
  settings: ["partner-settings"],
  transfers: ["partner-transfers"],
  walletSettings: ["wallet-settings"],
  payouts: ["partner-payouts"],
  reviews: ["service-reviews"],
  documents: ["partner-documents"],
};

export const useApplications = (query) => useQuery({ queryKey: [...KEYS.applications, query], queryFn: () => partnersService.applications(query), placeholderData: keepPreviousData });
export const useCompanies = (query) => useQuery({ queryKey: [...KEYS.companies, query], queryFn: () => partnersService.companies(query), placeholderData: keepPreviousData });
export const useCompany = (id) => useQuery({ queryKey: [...KEYS.company, id], queryFn: () => partnersService.company(id), retry: (n, error) => error?.code !== "COMPANY_NOT_FOUND" && n < 2 });
export const useTimeline = (id) => useQuery({ queryKey: [...KEYS.timeline, id], queryFn: () => partnersService.timeline(id) });

/** What waits for the team, for the menu's badges (refreshed every few minutes) */
export const usePartnerCounts = (options = {}) => useQuery({ queryKey: KEYS.counts, queryFn: partnersService.counts, refetchInterval: 180_000, ...options });

export const usePartnerSettings = (options = {}) => {
  const locale = useLocale();
  return useQuery({ queryKey: [...KEYS.settings, locale], queryFn: partnersService.settings, ...options });
};
export const useTransfers = (query, options = {}) => useQuery({ queryKey: [...KEYS.transfers, query], queryFn: () => partnersService.transfers(query), placeholderData: keepPreviousData, ...options });
export const useWalletSettings = (options = {}) => useQuery({ queryKey: KEYS.walletSettings, queryFn: partnersService.walletSettings, ...options });
export const usePayouts = (options = {}) => useQuery({ queryKey: KEYS.payouts, queryFn: partnersService.payouts, ...options });

function useRefresh() {
  const queryClient = useQueryClient();
  return (keys) => Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/** A step on a company page ({ id, step, body }), or its terms or categories: the page comes back with the answer */
function useCompanyChange(mutationFn) {
  const queryClient = useQueryClient();
  const refresh = useRefresh();
  return useMutation({
    mutationFn,
    onSuccess: (detail, variables) => {
      queryClient.setQueryData([...KEYS.company, variables.id], detail);
      return refresh([KEYS.applications, KEYS.companies, KEYS.counts, [...KEYS.timeline, variables.id], KEYS.transfers]);
    },
  });
}

export const useCompanyStep = () => useCompanyChange(partnersService.step);
export const useChangeEmail = () => useCompanyChange(partnersService.changeEmail);
export const useCancelEmailChange = () => useCompanyChange(partnersService.cancelEmailChange);
export const useResendInvite = () => useCompanyChange(partnersService.resendInvite);

/** Cleany Mart step 6: a document the team adds ({ id, kind, file, expiresOn }) or removes ({ id, documentId }); the page and its timeline refresh */
function useDocumentChange(mutationFn) {
  const refresh = useRefresh();
  return useMutation({ mutationFn, onSuccess: (_, variables) => refresh([[...KEYS.company, variables.id], [...KEYS.timeline, variables.id], KEYS.documents]) });
}
export const useAddDocument = () => useDocumentChange(partnersService.addDocument);
export const useRemoveDocument = () => useDocumentChange(partnersService.removeDocument);

/** Delivery 7, Partners -> Documents: { tab, kind, q, page, pageSize } (refreshed every few minutes) */
export const usePartnerDocuments = (query) =>
  useQuery({ queryKey: [...KEYS.documents, query], queryFn: () => partnersService.documents(query), placeholderData: keepPreviousData, refetchInterval: 180_000 });

/** A renewal reviewed ({ companyId, docId, decision, note?, expiresOn? }) or a date set ({ companyId, docId, expiresOn }) */
function useDocumentDate(mutationFn) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn,
    onSuccess: (_, v) => refresh([KEYS.documents, KEYS.counts, [...KEYS.company, v.companyId], [...KEYS.timeline, v.companyId]]),
  });
}
export const useReviewDocument = () => useDocumentDate(partnersService.reviewDocument);
export const useSetDocumentDate = () => useDocumentDate(partnersService.setDocumentDate);
/** After delivery 8: the trade licence's number ({ companyId, docId, number | null }) */
export const useSetLicenceNumber = () => useDocumentDate(partnersService.setLicenceNumber);

/** Add company: the new company's page comes back, and the lists show it */
export function useAddCompany() {
  const queryClient = useQueryClient();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: partnersService.addCompany,
    onSuccess: (detail) => {
      queryClient.setQueryData([...KEYS.company, detail.company.id], detail);
      return refresh([KEYS.applications, KEYS.companies, KEYS.counts]);
    },
  });
}
export const useCompanyTerms = () => useCompanyChange(partnersService.terms);
export const useCompanyCategories = () => useCompanyChange(partnersService.categories);

export function useAddNote() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: partnersService.note, onSuccess: (_, v) => refresh([[...KEYS.timeline, v.id]]) });
}

export function useSavePartnerSettings() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: partnersService.saveSettings, onSuccess: () => refresh([KEYS.settings]) });
}

export function useSaveWalletSettings() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: partnersService.saveWalletSettings, onSuccess: () => refresh([KEYS.walletSettings, KEYS.company, KEYS.companies, KEYS.counts]) });
}

/** Confirming or rejecting a transfer changes the company's wallet, checklist and timeline too */
function useTransferDecision(mutationFn) {
  const refresh = useRefresh();
  return useMutation({ mutationFn, onSuccess: () => refresh([KEYS.transfers, KEYS.counts, KEYS.company, KEYS.companies, KEYS.timeline]) });
}
export const useConfirmTransfer = () => useTransferDecision(partnersService.confirmTransfer);
/** A payout recorded changes the company's wallet and timeline too */
export function useRecordPayout() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: partnersService.recordPayout, onSuccess: () => refresh([KEYS.payouts, KEYS.company, KEYS.timeline]) });
}
export const useRejectTransfer = () => useTransferDecision(partnersService.rejectTransfer);

/** After a photo decision on Services to review, the company pages follow */
export const PARTNER_KEYS = KEYS;
