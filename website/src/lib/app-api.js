// The App API (mobile-api): the booking form at /book and following a booking use the same endpoints as the app,
// without an account (a booking made here gets a private tracking token).

const PROD = process.env.NODE_ENV === "production";
export const APP_API_URL = (process.env.NEXT_PUBLIC_APP_API_URL || (PROD ? "https://app-api.cleany.qa" : "http://localhost:4130")).replace(/\/$/, "");

export class ApiError extends Error {
  constructor(code, message, status, data) {
    super(message || code);
    this.code = code;
    this.status = status;
    this.data = data;
  }
}

/** A call to /api/v1{path}: JSON in and out, the answer's `data` */
export async function appApi(path, { method = "GET", body, query, locale = "en", token, signal } = {}) {
  // The booking's private token goes in the address (?token=), which the App API reads too
  if (token) query = { ...query, token };
  const qs = query ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString()}` : "";
  let res;
  try {
    res = await fetch(`${APP_API_URL}/api/v1${path}${qs}`, {
      method,
      signal,
      headers: { "Content-Type": "application/json", "Accept-Language": locale },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError("NETWORK", null, 0);
  }
  const json = await res.json().catch(() => null);
  if (!json?.success) throw new ApiError(json?.code ?? "UNKNOWN", json?.message ?? null, res.status, json?.data);
  return json.data;
}
