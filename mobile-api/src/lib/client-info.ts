import type { NextRequest } from "next/server";
import { AppError } from "./errors";

/**
 * Device / app details the Flutter app sends on every request (its HTTP interceptor adds them):
 *   X-App-Version: 2.4.1      the app's own version (separate from the /api/v1 contract version)
 *   X-Platform:    android | ios
 *   X-Device-Id:   an id created once per app install
 *   X-Device-Model: the phone's model ("Pixel 8", "iPhone 15"), optional: shown in the signed-in devices list
 * and the standard Accept-Language (en | ar): the app's language, kept for push notifications.
 * All optional in general; POST /devices/register requires X-Device-Id and X-Platform.
 * Missing or malformed values come back as null, so a bad header never breaks a request.
 */
export interface ClientInfo {
  appVersion: string | null;
  platform: "android" | "ios" | null;
  deviceId: string | null;
  /** The phone's model (X-Device-Model), for the signed-in devices list */
  model: string | null;
  locale: "en" | "ar" | null;
}

const PLATFORMS = ["android", "ios"] as const;
const LOCALES = ["en", "ar"] as const;
const DEVICE_ID = /^[A-Za-z0-9._:-]{1,200}$/;
const VERSION = /^[0-9A-Za-z._+ -]{1,50}$/;
const MODEL = /^[^\u0000-\u001f]{1,100}$/;

function header(req: NextRequest, name: string, pattern: RegExp) {
  const value = req.headers.get(name)?.trim();
  return value && pattern.test(value) ? value : null;
}

export function readClientInfo(req: NextRequest): ClientInfo {
  const platform = req.headers.get("x-platform")?.trim().toLowerCase();
  // "ar", "AR", "ar-QA,en;q=0.8" -> "ar"
  const locale = req.headers.get("accept-language")?.trim().toLowerCase().slice(0, 2);
  return {
    appVersion: header(req, "x-app-version", VERSION),
    platform: PLATFORMS.includes(platform as never) ? (platform as ClientInfo["platform"]) : null,
    deviceId: header(req, "x-device-id", DEVICE_ID),
    model: header(req, "x-device-model", MODEL),
    locale: LOCALES.includes(locale as never) ? (locale as ClientInfo["locale"]) : null,
  };
}

/** For endpoints that need to know the device: X-Device-Id and X-Platform must be there and valid. */
export function requireDevice(client: ClientInfo) {
  const missing = [!client.deviceId && "X-Device-Id", !client.platform && "X-Platform (android or ios)"].filter(Boolean);
  if (missing.length) {
    throw new AppError("INVALID_DEVICE_HEADERS", `Missing or invalid header: ${missing.join(", ")}`);
  }
  return { deviceId: client.deviceId!, platform: client.platform! };
}

/**
 * The address the request came to (https://app-api.cleany.qa behind nginx, which passes Host and X-Forwarded-Proto),
 * for links in emails when PUBLIC_API_URL isn't set.
 */
export function requestOrigin(req: Request): string | null {
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim();
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return null;
  const proto = (req.headers.get("x-forwarded-proto") ?? "").split(",")[0].trim() || (/^(localhost|127\.)/.test(host) ? "http" : "https");
  return `${proto === "http" ? "http" : "https"}://${host}`;
}
