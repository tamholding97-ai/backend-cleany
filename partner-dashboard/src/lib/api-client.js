import { ApiError } from "./api-error";
import { clearToken, getRefreshToken, getToken, setTokens } from "./token";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");

export const UNAUTHORIZED_EVENT = "app:unauthorized";

function getCurrentLocale() {
  if (typeof document !== "undefined" && document.documentElement.lang) return document.documentElement.lang;
  return "en";
}

function buildPath(path, query) {
  if (!query) return path;
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  });
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

async function send({ method, path, body, locale, token, headers, signal }) {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(`${API_URL}${path}`, {
    method,
    signal,
    headers: {
      ...(isForm ? {} : { "Content-Type": "application/json" }),
      "Accept-Language": locale,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const payload = await res.json().catch(() => null);
  return { status: res.status, body: payload };
}

// One refresh at a time: requests that find the access token expired together wait for the same one
let refreshing = null;
async function refreshTokens() {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;
  refreshing ??= send({ method: "POST", path: "/api/v1/auth/refresh", body: { refreshToken }, locale: getCurrentLocale() })
    .then(({ body }) => {
      if (!body?.success) return false;
      setTokens(body.data);
      return true;
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * The single entry point to the Companies API. Resolves with `data` on `{ success: true }`, throws ApiError
 * otherwise. An expired access token is refreshed once, then the request is sent again.
 * `withCode`: resolve with { data, code } (for answers like EMAIL_UNVERIFIED that succeed with a code).
 */
export async function apiFetch(path, { method = "GET", body, query, headers, signal, withCode = false } = {}) {
  const locale = getCurrentLocale();
  const target = buildPath(path, query);

  let response;
  try {
    response = await send({ method, path: target, body, locale, token: getToken(), headers, signal });
    if (response.status === 401 && response.body?.code === "TOKEN_EXPIRED" && (await refreshTokens())) {
      response = await send({ method, path: target, body, locale, token: getToken(), headers, signal });
    }
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError({ code: "NETWORK_ERROR", message: "Could not reach the server", status: 0 });
  }

  const { status, body: payload } = response;
  if (!payload || typeof payload.success !== "boolean") {
    throw new ApiError({ code: "INVALID_RESPONSE", message: "Unexpected server response", status });
  }

  if (!payload.success) {
    const error = new ApiError({ code: payload.code, message: payload.message, status });
    if (status === 401 && !path.startsWith("/api/v1/auth/")) {
      clearToken();
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: { code: error.code } }));
    }
    throw error;
  }

  return withCode ? { data: payload.data, code: payload.code ?? null } : payload.data;
}
