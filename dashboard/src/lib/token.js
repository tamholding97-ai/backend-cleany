// Access token stored in a cookie so a future middleware / server component can read it too. Its own name
// and path (/admin): the companies' dashboard on the same domain keeps its own sign-in.
const TOKEN_KEY = "cleany_admin_token";
const COOKIE_PATH = "/admin";
const MAX_AGE_SECONDS = 60 * 60 * 8;

export function getToken() {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${TOKEN_KEY}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function setToken(token) {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${TOKEN_KEY}=${encodeURIComponent(token)}; path=${COOKIE_PATH}; max-age=${MAX_AGE_SECONDS}; samesite=lax${secure}`;
}

export function clearToken() {
  document.cookie = `${TOKEN_KEY}=; path=${COOKIE_PATH}; max-age=0; samesite=lax`;
}
