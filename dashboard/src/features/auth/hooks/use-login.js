"use client";

import { useMutation } from "@tanstack/react-query";
import { useAuth } from "../auth-provider";

/** The password step: the signed-in admin, or { twoFactorRequired, challengeToken } (the code is next). */
export function useLogin() {
  const { login } = useAuth();
  return useMutation({ mutationFn: ({ email, password }) => login(email, password) });
}

/** The code step (authenticator app or a backup code). */
export function useVerifyTwoFactor() {
  const { verifyTwoFactor } = useAuth();
  return useMutation({ mutationFn: ({ challengeToken, code }) => verifyTwoFactor(challengeToken, code) });
}
