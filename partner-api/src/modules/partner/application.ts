import { z } from "zod";
import { PARTNER_KIT } from "@cleany/rules/kits";
import {
  applicationEditable,
  applicationGaps,
  canMove,
  companyNotice,
  DOCUMENT_KINDS,
  DOCUMENT_LIMITS,
  documentKind,
  documentPurpose,
  type ApplicationFields,
} from "@cleany/rules/partners";
import { isUniqueViolation, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { normalizePhone, toIso } from "@/utils/validation";
import { addEvent } from "./events";
import { assertKnown, assertPartner, loadCompany, wrongStep, type CompanyRow } from "./company";
import { ATTACHMENT_COLUMNS, formFile, presentFile, readForm, removeCurrent, savePrivateFile, type AttachmentRow } from "./files";
import { emailTeam, later, noticeCompany } from "./notify";

// The company's application to the partner program (the Team app's "apply"; the dashboard's Getting started):
// company, contact person, the catalogue's categories it works in, operations (areas, team size, days and hours,
// emergency call-outs), documents (the CR certificate is required) and a final review with consent. It can be
// saved as it is filled in and changed until it is sent, when Cleany's team asks for more information, and to
// apply again after a decline. Sending it tells the company and Cleany's partnerships team.

const kitKeys = (list: Array<{ k: string }>) => list.map((o) => o.k) as [string, ...string[]];
const say = (o: { en: string; ar: string }) => ({ en: o.en, ar: o.ar });

// ---------------------------------------------------------------- what the form offers

// GET /api/v1/application/options -> the categories and areas to pick from, the kit's lists, the documents and their limits
export const optionsRoute = route(async () => {
  const [categories, areas] = await Promise.all([
    queryRows<{ key: string; family: string; name_en: string; name_ar: string; description_en: string; description_ar: string }>(
      `SELECT key, family, name_en, name_ar, description_en, description_ar FROM service_categories WHERE is_active ORDER BY sort_order, key`,
    ),
    queryRows<{ key: string; name_en: string; name_ar: string }>(`SELECT key, name_en, name_ar FROM service_areas WHERE is_active ORDER BY sort_order, key`),
  ]);
  const kit = PARTNER_KIT;
  return ok({
    categories: categories.map((c) => ({ key: c.key, family: c.family, nameEn: c.name_en, nameAr: c.name_ar, descriptionEn: c.description_en, descriptionAr: c.description_ar })),
    areas: areas.map((a) => ({ key: a.key, nameEn: a.name_en, nameAr: a.name_ar })),
    companyTypes: kit.company_types.map((o) => ({ key: o.k, ...say(o) })),
    cities: kit.cities.map((o) => ({ key: o.k, ...say(o) })),
    employees: kit.employees.map((o) => ({ key: o.k, ...say(o) })),
    days: kit.days.map((o) => ({ key: o.k, ...say(o) })),
    emergency: kit.emergency.map((o) => ({ key: o.k, ...say(o) })),
    documents: kit.doc_kinds.map((d) => ({ kind: d.k, required: d.required, multiple: d.multiple, ...say(d) })),
    upload: DOCUMENT_LIMITS,
    team: kit.team,
  });
});

// ---------------------------------------------------------------- the application as the company sees it

const fields = (c: CompanyRow): ApplicationFields => ({
  legalName: c.legal_name,
  nameEn: c.name_en,
  nameAr: c.name_ar,
  crNumber: c.cr_number ?? "",
  companyType: c.company_type,
  address: c.address,
  city: c.city,
  website: c.website,
  contactName: c.contact_name,
  contactTitle: c.contact_title,
  contactPhone: c.contact_phone,
  contactEmail: c.contact_email,
  categories: c.categories,
  servicesOther: c.services_other,
  areas: c.areas,
  employees: c.employees,
  hours: c.hours ?? {},
  emergency: c.emergency,
});

export async function listDocuments(companyId: string, q?: Queryable) {
  return queryRows<AttachmentRow>(
    `SELECT ${ATTACHMENT_COLUMNS} FROM attachments
      WHERE owner_type = 'company' AND owner_id = $1 AND status = 'active' AND purpose LIKE 'doc\\_%'
      ORDER BY created_at`,
    [companyId],
    q,
  );
}

/** The latest message of a kind from Cleany's team (an information request, a decline) */
async function lastMessage(companyId: string, kind: string) {
  const row = await queryOne<{ message: string | null; created_at: Date }>(
    `SELECT message, created_at FROM company_events WHERE company_id = $1 AND kind = $2 AND NOT internal ORDER BY created_at DESC LIMIT 1`,
    [companyId, kind],
  );
  return row ? { message: row.message, at: toIso(row.created_at) } : null;
}

async function loadApplication(user: AuthUser) {
  const c = await loadCompany(user.companyId);
  const docs = await listDocuments(c.id);
  const editable = c.kind === "partner" && applicationEditable(c.partner_status);
  const documents = docs.map((d) => ({ ...presentFile(d), kind: documentKind(d.purpose), removable: editable }));
  const status = PARTNER_KIT.statuses[c.partner_status];
  return {
    status: c.partner_status,
    statusAt: toIso(c.partner_status_at),
    /** The partner kit's stage (1–10; 0 when declined) and what it means for the company */
    stage: status?.stage ?? 0,
    info: status ? { en: status.info_en, ar: status.info_ar } : null,
    /** The company can change it (before sending it, when asked for information, or to apply again) */
    editable,
    /** It can be sent now (all that's missing is in `gaps`) */
    canSubmit: c.kind === "partner" && canMove("submit", c.partner_status),
    application: fields(c),
    documents,
    /** What's still missing before it can be sent: field names, and doc_cr for the CR certificate */
    gaps: applicationGaps(fields(c), documents),
    appliedAt: toIso(c.applied_at),
    submittedAt: toIso(c.submitted_at),
    /** Cleany's latest request for information (while info_required) */
    request: c.partner_status === "info_required" ? await lastMessage(c.id, "info_requested") : null,
    /** Why it was declined (while declined), when the team said */
    declined: c.partner_status === "declined" ? await lastMessage(c.id, "declined") : null,
  };
}

// GET /api/v1/application -> { status, stage, info, editable, canSubmit, application, documents, gaps, request, declined… }
export const getRoute = route(async ({ user }) => ok(await loadApplication(user)));

// ---------------------------------------------------------------- saving it

const text = (max: number) => z.string().trim().max(max);
const phoneOrEmpty = z
  .string()
  .trim()
  .max(30)
  .transform(normalizePhone)
  .refine((v) => v === "" || /^\+?\d{7,15}$/.test(v), "Invalid phone number");
const emailOrEmpty = z.union([z.literal(""), z.string().trim().toLowerCase().max(200).email("Invalid email address")]);
const websiteOrEmpty = z.union([z.literal(""), z.string().trim().max(200).regex(/^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i, "Invalid website")]);
const time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, "Use HH:MM");

export const hoursSchema = z.object({ days: z.enum(kitKeys(PARTNER_KIT.days)).optional(), from: time.optional(), to: time.optional() });

const saveBody = z
  .object({
    legalName: text(160),
    nameEn: text(120),
    nameAr: text(120),
    crNumber: text(40),
    companyType: z.enum(kitKeys(PARTNER_KIT.company_types)).nullable(),
    address: text(300),
    city: z.union([z.literal(""), z.enum(kitKeys(PARTNER_KIT.cities))]),
    website: websiteOrEmpty,
    contactName: text(100),
    contactTitle: text(80),
    contactPhone: phoneOrEmpty,
    contactEmail: emailOrEmpty,
    categories: z.array(text(60).min(1)).max(20),
    servicesOther: text(300),
    areas: z.array(text(60).min(1)).max(60),
    employees: z.enum(kitKeys(PARTNER_KIT.employees)).nullable(),
    hours: hoursSchema,
    emergency: z.enum(kitKeys(PARTNER_KIT.emergency)).nullable(),
  })
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), "Nothing to change");

const COLUMNS: Record<string, string> = {
  legalName: "legal_name",
  nameEn: "name_en",
  nameAr: "name_ar",
  crNumber: "cr_number",
  companyType: "company_type",
  address: "address",
  city: "city",
  website: "website",
  contactName: "contact_name",
  contactTitle: "contact_title",
  contactPhone: "contact_phone",
  contactEmail: "contact_email",
  categories: "categories",
  servicesOther: "services_other",
  areas: "areas",
  employees: "employees",
  hours: "hours",
  emergency: "emergency",
};

// PUT /api/v1/application { any of the application's fields } -> the application (saved as it is: nothing is sent)
export const saveRoute = route(async ({ req, user }) => {
  const body = await parseBody(req, saveBody);
  try {
    await withTransaction(async (tx) => {
      const c = await loadCompany(user.companyId, tx, true);
      assertPartner(c);
      if (!applicationEditable(c.partner_status)) throw new AppError("APPLICATION_LOCKED", "Your application is with Cleany's team: it can't be changed now");
      if (body.categories) await assertKnown("service_categories", body.categories, tx);
      if (body.areas) await assertKnown("service_areas", body.areas, tx);
      const sets: string[] = [];
      const values: unknown[] = [c.id];
      for (const [key, value] of Object.entries(body)) {
        if (value === undefined) continue;
        values.push(key === "hours" ? JSON.stringify({ ...c.hours, ...(value as object) }) : key === "categories" || key === "areas" ? [...new Set(value as string[])] : key === "crNumber" ? (value as string) || null : value);
        sets.push(`${COLUMNS[key]} = $${values.length}`);
      }
      await tx.query(`UPDATE companies SET ${sets.join(", ")} WHERE id = $1`, values);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("CR_TAKEN", "A company with this CR number already applied. Contact Cleany if it's yours.");
    throw error;
  }
  return ok(await loadApplication(user));
});

// ---------------------------------------------------------------- documents

const kindSchema = z.enum(DOCUMENT_KINDS as [string, ...string[]]);

// POST /api/v1/application/documents (multipart: kind = cr · profile · license · other, file: PDF, JPG, PNG or WebP up to 10 MB)
//   -> 201 the document. The CR certificate and the company profile are one each (a new one replaces it); 12 at most.
export const uploadDocumentRoute = route(async ({ req, user }) => {
  const form = await readForm(req);
  const kind = kindSchema.safeParse(String(form.get("kind") ?? ""));
  if (!kind.success) throw new AppError("VALIDATION_ERROR", `kind: ${DOCUMENT_KINDS.join(", ")}`);
  const file = formFile(form, "file", DOCUMENT_LIMITS.maxMb * 1024 * 1024);
  const body = Buffer.from(await file.arrayBuffer());
  const spec = PARTNER_KIT.doc_kinds.find((d) => d.k === kind.data)!;
  const row = await withTransaction(async (tx) => {
    const c = await loadCompany(user.companyId, tx, true);
    assertPartner(c);
    const docs = await listDocuments(c.id, tx);
    const replacing = !spec.multiple && docs.some((d) => d.purpose === documentPurpose(kind.data));
    if (!replacing && docs.length >= DOCUMENT_LIMITS.maxFiles) throw new AppError("TOO_MANY_FILES", `Up to ${DOCUMENT_LIMITS.maxFiles} documents: remove one first`);
    if (!spec.multiple) await removeCurrent(tx, "company", c.id, documentPurpose(kind.data));
    const saved = await savePrivateFile(tx, { name: file.name, body }, { ownerType: "company", ownerId: c.id, purpose: documentPurpose(kind.data), originalName: file.name, user }, `companies/${c.id}`);
    await addEvent(tx, user, { companyId: c.id, kind: "document_added", data: { documentId: saved.id, kind: kind.data, name: saved.original_name } });
    return saved;
  });
  return created({ ...presentFile(row), kind: kind.data, removable: true });
});

// DELETE /api/v1/application/documents/:id -> { id } (while the application can be changed)
export const removeDocumentRoute = route<{ id: string }>(async ({ params, user }) => {
  await withTransaction(async (tx) => {
    const c = await loadCompany(user.companyId, tx, true);
    if (!applicationEditable(c.partner_status)) throw new AppError("APPLICATION_LOCKED", "Your application is with Cleany's team: it can't be changed now");
    const doc = (await listDocuments(c.id, tx)).find((d) => d.id === params.id);
    if (!doc) throw new AppError("DOCUMENT_NOT_FOUND", "This document doesn't exist");
    await tx.query(`UPDATE attachments SET status = 'removed', removed_at = now() WHERE id = $1`, [doc.id]);
    await addEvent(tx, user, { companyId: c.id, kind: "document_removed", data: { documentId: doc.id, kind: documentKind(doc.purpose), name: doc.original_name } });
  });
  return ok({ id: params.id });
});

// ---------------------------------------------------------------- sending it

const submitBody = z.object({ consent: z.literal(true, { errorMap: () => ({ message: "Agree to the terms to send your application" }) }) });

// POST /api/v1/application/submit { consent: true } -> the application (sent: Cleany's partnerships team reviews it)
export const submitRoute = route(async ({ req, user }) => {
  await parseBody(req, submitBody, { consent: "CONSENT_REQUIRED" });
  const out = await withTransaction(async (tx) => {
    const c = await loadCompany(user.companyId, tx, true);
    assertPartner(c);
    if (!canMove("submit", c.partner_status)) throw wrongStep();
    const docs = (await listDocuments(c.id, tx)).map((d) => ({ kind: documentKind(d.purpose) }));
    const gaps = applicationGaps(fields(c), docs);
    if (gaps.length) throw new AppError("APPLICATION_INCOMPLETE", `Still missing: ${gaps.join(", ")}`);
    const again = c.partner_status === "declined";
    await tx.query(
      `UPDATE companies SET partner_status = 'submitted', partner_status_at = now(), submitted_at = now(), applied_at = COALESCE(applied_at, now()), consent_at = now()
       WHERE id = $1`,
      [c.id],
    );
    await addEvent(tx, user, { companyId: c.id, kind: again ? "reapplied" : "applied" });
    const email = await noticeCompany(tx, c.id, companyNotice("applied"));
    return { c, email };
  });
  later(out.email, () => emailTeam("applied", { companyId: out.c.id, company: out.c.name_en || out.c.legal_name, ref: out.c.ref }));
  return ok(await loadApplication(user));
});

const replyBody = z.object({
  message: z.string().trim().min(1, "Write your reply").max(2000),
  /** The documents added for this reply (already uploaded) */
  documentIds: z.array(z.string().uuid()).max(DOCUMENT_LIMITS.maxFiles).default([]),
});

// POST /api/v1/application/reply { message, documentIds? } -> the application (back with Cleany's team)
export const replyRoute = route(async ({ req, user }) => {
  const body = await parseBody(req, replyBody);
  const out = await withTransaction(async (tx) => {
    const c = await loadCompany(user.companyId, tx, true);
    assertPartner(c);
    if (!canMove("reply", c.partner_status)) throw wrongStep();
    const docs = await listDocuments(c.id, tx);
    const attached = docs.filter((d) => body.documentIds.includes(d.id));
    if (attached.length !== new Set(body.documentIds).size) throw new AppError("DOCUMENT_NOT_FOUND", "One of these documents doesn't exist");
    await tx.query(`UPDATE companies SET partner_status = 'under_review', partner_status_at = now() WHERE id = $1`, [c.id]);
    await addEvent(tx, user, {
      companyId: c.id,
      kind: "info_replied",
      message: body.message,
      data: { documents: attached.map((d) => ({ id: d.id, kind: documentKind(d.purpose), name: d.original_name })) },
    });
    return c;
  });
  later(() => emailTeam("info_replied", { companyId: out.id, company: out.name_en || out.legal_name, ref: out.ref, message: body.message }));
  return ok(await loadApplication(user));
});
