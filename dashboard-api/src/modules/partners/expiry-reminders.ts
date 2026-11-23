import { daysLeft, documentNotice, licenceNotice, reminderStage, type ExpiringDocument } from "@cleany/rules/documents";
import { BEFORE_APPROVAL } from "@cleany/rules/partners";
import { todayInQatar } from "@cleany/server/documents";
import { queryRows, withTransaction } from "@/lib/db";
import { noticeCompany } from "./common";

// The expiry-reminders job (modules/jobs, every hour; Cleany Mart delivery 7): a company's CR certificate and trade
// licence, and its drivers' licences, 30 and 7 days before and on the last valid day; a date added once it had passed
// gets one "expired" notice. Each stage goes once a date (expiry_reminders): a corrected date starts them again. None
// while a renewal waits for Cleany's team (the company did its part). The company's bell, and an email to its owners.

/** At most this many reminders a run (the rest wait for the next hour) */
const PER_RUN = 200;

/** The stage due today, in SQL, for a date column (as @cleany/rules/documents reminderStage) */
const STAGE = (col: string) => `CASE WHEN ${col} - $1::date <= 0 THEN 0 WHEN ${col} - $1::date <= 7 THEN 7 ELSE 30 END`;

export async function sendExpiryReminders() {
  const today = todayInQatar();
  const [docs, licences] = await Promise.all([
    queryRows<{ id: string; company_id: string; kind: ExpiringDocument; expires_on: string }>(
      `SELECT a.id, d.company_id, d.kind, to_char(d.expires_on, 'YYYY-MM-DD') AS expires_on
         FROM company_documents d
         JOIN attachments a ON a.id = d.attachment_id AND a.status = 'active' AND a.purpose = 'doc_' || d.kind
         JOIN companies c ON c.id = d.company_id AND c.kind = 'partner' AND c.deleted_at IS NULL AND NOT (c.partner_status = ANY($2::text[]))
        WHERE d.status = 'approved' AND d.expires_on IS NOT NULL AND d.expires_on <= $1::date + 30
          AND NOT EXISTS (SELECT 1 FROM company_documents p JOIN attachments pa ON pa.id = p.attachment_id AND pa.status = 'active'
                           WHERE p.company_id = d.company_id AND p.kind = d.kind AND p.status = 'pending')
          AND NOT EXISTS (SELECT 1 FROM expiry_reminders r WHERE r.subject_type = 'document' AND r.subject_id = a.id
                           AND r.expires_on = d.expires_on AND r.stage = ${STAGE("d.expires_on")})
        ORDER BY d.expires_on
        LIMIT $3`,
      [today, [...BEFORE_APPROVAL, "declined"], PER_RUN],
    ),
    queryRows<{ id: string; company_id: string; name: string; name_ar: string; expires_on: string }>(
      `SELECT s.id, s.company_id, s.name, s.name_ar, to_char(s.licence_expiry, 'YYYY-MM-DD') AS expires_on
         FROM company_staff s
         JOIN companies c ON c.id = s.company_id AND c.deleted_at IS NULL
        WHERE s.is_driver AND s.status = 'active' AND s.licence_expiry IS NOT NULL AND s.licence_expiry <= $1::date + 30
          AND NOT EXISTS (SELECT 1 FROM expiry_reminders r WHERE r.subject_type = 'licence' AND r.subject_id = s.id
                           AND r.expires_on = s.licence_expiry AND r.stage = ${STAGE("s.licence_expiry")})
        ORDER BY s.licence_expiry
        LIMIT $2`,
      [today, PER_RUN],
    ),
  ]);

  let sent = 0;
  const remind = async (subject: "document" | "licence", id: string, companyId: string, expiresOn: string, notice: Parameters<typeof noticeCompany>[2], data: Record<string, unknown>) => {
    const stage = reminderStage(expiresOn, today);
    if (stage === null) return;
    // Marked first (one per stage and date, even with two instances), told in the same transaction
    const email = await withTransaction(async (tx) => {
      const mark = await tx.query(`INSERT INTO expiry_reminders (subject_type, subject_id, expires_on, stage) VALUES ($1, $2, $3::date, $4) ON CONFLICT DO NOTHING`, [subject, id, expiresOn, stage]);
      if (!mark.rowCount) return null;
      return noticeCompany(tx, companyId, notice, { ...data, expiresOn, stage });
    });
    if (!email) return;
    sent += 1;
    await email().catch((error) => console.error("[jobs] expiry reminder email", error));
  };

  for (const d of docs) {
    const kind = daysLeft(d.expires_on, today) < 0 ? "document_expired" : "document_expiring";
    await remind("document", d.id, d.company_id, d.expires_on, documentNotice(kind, { document: d.kind, expiresOn: d.expires_on, today }), { documentId: d.id, kind: d.kind });
  }
  for (const s of licences) {
    const kind = daysLeft(s.expires_on, today) < 0 ? "driver_licence_expired" : "driver_licence_expiring";
    await remind("licence", s.id, s.company_id, s.expires_on, licenceNotice(kind, { name: s.name, nameAr: s.name_ar, expiresOn: s.expires_on, today }), { staffId: s.id });
  }
  return { documents: docs.length, licences: licences.length, sent };
}
