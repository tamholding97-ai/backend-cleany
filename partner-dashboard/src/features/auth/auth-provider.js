"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { UNAUTHORIZED_EVENT } from "@/lib/api-client";
import { clearToken, getRefreshToken, getToken, setTokens } from "@/lib/token";
import { authService } from "@/services/auth.service";

const AuthContext = createContext(null);

/** Where a signed-in login lands: the overview once the company is active, Getting started until then */
export const homePath = (account) => (account?.checklist?.activated ? "/dashboard" : "/getting-started");

/**
 * The signed-in company login: `account` is GET /me ({ user, company, checklist, visible, unreadNotices… }),
 * `user` its login. Owners can do everything; managers everything but the wallet's money and the logins.
 */
export function AuthProvider({ children }) {
  const [account, setAccount] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | authenticated | unauthenticated
  const queryClient = useQueryClient();
  const router = useRouter();
  const t = useTranslations("auth");

  // Restore the sign-in on first load (an expired access token is refreshed by the API client)
  useEffect(() => {
    let cancelled = false;
    if (!getToken() && !getRefreshToken()) {
      setStatus("unauthenticated");
      return;
    }
    authService
      .me()
      .then((me) => {
        if (cancelled) return;
        setAccount(me);
        setStatus("authenticated");
      })
      .catch(() => {
        if (cancelled) return;
        clearToken();
        setStatus("unauthenticated");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const signOutLocally = useCallback(() => {
    clearToken();
    setAccount(null);
    setStatus("unauthenticated");
    queryClient.clear();
    router.replace("/login");
  }, [queryClient, router]);

  const logout = useCallback(
    async (everywhere = false) => {
      await authService.logout(everywhere).catch(() => {});
      signOutLocally();
    },
    [signOutLocally],
  );

  // A sign-in that ended (signed out elsewhere, password changed, suspended): back to the sign-in page
  useEffect(() => {
    const onUnauthorized = (event) => {
      if (["TOKEN_EXPIRED", "SESSION_ENDED"].includes(event.detail?.code)) toast.error(t("sessionExpired"));
      signOutLocally();
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [signOutLocally, t]);

  /** After sign-in, sign-up or a password reset: keep the tokens, and the account they came with */
  const signedIn = useCallback((result) => {
    setTokens(result);
    setAccount(result.account);
    setStatus("authenticated");
    return result.account;
  }, []);

  /** The password step: signed in, or { unverified, …signup } when the email still needs its code */
  const login = useCallback(
    async (email, password) => {
      const { data, code } = await authService.login(email, password);
      if (code === "EMAIL_UNVERIFIED") return { unverified: true, ...data };
      return signedIn(data);
    },
    [signedIn],
  );

  const refresh = useCallback(async () => {
    const me = await authService.me();
    setAccount(me);
    return me;
  }, []);

  // Pick up changes made by Cleany (activation, a published profile) when the company comes back to the tab
  useEffect(() => {
    if (status !== "authenticated") return;
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [status, refresh]);

  const isOwner = account?.user?.role === "owner";
  /** `ownerOnly` items are for the owner; everything else for every login of the company */
  const can = useCallback((rule) => !rule?.ownerOnly || isOwner, [isOwner]);

  const value = useMemo(
    () => ({ account, user: account?.user ?? null, company: account?.company ?? null, status, login, signedIn, logout, refresh, can, isOwner }),
    [account, status, login, signedIn, logout, refresh, can, isOwner],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
