"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { COMPANY_UNAUTHORIZED_EVENT } from "@/lib/company-api-client";
import { clearCompanyTokens, getCompanyRefreshToken, getCompanyToken, setCompanyTokens } from "@/lib/company-token";
import { clearToken as clearTeamToken } from "@/lib/token";
import { companyAuthService } from "@/services/company-auth.service";

const CompanyAuthContext = createContext(null);

/** The sign-in page with the Company side chosen */
export const COMPANY_SIGN_IN = { pathname: "/login", query: { as: "company" } };

/** Where a company's login lands: its Overview once Cleany has activated it, Getting started until then */
export const companyHomePath = (account) => (account?.checklist?.activated ? "/company" : "/company/getting-started");

/**
 * A partner company's sign-in (the Companies API). `account` is GET /me ({ user, company, checklist, visible,
 * unreadNotices… }), `user` its login. Owners can do everything; managers everything but the wallet's money
 * and the logins. Cleany's team signs in separately (features/auth); one browser holds one sign-in at a time.
 */
export function CompanyAuthProvider({ children }) {
  const [account, setAccount] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | authenticated | unauthenticated
  const queryClient = useQueryClient();
  const router = useRouter();
  const t = useTranslations("company.auth");

  // Restore the sign-in on first load (an expired access token is refreshed by the API client)
  useEffect(() => {
    let cancelled = false;
    if (!getCompanyToken() && !getCompanyRefreshToken()) {
      setStatus("unauthenticated");
      return;
    }
    companyAuthService
      .me()
      .then((me) => {
        if (cancelled) return;
        setAccount(me);
        setStatus("authenticated");
      })
      .catch(() => {
        if (cancelled) return;
        clearCompanyTokens();
        setStatus("unauthenticated");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const signOutLocally = useCallback(() => {
    clearCompanyTokens();
    setAccount(null);
    setStatus("unauthenticated");
    queryClient.clear();
    router.replace(COMPANY_SIGN_IN);
  }, [queryClient, router]);

  const logout = useCallback(
    async (everywhere = false) => {
      await companyAuthService.logout(everywhere).catch(() => {});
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
    window.addEventListener(COMPANY_UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(COMPANY_UNAUTHORIZED_EVENT, onUnauthorized);
  }, [signOutLocally, t]);

  /** After sign-in, an accepted invitation or a password reset: keep the tokens, and the account they came with */
  const signedIn = useCallback((result) => {
    clearTeamToken();
    setCompanyTokens(result);
    setAccount(result.account);
    setStatus("authenticated");
    return result.account;
  }, []);

  /** Signs in (a company's logins come with Cleany's approval) */
  const login = useCallback(async (email, password) => signedIn(await companyAuthService.login(email, password)), [signedIn]);

  const refresh = useCallback(async () => {
    const me = await companyAuthService.me();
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
  const cleany = account?.company?.kind === "cleany";
  // A partner that runs a shop on Cleany (C170)
  const shop = Boolean(account?.company?.shop) && !cleany;
  // Mart step 5: what the login's role opens (GET /me → user.can: bookings, team, teamEdit, drivers, shopView, shopOrders,
  // catalogue, stock, shopSettings, walletView, money, reports, company, logins); `area`: one of them, or a list (any)
  const areas = account?.user?.can;
  const allows = useCallback((area) => !area || !areas || [].concat(area).some((a) => areas[a]), [areas]);
  // Mart step 6: a company that only runs a shop (no cleaning services)
  const noServices = account?.company?.offersServices === false;
  // ownerOnly: the owner only; partnerOnly: not Cleany's own company; shopOnly: a partner with a shop; services: one with cleaning
  // services; area: the role's (company-nav-items.js)
  const can = useCallback(
    (rule) => (!rule?.ownerOnly || isOwner) && !(rule?.partnerOnly && cleany) && !(rule?.shopOnly && !shop) && !(rule?.services && noServices) && allows(rule?.area),
    [isOwner, cleany, shop, noServices, allows],
  );

  const value = useMemo(
    () => ({ account, user: account?.user ?? null, company: account?.company ?? null, status, login, signedIn, logout, refresh, can, allows, isOwner }),
    [account, status, login, signedIn, logout, refresh, can, isOwner, allows],
  );
  return <CompanyAuthContext.Provider value={value}>{children}</CompanyAuthContext.Provider>;
}

export function useCompanyAuth() {
  const ctx = useContext(CompanyAuthContext);
  if (!ctx) throw new Error("useCompanyAuth must be used inside <CompanyAuthProvider>");
  return ctx;
}
