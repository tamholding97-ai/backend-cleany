import nodemailer, { type Transporter } from "nodemailer";

export interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Files sent with it (a signed agreement's PDF) */
  attachments?: MailAttachment[];
}

/** `sent: false` never throws: callers decide what to tell the user. */
export type MailResult = { sent: true } | { sent: false; reason: "not_configured" | "failed" | "no_email" };

export interface MailSettings {
  host?: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
}

/** Sending for one API. `settings` is read when a mail goes out; no SMTP host means mails are only logged. */
export function createMailer(settings: () => MailSettings) {
  let transporter: Transporter | null = null;

  function getTransporter() {
    const { host, port, secure, user, pass } = settings();
    if (!host) return null;
    transporter ??= nodemailer.createTransport({ host, port, secure, auth: user ? { user, pass: pass ?? "" } : undefined });
    return transporter;
  }

  /** Whether outgoing email is set up (SMTP_HOST). */
  const isMailConfigured = () => Boolean(settings().host);

  async function sendMail(mail: Mail): Promise<MailResult> {
    const transport = getTransporter();
    if (!transport) {
      // Never log the body: it can contain a password
      console.warn(`[mail] SMTP_HOST not set; not sending "${mail.subject}" to ${mail.to}`);
      return { sent: false, reason: "not_configured" };
    }
    try {
      await transport.sendMail({ from: settings().from, ...mail });
      return { sent: true };
    } catch (error) {
      console.error(`[mail] sending "${mail.subject}" to ${mail.to} failed:`, (error as Error).message);
      return { sent: false, reason: "failed" };
    }
  }

  return { isMailConfigured, sendMail };
}

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** For putting user-entered text (names) into email HTML. */
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
