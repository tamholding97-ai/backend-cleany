import { createMailer } from "@cleany/server/mailer";
import { env } from "@/config/env";

// Sending mail (shared with the other API: packages/server/src/mailer.ts), with this API's settings
export const { isMailConfigured, sendMail } = createMailer(() => {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM } = env();
  return { host: SMTP_HOST, port: SMTP_PORT, secure: SMTP_SECURE, user: SMTP_USER, pass: SMTP_PASS, from: MAIL_FROM };
});
export { escapeHtml, type Mail, type MailResult } from "@cleany/server/mailer";
