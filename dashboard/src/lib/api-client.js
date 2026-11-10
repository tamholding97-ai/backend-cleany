import { ApiError } from "./api-error";
import { clearToken, getToken } from "./token";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");

export const UNAUTHORIZED_EVENT = "app:unauthorized";

function getCurrentLocale() {
  if (typeof document !== "undefined" && document.documentElement.lang) {
    return document.documentElement.lang;
  }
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
  // A file upload (FormData) goes as multipart; the browser sets its Content-Type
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

/**
 * Single entry point to the Dashboard API.
 * Resolves with `data` on `{ success: true }`, throws ApiError otherwise.
 */
export async function apiFetch(path, { method = "GET", body, query, headers, signal } = {}) {
  const locale = getCurrentLocale();
  const token = getToken();

  let response;
  try {
    response = await send({ method, path: buildPath(path, query), body, locale, token, headers, signal });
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
    if (status === 401) {
      clearToken();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: { code: error.code } }));
      }
    }
    throw error;
  }

  return payload.data;
}

/** A file from the Dashboard API as a Blob, signed in (a company's private document, signature or transfer slip). */
export async function apiBlob(path) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      headers: { "Accept-Language": getCurrentLocale(), ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
    });
  } catch {
    throw new ApiError({ code: "NETWORK_ERROR", message: "Could not reach the server", status: 0 });
  }
  if (!res.ok || (res.headers.get("content-type") ?? "").includes("application/json")) {
    const payload = await res.json().catch(() => null);
    throw new ApiError({ code: payload?.code, message: payload?.message, status: res.status });
  }
  return res.blob();
}

/** Downloads a file from the Dashboard API (e.g. a report as CSV), signed in, named `filename`. */
export async function apiDownload(path, { query, filename } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${buildPath(path, query)}`, {
      headers: { "Accept-Language": getCurrentLocale(), ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
    });
  } catch {
    throw new ApiError({ code: "NETWORK_ERROR", message: "Could not reach the server", status: 0 });
  }
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    throw new ApiError({ code: payload?.code, message: payload?.message, status: res.status });
  }
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
