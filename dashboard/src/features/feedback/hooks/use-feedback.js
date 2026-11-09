"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { feedbackService } from "@/services/feedback.service";

// ---------------------------------------------------------------- one-way feedback (no reply)

export function useAppFeedbackList(query, { enabled = true } = {}) {
  return useQuery({ queryKey: ["app-feedback", "list", query], queryFn: () => feedbackService.list(query), placeholderData: keepPreviousData, refetchInterval: 60_000, enabled });
}

/** Mark one ({ id, reviewed }) or several ({ ids, reviewed }) as reviewed, or not. */
export function useReviewFeedback() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ids, reviewed }) => (ids ? feedbackService.reviewMany(ids, reviewed) : feedbackService.review(id, reviewed)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["app-feedback"] }),
  });
}
