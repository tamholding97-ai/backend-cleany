import { agreementPdf, findBrowser, PdfUnavailableError, type AgreementTextFallback } from "@cleany/server/agreement-pdf";
import type { MailAttachment } from "@cleany/server/mailer";
import { agreementDocument } from "@cleany/rules/partners";
import { env } from "@/config/env";
import { db, queryOne } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { getPrivate, putPrivate } from "@/lib/storage";
import { areaNames, bilingual, categoryNames } from "@/modules/partners/common";

// The signed agreement's PDF (packages/server/src/agreement-pdf.ts), with this API's database, private files and
// browser (PDF_BROWSER, or one found on this computer). The Companies API keeps the same copies.

/** The text from the company's categories and areas, for an agreement kept without it (sample data) */
const textFallback: AgreementTextFallback = async (a) => {
  const c = await queryOne<{ categories: string[]; areas: string[] }>(`SELECT categories, areas FROM companies WHERE id = $1`, [a.companyId]);
  const [services, areas] = await Promise.all([categoryNames(c?.categories ?? []), areaNames(c?.areas ?? [])]);
  return agreementDocument({ terms: a.terms, party: a.party, services: services.map(bilingual), areas: areas.map(bilingual), date: a.date });
};

/** The PDF, or AGREEMENT_NOT_SIGNED / PDF_UNAVAILABLE */
export async function signedAgreementPdf(agreementId: string) {
  try {
    const pdf = await agreementPdf(db, { getPrivate, putPrivate }, agreementId, findBrowser(env().PDF_BROWSER), textFallback);
    if (!pdf) throw new AppError("AGREEMENT_NOT_SIGNED", "This agreement isn't signed yet");
    return pdf;
  } catch (error) {
    if (error instanceof PdfUnavailableError) {
      console.error("[api] agreement PDF:", error.message);
      throw new AppError("PDF_UNAVAILABLE", "The PDF can't be made right now. Try again in a few minutes.");
    }
    throw error;
  }
}

/** The PDF as an email's attachment (none when it can't be made: the email still goes) */
export const agreementAttachment = (agreementId: string) => async (): Promise<MailAttachment[]> => {
  const pdf = await signedAgreementPdf(agreementId);
  return [{ filename: pdf.filename, content: pdf.body, contentType: "application/pdf" }];
};
