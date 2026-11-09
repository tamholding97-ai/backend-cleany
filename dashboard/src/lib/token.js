// Access token stored in a cookie so a future middleware / server component can read it too.
const TOKEN_KEY = "app_token";
const MAX_AGE_SECONDS = 60 * 60 * 8;

export function getToken() {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${TOKEN_KEY}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function setToken(token) {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${TOKEN_KEY}=${encodeURIComponent(token)}; path=/; max-age=${MAX_AGE_SECONDS}; samesite=lax${secure}`;
}

export function clearToken() {
  document.cookie = `${TOKEN_KEY}=; path=/; max-age=0; samesite=lax`;
}
