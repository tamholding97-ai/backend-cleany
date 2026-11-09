import { readFileSync } from "node:fs";
import { SignJWT, importPKCS8 } from "jose";
import { env } from "@/config/env";

// Firebase Cloud Messaging over the HTTP v1 API, with the project's service-account key
// (Firebase console → Project settings → Service accounts → Generate new private key).
// Set FIREBASE_SERVICE_ACCOUNT_FILE (path to the JSON) or FIREBASE_SERVICE_ACCOUNT_JSON (its content).

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri: string;
}

let account: ServiceAccount | null | undefined;
let accessToken: { value: string; expiresAt: number } | null = null;

function serviceAccount(): ServiceAccount | null {
  if (account !== undefined) return account;
  const { FIREBASE_SERVICE_ACCOUNT_FILE, FIREBASE_SERVICE_ACCOUNT_JSON } = env();
  const raw = FIREBASE_SERVICE_ACCOUNT_JSON || (FIREBASE_SERVICE_ACCOUNT_FILE ? readFileSync(FIREBASE_SERVICE_ACCOUNT_FILE, "utf8") : "");
  if (!raw) return (account = null);
  const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
    throw new Error("Firebase service account JSON is missing project_id, client_email or private_key");
  }
  account = { token_uri: "https://oauth2.googleapis.com/token", ...parsed } as ServiceAccount;
  return account;
}

/** Whether push notifications can be sent (a service account is configured). */
export function isPushConfigured() {
  try {
    return serviceAccount() !== null;
  } catch (error) {
    console.error("[fcm]", (error as Error).message);
    return false;
  }
}

/** A Google OAuth access token for FCM, from the service account (cached until shortly before expiry). */
async function getAccessToken(sa: ServiceAccount) {
  if (accessToken && accessToken.expiresAt > Date.now() + 60_000) return accessToken.value;
  const key = await importPKCS8(sa.private_key, "RS256");
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setAudience(sa.token_uri)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
  const res = await fetch(sa.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error(`Google token request failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  accessToken = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return accessToken.value;
}

export interface PushMessage {
  title: string;
  body: string;
  /** Extra key/value data for the app (FCM requires string values) */
  data?: Record<string, string>;
  /** The app icon's badge on iPhone (the member's unread notifications) */
  badge?: number;
}

/**
 * - sent: delivered to Firebase
 * - invalid_token: the app was uninstalled / the token is dead; stop using it
 * - failed: anything else (network, quota); worth trying again later
 */
export type PushResult = { outcome: "sent" } | { outcome: "invalid_token" | "failed"; error: string };

/** Sends one notification to one device token. Never throws. */
export async function sendPush(token: string, message: PushMessage): Promise<PushResult> {
  const sa = serviceAccount();
  if (!sa) return { outcome: "failed", error: "not_configured" };
  try {
    const res = await fetch(`${env().FCM_API_BASE}/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await getAccessToken(sa)}` },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: message.title, body: message.body },
          data: message.data ?? {},
          android: {
            priority: "high",
            notification: { sound: "default", ...(env().FCM_ANDROID_CHANNEL_ID ? { channel_id: env().FCM_ANDROID_CHANNEL_ID } : {}) },
          },
          apns: { payload: { aps: { sound: "default", ...(message.badge !== undefined ? { badge: message.badge } : {}) } } },
        },
      }),
    });
    if (res.ok) return { outcome: "sent" };
    const text = await res.text();
    // UNREGISTERED (404) = uninstalled; INVALID_ARGUMENT on the token = never valid
    const dead = res.status === 404 || /UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT.*token/i.test(text);
    if (res.status === 401) accessToken = null; // expired credentials: fetch a new token next time
    return { outcome: dead ? "invalid_token" : "failed", error: `${res.status} ${text.slice(0, 300)}` };
  } catch (error) {
    return { outcome: "failed", error: (error as Error).message };
  }
}
