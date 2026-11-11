import { createMailer, type Mail, type MailResult } from "@cleany/server/mailer";
import { env } from "@/config/env";

// Sending mail (shared with the other APIs: packages/server/src/mailer.ts), with this API's settings.
const mailer = createMailer(() => {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM } = env();
  return { host: SMTP_HOST, port: SMTP_PORT, secure: SMTP_SECURE, user: SMTP_USER, pass: SMTP_PASS, from: MAIL_FROM };
});
export const { isMailConfigured } = mailer;

/**
 * Sends one email. In development and the tests, MAIL_CATCHER_URL also receives it as JSON, so codes can
 * be read without a mail server. Never throws.
 */
export async function sendMail(mail: Mail): Promise<MailResult> {
  const catcher = env().MAIL_CATCHER_URL;
  if (catcher && process.env.NODE_ENV !== "production") {
    await fetch(catcher, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: mail.to, subject: mail.subject, text: mail.text, attachments: (mail.attachments ?? []).map((x) => ({ filename: x.filename, contentType: x.contentType, size: x.content.length, pdf: x.content.subarray(0, 5).toString("latin1") === "%PDF-" })) }) }).catch(
      (error) => console.error("[mail] catcher:", (error as Error).message),
    );
  }
  return mailer.sendMail(mail);
}
export { escapeHtml, type Mail, type MailResult } from "@cleany/server/mailer";
