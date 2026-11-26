"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { catalogueService } from "@/services/catalogue.service";

// One query per page of Services & pricing. Every change refreshes what it touches: the catalogue's
// "who offers it" counts follow Cleany's services and the reviews, so those refresh the catalogue too.

const KEYS = {
  catalogue: ["catalogue"],
  cleany: ["cleany-services"],
  reviews: ["service-reviews"],
  areas: ["catalogue-areas"],
  closed: ["catalogue-closed-days"],
  hours: ["catalogue-hours"],
  rules: ["catalogue-booking-rules"],
  discounts: ["catalogue-discounts"],
};

const useList = (key, fn, options = {}) => {
  const locale = useLocale();
  return useQuery({ queryKey: [...key, locale], queryFn: fn, ...options });
};

function useChange(mutationFn, keys) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey }))) });
}

export const useCatalogue = () => useList(KEYS.catalogue, catalogueService.catalogue);
export const useUpdateCategory = () => useChange(catalogueService.updateCategory, [KEYS.catalogue]);
export const useUpdateFamily = () => useChange(catalogueService.updateFamily, [KEYS.catalogue]);
export const useOrderCategories = () => useChange(catalogueService.orderCategories, [KEYS.catalogue]);
export const useCreateType = () => useChange(catalogueService.createType, [KEYS.catalogue, KEYS.cleany]);
export const useUpdateType = () => useChange(catalogueService.updateType, [KEYS.catalogue, KEYS.cleany]);
export const useOrderTypes = () => useChange(catalogueService.orderTypes, [KEYS.catalogue, KEYS.cleany]);

export const useAreas = () => useList(KEYS.areas, catalogueService.areas);
export const useCreateArea = () => useChange(catalogueService.createArea, [KEYS.areas]);
export const useUpdateArea = () => useChange(catalogueService.updateArea, [KEYS.areas]);
export const useOrderAreas = () => useChange(catalogueService.orderAreas, [KEYS.areas]);
export const useClosedDays = () => useList(KEYS.closed, catalogueService.closedDays);
export const useCreateClosedDay = () => useChange(catalogueService.createClosedDay, [KEYS.closed]);
export const useUpdateClosedDay = () => useChange(catalogueService.updateClosedDay, [KEYS.closed]);
export const useDeleteClosedDay = () => useChange(catalogueService.deleteClosedDay, [KEYS.closed]);
export const useHours = () => useList(KEYS.hours, catalogueService.hours);
export const useSaveHours = () => useChange(catalogueService.saveHours, [KEYS.hours]);

export const useBookingRules = () => useList(KEYS.rules, catalogueService.bookingRules);
export const useSaveBookingRules = () => useChange(catalogueService.saveBookingRules, [KEYS.rules]);
export const useDiscounts = () => useList(KEYS.discounts, catalogueService.discounts);
export const useSaveDiscounts = () => useChange(catalogueService.saveDiscounts, [KEYS.discounts]);
export const usePreviewCompanies = () => useList(["catalogue-preview-companies"], catalogueService.previewCompanies);
export const usePreview = () => useMutation({ mutationFn: catalogueService.preview });

export const useCleanyServices = () => useList(KEYS.cleany, catalogueService.cleanyServices);
export const useCreateCleanyService = () => useChange(catalogueService.createCleanyService, [KEYS.cleany, KEYS.catalogue]);
export const useUpdateCleanyService = () => useChange(catalogueService.updateCleanyService, [KEYS.cleany, KEYS.catalogue]);
export const useDeleteCleanyService = () => useChange(catalogueService.deleteCleanyService, [KEYS.cleany, KEYS.catalogue]);
export const useSaveCleanyMaterials = () => useChange(catalogueService.saveCleanyMaterials, [KEYS.cleany]);

/** The waiting list (and the sidebar's badge: `enabled` false for admins who can't see it) */
export const useServiceReviews = (options) => useList(KEYS.reviews, catalogueService.serviceReviews, options);
export const useApproveService = () => useChange(catalogueService.approveService, [KEYS.reviews, KEYS.catalogue]);
export const useRejectService = () => useChange(catalogueService.rejectService, [KEYS.reviews, KEYS.catalogue]);

/** Refresh a list after a picture was saved (the upload happens after the form saves) */
export function useRefreshCatalogue() {
  const queryClient = useQueryClient();
  return () => Promise.all([KEYS.catalogue, KEYS.cleany].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
