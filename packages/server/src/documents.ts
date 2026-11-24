import {
  daysLeft,
  documentHasNumber,
  EXPIRING_DOCUMENTS,
  LICENCE_NUMBER,
  expiryProblem,
  expiryState,
  LICENCE_BLOCK_CODE,
  licenceBlocks,
  renewalPurpose,
  type DocumentStatus,
  type ExpiringDocument,
} from "@cleany/rules/documents";
import { qatarDay } from "@cleany/rules/team";
import type { Queryable } from "./db";
import { AppError } from "./errors";

// Documents that expire (Cleany Mart, delivery 7, part 2), shared by the Companies API (the company's Documents &
// agreement: send the renewed one, add a missing date), the Dashboard API (the company's page, Partners -> Documents)
// and the assignments of deliveries and return pickups (a driver whose licence has expired). The rules are
// @cleany/rules/documents; the dates are company_documents (migration 042), by file.

/** Qatar's day, YYYY-MM-DD */
export const todayInQatar = () => qatarDay(new Date());

const IN_FORCE = EXPIRING_DOCUMENTS.map((k) => `doc_${k}`);
const FILES = [...IN_FORCE, ...EXPIRING_DOCUMENTS.map(renewalPurpose)];

interface DocFileRow {
  id: string;
  purpose: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: Date;
  file_status: "active" | "removed";
  expires_on: string | null;
  licence_no: string | null;
  status: DocumentStatus | null;
  review_note: string | null;
  reviewed_at: Date | null;
}

const fileOf = (r: DocFileRow) => ({ id: r.id, name: r.original_name, mimeType: r.mime_type, sizeBytes: r.size_bytes, createdAt: r.created_at.toISOString() });

/** A date's state today: expiresOn, expiry (missing · expired · expiring · valid) and daysLeft (0: the last day) */
export const expiryOf = (expiresOn: string | null, today: string) => ({ expiresOn, expiry: expiryState(expiresOn, today), daysLeft: expiresOn ? daysLeft(expiresOn, today) : null });

export interface ExpiringEntry {
  kind: ExpiringDocument;
  /** The document in force (none: never sent); `number`: the trade licence's (null: not given; the CR certificate: always) */
  current: (ReturnType<typeof fileOf> & ReturnType<typeof expiryOf> & { number: string | null }) | null;
  /** The renewal sent: waiting for Cleany's team, or turned down (with why) since the one in force */
  renewal:
    | (ReturnType<typeof fileOf> & { expiresOn: string; number: string | null; status: "pending" | "rejected"; note: string | null; reviewedAt: string | null; open: boolean })
    | null;
}

/** A company's CR certificate and trade licence: the one in force and the renewal sent, by kind */
export async function expiringDocuments(q: Queryable, companyId: string, today = todayInQatar()): Promise<ExpiringEntry[]> {
  const { rows } = await q.query<DocFileRow>(
    `SELECT a.id, a.purpose, a.original_name, a.mime_type, a.size_bytes, a.created_at, a.status AS file_status,
            to_char(d.expires_on, 'YYYY-MM-DD') AS expires_on, d.licence_no, d.status, d.review_note, d.reviewed_at
       FROM attachments a LEFT JOIN company_documents d ON d.attachment_id = a.id
      WHERE a.owner_type = 'company' AND a.owner_id = $1 AND a.purpose = ANY($2::text[])
        AND (a.status = 'active' OR d.status = 'rejected')
      ORDER BY a.created_at DESC`,
    [companyId, FILES],
  );
  return EXPIRING_DOCUMENTS.map((kind) => {
    const current = rows.find((r) => r.purpose === `doc_${kind}` && r.file_status === "active") ?? null;
    const renewals = rows.filter((r) => r.purpose === renewalPurpose(kind));
    const renewal =
      renewals.find((r) => r.file_status === "active" && r.status === "pending") ??
      renewals.find((r) => r.status === "rejected" && (!current || r.created_at > current.created_at)) ??
      null;
    return {
      kind,
      current: current ? { ...fileOf(current), ...expiryOf(current.expires_on, today), number: current.licence_no } : null,
      renewal: renewal
        ? {
            ...fileOf(renewal),
            expiresOn: renewal.expires_on!,
            number: renewal.licence_no,
            status: renewal.status as "pending" | "rejected",
            note: renewal.review_note || null,
            reviewedAt: renewal.reviewed_at?.toISOString() ?? null,
            open: renewal.file_status === "active",
          }
        : null,
    };
  });
}

/** The dates of a company's documents in force, by file: { [attachmentId]: expiresOn | null } (none: no date yet) */
export async function documentDates(q: Queryable, ids: string[]) {
  if (!ids.length) return new Map<string, string | null>();
  const { rows } = await q.query<{ attachment_id: string; expires_on: string | null }>(
    `SELECT attachment_id, to_char(expires_on, 'YYYY-MM-DD') AS expires_on FROM company_documents WHERE attachment_id = ANY($1::uuid[])`,
    [ids],
  );
  return new Map(rows.map((r) => [r.attachment_id, r.expires_on]));
}

/** After delivery 8: the trade licences' numbers, by file: { [attachmentId]: number } (none: not given) */
export async function documentNumbers(q: Queryable, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const { rows } = await q.query<{ attachment_id: string; licence_no: string }>(
    `SELECT attachment_id, licence_no FROM company_documents WHERE attachment_id = ANY($1::uuid[]) AND licence_no IS NOT NULL`,
    [ids],
  );
  return new Map(rows.map((r) => [r.attachment_id, r.licence_no]));
}

/** The CR certificate or trade licence in force, by its file (DOCUMENT_NOT_FOUND) */
export async function documentInForce(q: Queryable, companyId: string, attachmentId: string) {
  const { rows } = /^[0-9a-f-]{36}$/i.test(attachmentId)
    ? await q.query<{ id: string; purpose: string; original_name: string; expires_on: string | null; licence_no: string | null }>(
        `SELECT a.id, a.purpose, a.original_name, to_char(d.expires_on, 'YYYY-MM-DD') AS expires_on, d.licence_no
           FROM attachments a LEFT JOIN company_documents d ON d.attachment_id = a.id
          WHERE a.id = $1 AND a.owner_type = 'company' AND a.owner_id = $2 AND a.status = 'active' AND a.purpose = ANY($3::text[])
          FOR UPDATE OF a`,
        [attachmentId, companyId, IN_FORCE],
      )
    : { rows: [] };
  const doc = rows[0];
  if (!doc) throw new AppError("DOCUMENT_NOT_FOUND", "This document doesn't exist");
  return { ...doc, kind: doc.purpose.replace(/^doc_/, "") as ExpiringDocument };
}

/** Records the date of a document in force (approved: the file is the company's document), or clears it */
export async function setDocumentDate(q: Queryable, companyId: string, attachmentId: string, kind: ExpiringDocument, expiresOn: string | null) {
  await q.query(
    `INSERT INTO company_documents (attachment_id, company_id, kind, expires_on, status) VALUES ($1, $2, $3, $4::date, 'approved')
     ON CONFLICT (attachment_id) DO UPDATE SET expires_on = EXCLUDED.expires_on, updated_at = now()`,
    [attachmentId, companyId, kind, expiresOn],
  );
}

/** After delivery 8: records the trade licence's number (a file of the company's: in force, or a renewal), or clears it */
export async function setLicenceNumber(q: Queryable, companyId: string, attachmentId: string, number: string | null) {
  await q.query(
    `INSERT INTO company_documents (attachment_id, company_id, kind, licence_no, status) VALUES ($1, $2, 'trade', $3, 'approved')
     ON CONFLICT (attachment_id) DO UPDATE SET licence_no = EXCLUDED.licence_no, updated_at = now()`,
    [attachmentId, companyId, number],
  );
}

/**
 * After delivery 8: the trade licence's number a request sends, trimmed (spaces in a row made one): null when it's not
 * given and may be left out · NUMBER_REQUIRED · NUMBER_INVALID (up to 40 letters, digits, spaces and - / .) ·
 * NUMBER_NOT_TAKEN (only a trade licence has one)
 */
export function checkLicenceNumber(raw: unknown, kind: string, required = false) {
  const number = (typeof raw === "string" ? raw : raw == null ? "" : String(raw)).trim().replace(/\s+/g, " ");
  if (!number) {
    if (required) throw new AppError("NUMBER_REQUIRED", "Enter the trade licence's number");
    return null;
  }
  if (!documentHasNumber(kind)) throw new AppError("NUMBER_NOT_TAKEN", "Only the trade licence has a number here (the CR number is the company's)");
  if (!LICENCE_NUMBER.test(number)) throw new AppError("NUMBER_INVALID", "The licence number: up to 40 letters, digits, spaces and - / .");
  return number;
}

// ---------------------------------------------------------------- drivers

/** Throws LICENCE_EXPIRED for a driver whose licence has expired: it can't be given deliveries or return pickups */
export function assertLicence(s: { name: string; is_driver: boolean; licence_expiry: string | null }, today = todayInQatar()) {
  if (licenceBlocks(s, today)) {
    throw new AppError(LICENCE_BLOCK_CODE, `${s.name}'s driving licence expired on ${s.licence_expiry}: update it in Team, or choose another driver`, 400, { expiredOn: s.licence_expiry });
  }
}

// ---------------------------------------------------------------- the date asked for

const EXPIRY_TEXT = {
  EXPIRY_INVALID: "Enter the date it expires as YYYY-MM-DD",
  EXPIRY_TOO_FAR: "This date is more than 10 years away: check it",
  EXPIRY_PAST: { company: "This date has passed: send a document that's still valid", cleany: "Enter a date from 2000" },
} as const;

/**
 * The expiry date a request sends (YYYY-MM-DD), checked for who sends it (@cleany/rules/documents expiryProblem): null
 * when it's not given and may be left out · EXPIRY_REQUIRED · EXPIRY_INVALID · EXPIRY_PAST · EXPIRY_TOO_FAR
 */
export function checkExpiry(raw: unknown, who: "company" | "cleany", required: boolean, today = todayInQatar()) {
  const day = typeof raw === "string" ? raw.trim() : raw == null ? "" : String(raw);
  if (!day) {
    if (required) throw new AppError("EXPIRY_REQUIRED", "Enter the date it expires");
    return null;
  }
  const problem = expiryProblem(day, today, who);
  if (problem) throw new AppError(problem, problem === "EXPIRY_PAST" ? EXPIRY_TEXT.EXPIRY_PAST[who] : EXPIRY_TEXT[problem]);
  return day;
}
