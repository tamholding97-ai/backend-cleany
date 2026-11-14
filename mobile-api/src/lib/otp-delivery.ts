import type { Locale } from "@/config/constants";
import { env } from "@/config/env";
import { AppError } from "./errors";
import { isMailConfigured, sendMail } from "./mailer";
import { otpEmail } from "@/modules/auth/auth.emails";
import { APP_NAME } from "@/config/brand";

// Sends one-time codes by email (SMTP) or SMS. SMS goes through SMS_PROVIDER:
//   brevo   : Brevo's transactional SMS API (BREVO_API_KEY, sender BREVO_SMS_SENDER)
//   twilio  : Twilio's Messages API (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and
//             TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM)
//   webhook : POST { to, message } as JSON to SMS_WEBHOOK_URL (Bearer SMS_WEBHOOK_TOKEN), so any
//             SMS gateway can be plugged in behind a small adapter
//   log     : the code is written to the server log (nothing is sent)
// TEMPORARY (until the SMS settings are added): while SMS isn't set up, codes to phone numbers go
// to the server log in production too and the app gets a normal "code sent" answer, so sign-up and
// sign-in by phone can be tried on live (read the code with `pm2 logs <project>-mobile-api`). Once
// SMS_PROVIDER=brevo and BREVO_API_KEY are there, real SMS are sent automatically.
// Email that isn't set up still falls back to the log in development only.

export type OtpChannel = "email" | "sms";
export type OtpPurpose = "register" | "login" | "reset_password" | "change_phone" | "change_email" | "confirm_email";

const isProduction = () => process.env.NODE_ENV === "production";

/** The code every SMS sign-in uses while no SMS gateway is connected (SMS_FIXED_CODE), or null */
export function fixedSmsCode() {
  const e = env();
  return !e.SMS_PROVIDER && e.SMS_FIXED_CODE ? e.SMS_FIXED_CODE : null;
}

function smsProvider(): "brevo" | "twilio" | "webhook" | "log" | "fixed" | null {
  const e = env();
  if (fixedSmsCode()) return "fixed";
  if (e.SMS_PROVIDER === "brevo" && e.BREVO_API_KEY) return "brevo";
  if (e.SMS_PROVIDER === "twilio" && e.TWILIO_ACCOUNT_SID && e.TWILIO_AUTH_TOKEN && (e.TWILIO_MESSAGING_SERVICE_SID || e.TWILIO_FROM)) {
    return "twilio";
  }
  if (e.SMS_PROVIDER === "webhook" && e.SMS_WEBHOOK_URL) return "webhook";
  // No SMS provider: codes by phone are switched off (email only). In development they go to the log.
  if (e.SMS_PROVIDER === "log" || (!e.SMS_PROVIDER && !isProduction())) return "log";
  return null;
}

/** Whether codes can be sent on this channel right now (checked before anything is looked up). */
export function assertChannelAvailable(channel: OtpChannel) {
  const available = channel === "email" ? isMailConfigured() || !isProduction() : smsProvider() !== null;
  if (!available) {
    throw new AppError(
      "OTP_DELIVERY_UNAVAILABLE",
      channel === "email" ? "Codes can't be sent by email right now." : "Signing in or up with a mobile number isn't available yet. Use your email.",
    );
  }
}

/** "1 minute" / "5 minutes", "دقيقة واحدة" / "5 دقائق" */
export function minutesText(minutes: number, locale: Locale) {
  if (locale === "ar") return minutes === 1 ? "دقيقة واحدة" : minutes === 2 ? "دقيقتين" : `${minutes} دقائق`;
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

const SMS_TEXT: Record<OtpPurpose, Record<Locale, (code: string, minutes: number) => string>> = {
  register: {
    en: (c, m) => `${c} is your ${APP_NAME.en} verification code. It expires in ${minutesText(m, "en")}. Don't share it.`,
    ar: (c, m) => `${c} هو رمز التحقق الخاص بك في ${APP_NAME.ar}. صالح لمدة ${minutesText(m, "ar")}. لا تشاركه مع أحد.`,
  },
  login: {
    en: (c, m) => `${c} is your ${APP_NAME.en} sign-in code. It expires in ${minutesText(m, "en")}. Don't share it.`,
    ar: (c, m) => `${c} هو رمز تسجيل الدخول في ${APP_NAME.ar}. صالح لمدة ${minutesText(m, "ar")}. لا تشاركه مع أحد.`,
  },
  reset_password: {
    en: (c, m) => `${c} is your ${APP_NAME.en} password reset code. It expires in ${minutesText(m, "en")}. Don't share it.`,
    ar: (c, m) => `${c} هو رمز إعادة تعيين كلمة المرور في ${APP_NAME.ar}. صالح لمدة ${minutesText(m, "ar")}. لا تشاركه مع أحد.`,
  },
  change_phone: {
    en: (c, m) => `${c} is your ${APP_NAME.en} code to confirm this mobile number. It expires in ${minutesText(m, "en")}. Don't share it.`,
    ar: (c, m) => `${c} هو رمز تأكيد رقم الجوال هذا في ${APP_NAME.ar}. صالح لمدة ${minutesText(m, "ar")}. لا تشاركه مع أحد.`,
  },
  change_email: {
    en: (c, m) => `${c} is your ${APP_NAME.en} code to confirm this email. It expires in ${minutesText(m, "en")}. Don't share it.`,
    ar: (c, m) => `${c} هو رمز تأكيد هذا البريد الإلكتروني في ${APP_NAME.ar}. صالح لمدة ${minutesText(m, "ar")}. لا تشاركه مع أحد.`,
  },
  // Sent by email only (a link and a code): kept for the type
  confirm_email: {
    en: (c, m) => `${c} is your ${APP_NAME.en} code to confirm your email. It expires in ${minutesText(m, "en")}.`,
    ar: (c, m) => `${c} هو رمز تأكيد بريدك الإلكتروني في ${APP_NAME.ar}. صالح لمدة ${minutesText(m, "ar")}.`,
  },
};

const failed = () => new AppError("OTP_DELIVERY_FAILED", "The code couldn't be sent. Please try again.");

export async function deliverOtp(input: {
  channel: OtpChannel;
  to: string;
  name: string | null;
  code: string;
  minutes: number;
  purpose: OtpPurpose;
  locale: Locale;
  /** Android SMS Retriever hash (11 characters): its own last line, so the app reads the code by itself */
  appSignature?: string;
}) {
  const { channel, to, code, minutes, purpose, locale } = input;

  if (channel === "email") {
    if (!isMailConfigured()) {
      console.info(`[otp] (development, no SMTP) ${purpose} code for ${to}: ${code}`);
      return;
    }
    const result = await sendMail(otpEmail({ to, name: input.name, code, minutes, purpose }));
    if (!result.sent) throw failed();
    return;
  }

  const text = SMS_TEXT[purpose][locale](code, minutes);
  const message = input.appSignature ? `${text}\n\n${input.appSignature}` : text;
  if (smsProvider() === "fixed") {
    console.info(`[otp] (no SMS gateway: the fixed code) ${purpose} code for ${to}`);
    return;
  }
  if (smsProvider() === "log") {
    console.info(`[otp] (no SMS provider yet, not sent) SMS to ${to}: ${message}`);
    return;
  }
  if (smsProvider() === "brevo") return sendBrevo(toE164(to), message, purpose);
  if (smsProvider() === "twilio") return sendTwilio(toE164(to), message);
  const { SMS_WEBHOOK_URL, SMS_WEBHOOK_TOKEN } = env();
  try {
    const res = await fetch(SMS_WEBHOOK_URL!, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${SMS_WEBHOOK_TOKEN}` } : {}) },
      body: JSON.stringify({ to, message }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`[otp] SMS webhook answered ${res.status} for ${to}`);
      throw failed();
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error(`[otp] SMS webhook failed for ${to}:`, (error as Error).message);
    throw failed();
  }
}

/**
 * The number in international form for SMS: "+97455123344" stays, "0097455123344" -> "+974…", and a
 * number saved without a country code ("55123344") gets SMS_DEFAULT_COUNTRY_CODE (+974).
 */
export function toE164(phone: string) {
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  return `${env().SMS_DEFAULT_COUNTRY_CODE}${digits.replace(/^0+/, "")}`;
}

/**
 * Brevo transactional SMS: POST /v3/transactionalSMS/sms with the API key. The recipient is the
 * number with its country code and no "+"; unicode is on so Arabic texts arrive as written.
 */
async function sendBrevo(to: string, message: string, purpose: OtpPurpose) {
  const { BREVO_API_KEY, BREVO_SMS_SENDER, BREVO_API_URL } = env();
  try {
    const res = await fetch(`${BREVO_API_URL.replace(/\/$/, "")}/v3/transactionalSMS/sms`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "api-key": BREVO_API_KEY! },
      body: JSON.stringify({
        type: "transactional",
        sender: BREVO_SMS_SENDER,
        recipient: to.replace(/^\+/, ""),
        content: message,
        unicodeEnabled: true,
        tag: `otp-${purpose}`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
      console.error(`[otp] Brevo SMS failed (${res.status}, ${detail.code ?? "?"}) for ${to}: ${detail.message ?? ""}`);
      throw failed();
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error(`[otp] Brevo unreachable for ${to}:`, (error as Error).message);
    throw failed();
  }
}

// Twilio errors that mean the number itself can't get the SMS (logged; the member is told to try
// again or use their email): invalid number, not a mobile, blocked region, unsubscribed (STOP)
const TWILIO_NUMBER_ERRORS = new Set([21211, 21214, 21408, 21610, 21612, 21614]);

async function sendTwilio(to: string, message: string) {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_MESSAGING_SERVICE_SID, TWILIO_FROM, TWILIO_API_URL } = env();
  const form = new URLSearchParams({ To: to, Body: message });
  if (TWILIO_MESSAGING_SERVICE_SID) form.set("MessagingServiceSid", TWILIO_MESSAGING_SERVICE_SID);
  else form.set("From", TWILIO_FROM!);
  try {
    const res = await fetch(`${TWILIO_API_URL.replace(/\/$/, "")}/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64")}`,
      },
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => ({}))) as { code?: number; message?: string };
      const kind = detail.code && TWILIO_NUMBER_ERRORS.has(detail.code) ? "number can't receive SMS" : "request failed";
      console.error(`[otp] Twilio ${kind} (${res.status}, code ${detail.code ?? "?"}) for ${to}: ${detail.message ?? ""}`);
      throw failed();
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error(`[otp] Twilio unreachable for ${to}:`, (error as Error).message);
    throw failed();
  }
}

/** "mona@example.com" -> "mo***@example.com"; "+97455123344" -> "+974*****344". For "code sent to …". */
export function maskDestination(channel: OtpChannel, destination: string) {
  if (channel === "email") {
    const [user, domain] = destination.split("@");
    return `${user.slice(0, Math.min(2, user.length - 1))}***@${domain}`;
  }
  const digits = destination.replace(/^\+/, "");
  const visibleEnd = digits.slice(-3);
  const visibleStart = destination.startsWith("+") ? `+${digits.slice(0, 3)}` : digits.slice(0, 2);
  return `${visibleStart}${"*".repeat(Math.max(2, digits.length - visibleStart.replace("+", "").length - 3))}${visibleEnd}`;
}
