// Become a partner: the Companies API's /apply endpoints (partner-api/src/modules/partner/apply.ts). The applicant
// has no login: their email, confirmed with a code, gives a token for their application (24 hours), kept in this
// browser only for that long.

const PROD = process.env.NODE_ENV === "production";
export const API_URL = (process.env.NEXT_PUBLIC_COMPANY_API_URL || (PROD ? "https://partner-api.cleany.qa" : "http://localhost:4230")).replace(/\/$/, "");
const DASHBOARD_URL = (process.env.NEXT_PUBLIC_DASHBOARD_URL || (PROD ? "https://admin.cleany.qa" : "http://localhost:3030")).replace(/\/$/, "");

/** The partner dashboard's sign-in, in the page's language */
export const dashboardSignIn = (locale) => `${DASHBOARD_URL}/${locale}/login?as=company`;

/** The API's answer when it isn't a success: `code` to branch on, `message` ready to show (in the page's language) */
export class ApiError extends Error {
  constructor(code, message, status) {
    super(message || code);
    this.code = code;
    this.status = status;
  }
}

/** A call to /api/v1{path}: JSON in and out (`form`: a file upload), the answer's `data` */
export async function api(path, { method = "GET", body, form, token, locale = "en" } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, {
      method,
      headers: {
        ...(form ? {} : { "Content-Type": "application/json" }),
        "Accept-Language": locale,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
  } catch {
    throw new ApiError("NETWORK", null, 0);
  }
  const json = await res.json().catch(() => null);
  if (!json?.success) throw new ApiError(json?.code ?? "UNKNOWN", json?.message ?? null, res.status);
  return json.data;
}

// ---------------------------------------------------------------- the applicant's token on this device

const KEY = "cleany.partner.applicant";

export const applicantSession = {
  /** { token, email, expiresAt } while it works, else null */
  read() {
    try {
      const s = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
      return s && s.token && s.expiresAt > Date.now() + 60_000 ? s : null;
    } catch {
      return null;
    }
  },
  save(s) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      // Private windows may refuse: the application still works until the page is closed
    }
  },
  clear() {
    try {
      window.localStorage.removeItem(KEY);
    } catch {
      // nothing kept
    }
  },
};
