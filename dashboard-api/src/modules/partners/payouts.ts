import { z } from "zod";
import { companyNotice, formatIban } from "@cleany/rules/partners";
import { todayInQatar } from "@cleany/server/documents";
import { cardSettlement, type CardSettlement } from "@cleany/server/settlement";
import { TX_REF } from "@cleany/server/shop";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { addEvent, later, noticeCompany } from "./common";

// Partners -> Wallets -> Payouts (Cleany Mart delivery 8, part 2, step 2b): the card money Cleany owes each shop's
// company (@cleany/server/settlement: payable once the company's payout days have passed since delivery, less returns
// and the payouts so far, and never more than its main wallet's balance), the bank account in its agreement in force,
// and the payouts recorded. Cleany's team pays by bank transfer when it chooses, then records it here: a payout row in
// the company's main wallet (the bank's reference, the day it was made). The company is told (its bell and an email)
// and sees it in its wallet's history, with a receipt. Cleany pays the card gateway's fee: nothing comes off.

interface CompanyRow {
  id: string;
  ref: string;
  name_en: string;
  name_ar: string;
  bank_name: string | null;
  account_name: string | null;
  iban: string | null;
  swift: string | null;
}

interface PayoutRow {
  id: string;
  ref: string;
  company_id: string;
  company_ref: string;
  company_name_en: string;
  company_name_ar: string;
  amount: string;
  reference: string | null;
  paid_on: string | null;
  note: string | null;
  created_at: Date;
  by_name: string | null;
}

const PAYOUT_SELECT = `
  SELECT t.id, t.ref, t.company_id, c.ref AS company_ref, COALESCE(NULLIF(c.name_en, ''), c.legal_name) AS company_name_en, c.name_ar AS company_name_ar,
         -t.amount AS amount, t.reference, to_char(t.paid_on, 'YYYY-MM-DD') AS paid_on, t.note, t.created_at, u.name AS by_name
    FROM wallet_tx t
    JOIN companies c ON c.id = t.company_id
    LEFT JOIN users u ON t.created_by_type = 'admin' AND u.id = t.created_by
   WHERE t.kind = 'payout' AND t.status = 'successful'`;

const presentPayout = (r: PayoutRow) => ({
  id: r.id,
  ref: r.ref,
  company: { id: r.company_id, ref: r.company_ref, nameEn: r.company_name_en, nameAr: r.company_name_ar },
  amount: Number(r.amount),
  /** The bank's reference of Cleany's transfer */
  reference: r.reference,
  /** The day the transfer was made (Qatar) */
  paidOn: r.paid_on,
  note: r.note,
  /** Who at Cleany recorded it */
  by: r.by_name,
  at: r.created_at.toISOString(),
});

const NONE: CardSettlement = { payableNow: 0, due: 0, coming: 0, nextAt: null, paidOut: 0, orders: 0 };

// GET /api/v1/payouts -> { totals: { payableNow, coming, owed }, companies: [{ company, shops, cards, bank, lastPayout }], recent }:
//   every company with a shop's card money (owed now first), and the last 20 payouts
export const listRoute = route(
  async () => {
    const companies = await queryRows<CompanyRow>(
      `SELECT c.id, c.ref, COALESCE(NULLIF(c.name_en, ''), c.legal_name) AS name_en, c.name_ar, g.bank_name, g.account_name, g.iban, g.swift
         FROM companies c
         LEFT JOIN LATERAL (SELECT bank_name, account_name, iban, swift FROM company_agreements
                             WHERE company_id = c.id AND status = 'verified' ORDER BY sent_at DESC LIMIT 1) g ON true
        WHERE c.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM wallet_tx t WHERE t.company_id = c.id AND t.status = 'successful'
                         AND ((t.kind = 'order_payment' AND t.shop_order_id IS NOT NULL) OR t.kind = 'payout'))`,
      [],
    );
    const ids = companies.map((c) => c.id);
    const [cards, shops, last, recent] = await Promise.all([
      Promise.all(ids.map((id) => cardSettlement(db, id))),
      queryRows<{ company_id: string; key: string; name_en: string; name_ar: string }>(
        `SELECT company_id, key, name_en, name_ar FROM shop_stores WHERE company_id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY sort_order, name_en`,
        [ids],
      ),
      queryRows<PayoutRow>(`SELECT DISTINCT ON (t.company_id) * FROM (${PAYOUT_SELECT} AND t.company_id = ANY($1::uuid[])) t ORDER BY t.company_id, t.created_at DESC`, [ids]),
      queryRows<PayoutRow>(`${PAYOUT_SELECT} ORDER BY t.created_at DESC LIMIT 20`, []),
    ]);
    const items = companies
      .map((c, i) => {
        const p = last.find((x) => x.company_id === c.id);
        return {
          company: { id: c.id, ref: c.ref, nameEn: c.name_en, nameAr: c.name_ar },
          shops: shops.filter((s) => s.company_id === c.id).map((s) => ({ key: s.key, nameEn: s.name_en, nameAr: s.name_ar })),
          /** As on its Wallet page: payableNow, due, coming, nextAt, paidOut, orders */
          cards: cards[i] ?? NONE,
          /** The bank account in its agreement in force (null: none on file) */
          bank: c.iban || c.bank_name ? { bankName: c.bank_name, accountName: c.account_name, iban: c.iban ? formatIban(c.iban) : null, swift: c.swift } : null,
          lastPayout: p ? presentPayout(p) : null,
        };
      })
      .sort((a, b) => b.cards.payableNow - a.cards.payableNow || b.cards.coming - a.cards.coming || a.company.nameEn.localeCompare(b.company.nameEn));
    const sum = (f: (c: CardSettlement) => number) => Math.round(items.reduce((s, x) => s + f(x.cards), 0) * 100) / 100;
    return ok({
      totals: { payableNow: sum((c) => c.payableNow), coming: sum((c) => c.coming), owed: items.filter((x) => x.cards.payableNow > 0).length },
      companies: items,
      recent: recent.map(presentPayout),
    });
  },
  { permission: "wallets.view" },
);

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const recordBody = z.object({
  companyId: z.string().uuid(),
  amount: z.number().refine((v) => v > 0 && v <= 1_000_000 && Math.round(v * 100) === v * 100, "An amount above 0 with at most 2 decimals"),
  /** The bank's reference of the transfer */
  reference: z.string().trim().min(1, "The bank's reference of the transfer").max(100),
  /** The day the transfer was made (YYYY-MM-DD, Qatar): today by default, never later */
  paidOn: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  note: z.preprocess(blank, z.string().trim().max(500).optional()),
});

// POST /api/v1/payouts { companyId, amount, reference, paidOn?, note? } -> { payout, cards }: Cleany paid the company
//   its card money by bank transfer: a payout row in its main wallet, and the company is told (bell and email) ·
//   COMPANY_NOT_FOUND · NOTHING_TO_PAY · PAYOUT_TOO_MUCH (more than `payableNow`) · INVALID_DATE (after today)
export const recordRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, recordBody);
    const today = todayInQatar();
    const paidOn = body.paidOn ?? today;
    if (paidOn > today) throw new AppError("INVALID_DATE", "The transfer's day can't be after today");
    const done = await withTransaction(async (tx) => {
      // The company's row first: two payouts never pay the same money
      const c = await queryOne<{ id: string; ref: string; name_en: string }>(
        `SELECT id, ref, COALESCE(NULLIF(name_en, ''), legal_name) AS name_en FROM companies WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [body.companyId],
        tx,
      );
      if (!c) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
      const cards = await cardSettlement(tx, c.id);
      if (!cards || cards.payableNow <= 0) throw new AppError("NOTHING_TO_PAY", "Cleany owes this company nothing now");
      if (body.amount > cards.payableNow) throw new AppError("PAYOUT_TOO_MUCH", `Cleany owes this company QAR ${cards.payableNow.toFixed(2)} now`);
      const main = await queryOne<{ balance: string }>(`SELECT balance FROM company_wallets WHERE company_id = $1 AND category_key IS NULL`, [c.id], tx);
      const row = await queryOne<{ id: string; ref: string }>(
        `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, reference, note, paid_on, balance_after, created_by_type, created_by, decided_by, decided_at)
         VALUES ($1, ${TX_REF}, 'payout', 'bank_transfer', $2, 'successful', $3, $4, $5, $6, 'admin', $7, $7, now())
         RETURNING id, ref`,
        [c.id, -body.amount, body.reference, body.note ?? null, paidOn, Math.round((Number(main?.balance ?? 0) - body.amount) * 100) / 100, user.id],
        tx,
      );
      await addEvent(tx, user, { companyId: c.id, kind: "payout_sent", data: { payoutId: row!.id, ref: row!.ref, amount: body.amount, reference: body.reference } });
      const email = await noticeCompany(tx, c.id, companyNotice("payout_sent", { amount: body.amount, reference: body.reference }), { ref: row!.ref });
      return { id: row!.id, ref: row!.ref, company: c, email };
    });
    later(done.email);
    await audit(req, user.id, { action: "payout.sent", entityType: "wallet_tx", entityId: done.id, summary: `${done.company.name_en} (${done.company.ref}): ${done.ref} QAR ${body.amount.toFixed(2)} · ${body.reference}` });
    const payout = await queryOne<PayoutRow>(`${PAYOUT_SELECT} AND t.id = $1`, [done.id]);
    return ok({ payout: presentPayout(payout!), cards: await cardSettlement(db, done.company.id) });
  },
  { permission: "wallets.manage" },
);
