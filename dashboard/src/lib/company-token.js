// A partner company's sign-in: a short access token (15 minutes) in a cookie, and the refresh token that
// replaces it (30 days from the last use, replaced on every refresh) in this browser's storage. Their own
// names: Cleany's team signs in on the same dashboard with its own (lib/token.js).
const TOKEN_KEY = "cleany_company_token";
const REFRESH_KEY = "cleany_company_refresh";
const COOKIE_PATH = "/";
const MAX_AGE_SECONDS = 60 * 60 * 24;

export function getCompanyToken() {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${TOKEN_KEY}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function getCompanyRefreshToken() {
  try {
    return window.localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

/** Keeps a sign-in: { accessToken, refreshToken } (the refresh token only when the API sends a new one) */
export function setCompanyTokens({ accessToken, refreshToken }) {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${TOKEN_KEY}=${encodeURIComponent(accessToken)}; path=${COOKIE_PATH}; max-age=${MAX_AGE_SECONDS}; samesite=lax${secure}`;
  if (refreshToken) {
    try {
      window.localStorage.setItem(REFRESH_KEY, refreshToken);
    } catch {}
  }
}

export function clearCompanyTokens() {
  document.cookie = `${TOKEN_KEY}=; path=${COOKIE_PATH}; max-age=0; samesite=lax`;
  try {
    window.localStorage.removeItem(REFRESH_KEY);
  } catch {}
}
