import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_TERMS } from "@cleany/rules/partners";
import { privateFileHeaders } from "@cleany/server/files";
import { audit } from "@/lib/audit";
import { queryOne } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { getPrivate } from "@/lib/storage";
import { parseBody, route } from "@/middleware/route";
import { requireAny } from "./common";

// The partner program's settings (Partners -> Applications -> Settings): who at Cleany is emailed when a company
// applies, replies, signs, sends its profile or a bank transfer, and the agreement's default terms. And the
// companies' private files (documents, signatures, transfer slips), which only the team opens.

interface FeesValue {
  default_commission_pct?: number;
  default_settlement_days?: number;
  notice_days?: number;
  term_months?: number;
  [key: string]: unknown;
}

async function load() {
  const [partners, fees] = await Promise.all([
    queryOne<{ value: { notify_emails?: string[] } }>(`SELECT value FROM platform_settings WHERE key = 'partners'`, []),
    queryOne<{ value: FeesValue }>(`SELECT value FROM platform_settings WHERE key = 'fees'`, []),
  ]);
  const f = fees?.value ?? {};
  return {
    partners: partners?.value ?? {},
    fees: f,
    view: {
      /** Emailed when a company applies, replies, signs, sends its profile or a transfer */
      notifyEmails: partners?.value.notify_emails ?? [],
      /** What a new agreement starts with (each company's can differ) */
      defaultTerms: {
        commissionPct: Number(f.default_commission_pct ?? DEFAULT_TERMS.commissionPct),
        settlementDays: Number(f.default_settlement_days ?? DEFAULT_TERMS.settlementDays),
        noticeDays: Number(f.notice_days ?? DEFAULT_TERMS.noticeDays),
        termMonths: Number(f.term_months ?? DEFAULT_TERMS.termMonths),
      },
    },
  };
}

// GET /api/v1/partners/settings -> { notifyEmails, defaultTerms: { commissionPct, settlementDays, noticeDays, termMonths } }
export const getRoute = route(async () => ok((await load()).view), { permission: "applications.view" });

const body = z.object({
  notifyEmails: z.array(z.string().trim().toLowerCase().email("Invalid email address").max(200)).max(10),
  defaultTerms: z.object({
    commissionPct: z.coerce.number().min(0).max(100).multipleOf(0.01),
    settlementDays: z.coerce.number().int().min(0).max(365),
    noticeDays: z.coerce.number().int().min(0).max(365),
    termMonths: z.coerce.number().int().min(1).max(120),
  }),
});

// PUT /api/v1/partners/settings { notifyEmails, defaultTerms } -> the settings
export const saveRoute = route(
  async ({ req, user }) => {
    const input = await parseBody(req, body);
    const before = await load();
    const save = (key: string, value: unknown) =>
      queryOne(
        `INSERT INTO platform_settings (key, value, updated_by) VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
        [key, JSON.stringify(value), user.id],
      );
    await save("partners", { ...before.partners, notify_emails: [...new Set(input.notifyEmails)] });
    await save("fees", {
      ...before.fees,
      default_commission_pct: input.defaultTerms.commissionPct,
      default_settlement_days: input.defaultTerms.settlementDays,
      notice_days: input.defaultTerms.noticeDays,
      term_months: input.defaultTerms.termMonths,
    });
    const after = (await load()).view;
    await audit(req, user.id, {
      action: "partner_settings.update",
      entityType: "settings",
      summary: "Partner settings",
      changes: {
        ...(JSON.stringify(before.view.notifyEmails) !== JSON.stringify(after.notifyEmails) ? { notifyEmails: [before.view.notifyEmails, after.notifyEmails] as [unknown, unknown] } : {}),
        ...(JSON.stringify(before.view.defaultTerms) !== JSON.stringify(after.defaultTerms) ? { defaultTerms: [before.view.defaultTerms, after.defaultTerms] as [unknown, unknown] } : {}),
      },
    });
    return ok(after);
  },
  { permission: "applications.manage" },
);

// ---------------------------------------------------------------- the companies' private files

// GET /api/v1/files/:id -> the file: a company's document (applications.view or companies.view), its agreement's signature,
//   or a transfer slip (wallets.view too)
export const fileRoute = route<{ id: string }>(async ({ params, user }) => {
  const row = z.string().uuid().safeParse(params.id).success
    ? await queryOne<{ owner_type: string; storage_key: string; mime_type: string; original_name: string }>(
        `SELECT owner_type, storage_key, mime_type, original_name FROM attachments
          WHERE id = $1 AND status = 'active' AND storage = 'private_local' AND owner_type IN ('company', 'company_agreement', 'wallet_tx')`,
        [params.id],
      )
    : null;
  if (!row) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  requireAny(user, row.owner_type === "wallet_tx" ? ["wallets.view", "companies.view"] : ["applications.view", "companies.view"]);
  const file = await getPrivate(row.storage_key);
  if (!file) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return new NextResponse(new Uint8Array(file), { headers: privateFileHeaders(row.mime_type, row.original_name, file.length) });
});
