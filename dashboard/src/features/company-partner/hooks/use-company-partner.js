"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { companyPartnerService } from "@/services/company-partner.service";

// The company's side of the partner program: its application, agreement, profile, colleagues, bank transfers,
// timeline and bell. Every change also refreshes the account (GET /me: where the company stands, its checklist).

const KEYS = {
  options: ["company-application-options"],
  application: ["company-application"],
  agreement: ["company-agreement"],
  profile: ["company-profile"],
  timeline: ["company-timeline"],
  notices: ["company-notices"],
  users: ["company-users"],
  transfers: ["company-transfers"],
  services: ["company-services"],
  wallets: ["company-wallets"],
};

export const useApplicationOptions = () => useQuery({ queryKey: KEYS.options, queryFn: companyPartnerService.options, staleTime: 10 * 60_000 });
export const useApplication = () => useQuery({ queryKey: KEYS.application, queryFn: companyPartnerService.application });
export const useAgreement = () => useQuery({ queryKey: KEYS.agreement, queryFn: companyPartnerService.agreement });
export const useProfile = () => useQuery({ queryKey: KEYS.profile, queryFn: companyPartnerService.profile });
export const useCompanyTimeline = () => useQuery({ queryKey: KEYS.timeline, queryFn: companyPartnerService.timeline });
export const useColleagues = () => useQuery({ queryKey: KEYS.users, queryFn: companyPartnerService.users });
export const useCompanyTransfers = () => useQuery({ queryKey: KEYS.transfers, queryFn: companyPartnerService.transfers });
export function useNotices(options = {}) {
  const locale = useLocale();
  return useQuery({ queryKey: [...KEYS.notices, locale], queryFn: companyPartnerService.notices, ...options });
}

/** A change: the answer replaces `put` (when given), `refresh` lists refresh, and so does the account */
function useChange(mutationFn, { put, refresh = [] } = {}) {
  const queryClient = useQueryClient();
  const { refresh: refreshAccount } = useCompanyAuth();
  return useMutation({
    mutationFn,
    onSuccess: (data) => {
      if (put) queryClient.setQueryData(put, data);
      return Promise.all([...refresh.map((queryKey) => queryClient.invalidateQueries({ queryKey })), queryClient.invalidateQueries({ queryKey: KEYS.timeline }), refreshAccount().catch(() => {})]);
    },
  });
}

export const useSaveApplication = () => useChange(companyPartnerService.saveApplication, { put: KEYS.application });
export const useUploadDocument = () => useChange(companyPartnerService.uploadDocument, { refresh: [KEYS.application] });
export const useRemoveDocument = () => useChange(companyPartnerService.removeDocument, { refresh: [KEYS.application] });
export const useSubmitApplication = () => useChange(companyPartnerService.submit, { put: KEYS.application, refresh: [KEYS.notices] });
export const useReplyToCleany = () => useChange(companyPartnerService.reply, { put: KEYS.application });

export const useSignAgreement = () => useChange(companyPartnerService.sign, { put: KEYS.agreement, refresh: [KEYS.application] });

export const useSaveProfile = () => useChange(companyPartnerService.saveProfile, { put: KEYS.profile });
export const useUploadPicture = () => useChange(companyPartnerService.uploadPicture, { put: KEYS.profile });
export const useRemovePicture = () => useChange(companyPartnerService.removePicture, { put: KEYS.profile });
export const useSubmitProfile = () => useChange(companyPartnerService.submitProfile, { put: KEYS.profile });
export const useDiscardProfile = () => useChange(companyPartnerService.discardProfile, { put: KEYS.profile });

export const useInviteColleague = () => useChange(companyPartnerService.invite, { refresh: [KEYS.users] });
export const useUpdateColleague = () => useChange(companyPartnerService.updateUser, { refresh: [KEYS.users] });
export const useRemoveColleague = () => useChange(companyPartnerService.removeUser, { refresh: [KEYS.users] });
export const useResendInvite = () => useChange(companyPartnerService.resendInvite, { refresh: [KEYS.users] });

export const useSendTransfer = () => useChange(companyPartnerService.sendTransfer, { refresh: [KEYS.transfers, KEYS.wallets, KEYS.notices] });

/** A service photo: the Services & prices list follows */
export const useUploadServicePhoto = () => useChange(companyPartnerService.uploadServicePhoto, { refresh: [KEYS.services, KEYS.profile] });
export const useRemoveServicePhoto = () => useChange(companyPartnerService.removeServicePhoto, { refresh: [KEYS.services] });

export function useReadAllNotices() {
  const queryClient = useQueryClient();
  const { refresh } = useCompanyAuth();
  return useMutation({
    mutationFn: companyPartnerService.readAllNotices,
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: KEYS.notices }), refresh().catch(() => {})]),
  });
}
