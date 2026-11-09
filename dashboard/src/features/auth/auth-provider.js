"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { UNAUTHORIZED_EVENT } from "@/lib/api-client";
import { clearCompanyTokens } from "@/lib/company-token";
import { clearToken, getToken, setToken } from "@/lib/token";
import { authService } from "@/services/auth.service";

const AuthContext = createContext(null);

/** The sign-in page with the Cleany team side chosen (partner companies sign in on the same page) */
export const TEAM_SIGN_IN = { pathname: "/login", query: { as: "team" } };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | authenticated | unauthenticated
  const queryClient = useQueryClient();
  const router = useRouter();
  const t = useTranslations("auth");

  // Restore the session from the stored token on first load
  useEffect(() => {
    let cancelled = false;
    if (!getToken()) {
      setStatus("unauthenticated");
      return;
    }
    authService
      .me()
      .then((me) => {
        if (cancelled) return;
        setUser(me);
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

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
    setStatus("unauthenticated");
    queryClient.clear();
    router.replace(TEAM_SIGN_IN);
  }, [queryClient, router]);

  // The dashboard re-authenticates on 401 instead of refreshing silently (see dashboard/README.md §4)
  useEffect(() => {
    const onUnauthorized = (event) => {
      if (event.detail?.code === "TOKEN_EXPIRED") toast.error(t("sessionExpired"));
      logout();
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [logout, t]);

  const signedIn = useCallback(async (accessToken) => {
    // One sign-in per browser: a company login signed in here before is signed out
    clearCompanyTokens();
    setToken(accessToken);
    const me = await authService.me();
    setUser(me);
    setStatus("authenticated");
    return me;
  }, []);

  // With two-step verification on, the password step returns { twoFactorRequired, challengeToken }: the
  // code comes next (verifyTwoFactor). Otherwise the admin is signed in.
  const login = useCallback(
    async (email, password) => {
      const result = await authService.login(email, password);
      if (result.twoFactorRequired) return result;
      return signedIn(result.accessToken);
    },
    [signedIn],
  );

  const verifyTwoFactor = useCallback(
    async (challengeToken, code) => {
      const result = await authService.verifyTwoFactor(challengeToken, code);
      const me = await signedIn(result.accessToken);
      return { ...me, backupCodesLeftAfterSignIn: result.backupCodesLeft };
    },
    [signedIn],
  );

  // Other sessions end; this one continues with the new token the API returns
  const changePassword = useCallback(async (currentPassword, newPassword) => {
    const { accessToken } = await authService.changePassword(currentPassword, newPassword);
    setToken(accessToken);
  }, []);

  // Re-read the signed-in user, e.g. after their role's permissions change
  const refresh = useCallback(async () => {
    const me = await authService.me();
    setUser(me);
    return me;
  }, []);

  // Pick up role/permission changes when the admin comes back to the tab, without a reload.
  // Failures are ignored here: a real 401 already signs them out via UNAUTHORIZED_EVENT.
  useEffect(() => {
    if (status !== "authenticated") return;
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [status, refresh]);

  // Permission keys come from GET /auth/me. The API still enforces them; this only shapes the UI.
  const can = useCallback(
    (permission) => {
      if (!permission) return true;
      const granted = user?.permissions ?? [];
      return (Array.isArray(permission) ? permission : [permission]).every((key) => granted.includes(key));
    },
    [user],
  );

  // The Super Admin section (App versions…) is for the super admin role only, whatever the permissions
  const isSuperAdmin = user?.role?.key === "super_admin";

  const value = useMemo(
    () => ({ user, status, login, verifyTwoFactor, logout, refresh, can, isSuperAdmin, changePassword }),
    [user, status, login, verifyTwoFactor, logout, refresh, can, isSuperAdmin, changePassword],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
