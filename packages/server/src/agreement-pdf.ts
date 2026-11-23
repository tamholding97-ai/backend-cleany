import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Queryable } from "./db";
import { escapeHtml } from "./mailer";
import { datedKey } from "./storage";

// The signed Cleany Partnership Agreement as a PDF, for the company and Cleany's team (both APIs).
// It holds exactly what was signed: the text in English and Arabic, the terms, the company's and bank details,
// the drawn signature and the signing record (when, by whom, from where, the SHA-256 fingerprint), and once
// Cleany verifies it, Cleany's countersignature.
//
// Printed by a headless Chrome-family browser (Chrome, Chromium or Edge), which shapes Arabic and mixes right-
// to-left and left-to-right text correctly; PDF libraries for Node don't. The browser is PDF_BROWSER, or found
// in the usual places (on the server: Google Chrome, from setup-server.sh). One print at a time.
//
// Each PDF is kept with the private files (attachments: owner company_agreement, purpose agreement_pdf) and made
// again when what it shows changes: signed again after corrections, verified, or replaced.

type B = { en: string; ar: string };

export interface AgreementPdfData {
  ref: string;
  status: "sent" | "signed" | "corrections" | "verified" | "void";
  version: number;
  document: {
    title: B;
    parties: B;
    clauses: Array<{ h: B; p: B }>;
    signNote?: B | null;
    cleany?: B | null;
    /** Cleany Mart step 6: the Cleany Mart annex (a company that runs a shop) */
    annex?: { title: B; intro: B; clauses: Array<{ h: B; p: B }> } | null;
  };
  terms: { commissionPct: number; settlementDays: number; noticeDays: number; termMonths: number; startDate: string };
  details: {
    signatoryName: string;
    signatoryTitle: string;
    legalName: string;
    crNumber: string;
    address: string;
    bankName: string;
    accountName: string;
    iban: string;
    swift: string | null;
  };
  signedAt: Date;
  signedBy: string | null;
  signedIp: string | null;
  hash: string | null;
  verifiedAt: Date | null;
  verifiedBy: string | null;
  /** The drawn signature (PNG) */
  signature: Buffer | null;
}

const e = (v: unknown) => escapeHtml(String(v ?? ""));
const when = (d: Date, lang: "en" | "ar") =>
  new Intl.DateTimeFormat(lang === "ar" ? "ar-u-nu-latn" : "en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Qatar" }).format(d);
const day = (iso: string, lang: "en" | "ar") => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-u-nu-latn" : "en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, (m || 1) - 1, d || 1)));
};
const pct = (v: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v)}%`;
const iban = (v: string) => v.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();

const STATUS: Record<AgreementPdfData["status"], { tone: string; en: string; ar: string }> = {
  verified: { tone: "ok", en: "Verified and countersigned by Cleany", ar: "تم اعتمادها وتوقيعها من كليني" },
  signed: { tone: "wait", en: "Signed by the company · waiting for Cleany's verification", ar: "وقّعتها الشركة · بانتظار اعتماد كليني" },
  corrections: { tone: "warn", en: "Signed · Cleany asked for corrections: this copy is not in force", ar: "موقّعة · طلبت كليني تصحيحات: هذه النسخة غير سارية" },
  void: { tone: "warn", en: "Replaced: this copy is no longer in force", ar: "تم استبدالها: هذه النسخة لم تعد سارية" },
  sent: { tone: "wait", en: "Not signed yet", ar: "لم تُوقّع بعد" },
};

/** The agreement as a printable page (A4), in English then Arabic */
export function agreementHtml(a: AgreementPdfData) {
  const s = STATUS[a.status];
  const d = a.details;
  const text = (lang: "en" | "ar") => `
    <section class="text" dir="${lang === "ar" ? "rtl" : "ltr"}" lang="${lang}">
      <h2>${e(a.document.title[lang])}</h2>
      <p class="parties">${e(a.document.parties[lang])}</p>
      <ol class="clauses">
        ${a.document.clauses.map((c) => `<li><h3>${e(c.h[lang])}</h3><p>${e(c.p[lang])}</p></li>`).join("")}
      </ol>
      ${
        a.document.annex
          ? `<h2 class="annex">${e(a.document.annex.title[lang])}</h2>
      <p class="parties">${e(a.document.annex.intro[lang])}</p>
      <ol class="clauses">
        ${a.document.annex.clauses.map((c) => `<li><h3>${e(c.h[lang])}</h3><p>${e(c.p[lang])}</p></li>`).join("")}
      </ol>`
          : ""
      }
      ${a.document.signNote ? `<p class="note">${e(a.document.signNote[lang])}</p>` : ""}
    </section>`;
  const row = (en: string, ar: string, value: string, ltr = false) =>
    `<tr><th><span>${e(en)}</span><span dir="rtl" lang="ar">${e(ar)}</span></th><td${ltr ? ' dir="ltr"' : ' dir="auto"'}>${value ? e(value) : "—"}</td></tr>`;
  const signature = a.signature ? `<img class="sig" alt="" src="data:image/png;base64,${a.signature.toString("base64")}">` : `<div class="sig none">—</div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${e(a.document.title.en)} · ${e(a.ref)}</title>
<style>
  @page { size: A4; margin: 16mm 15mm; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: "Segoe UI", Tahoma, "Noto Sans", "Noto Sans Arabic", "DejaVu Sans", Arial, sans-serif; color: #1E1914; font-size: 10pt; line-height: 1.5; background: #fff; }
  [dir="rtl"] { line-height: 1.65; }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; border-bottom: 3px solid #C9A86A; padding-bottom: 8px; margin-bottom: 10px; }
  .brand { font-size: 8.5pt; letter-spacing: .14em; text-transform: uppercase; color: #80612F; }
  header h1 { margin: 2px 0 0; font-size: 17pt; }
  header h1 span { display: block; font-size: 13pt; color: #5A4F45; font-weight: 600; }
  .meta { text-align: end; font-size: 8.5pt; color: #5A4F45; white-space: nowrap; }
  .status { border-radius: 8px; padding: 7px 11px; margin: 8px 0 12px; font-weight: 600; font-size: 9.5pt; display: flex; justify-content: space-between; gap: 12px; }
  .status.ok { background: #E4F3EC; color: #1E6B47; }
  .status.wait { background: #F7F2EA; color: #80612F; }
  .status.warn { background: #FBE9E7; color: #A3302A; }
  h2 { font-size: 13pt; margin: 0 0 6px; text-align: center; }
  h3 { font-size: 10pt; margin: 0 0 2px; }
  .label { font-size: 8.5pt; letter-spacing: .1em; text-transform: uppercase; color: #80612F; font-weight: 700; margin: 14px 0 6px; display: flex; justify-content: space-between; }
  table { width: 100%; border-collapse: collapse; font-size: 9.2pt; page-break-inside: avoid; }
  th, td { border-bottom: 1px solid #E6DDD0; padding: 4px 6px; vertical-align: top; text-align: start; }
  th { width: 42%; font-weight: 600; color: #5A4F45; }
  th span { display: block; }
  th span[lang="ar"] { font-weight: 500; }
  .terms td { font-weight: 600; }
  .text { page-break-before: always; font-size: 9.2pt; line-height: 1.42; }
  .text[dir="rtl"] { line-height: 1.55; }
  .parties { margin: 0 0 10px; }
  .annex { margin-top: 14px; }
  .clauses { margin: 0; padding-inline-start: 20px; }
  .clauses li { margin: 0 0 5px; page-break-inside: avoid; }
  .clauses p { margin: 0; }
  .note { color: #5A4F45; font-size: 9pt; margin-top: 10px; }
  .sign { page-break-before: always; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; page-break-inside: avoid; }
  .box { border: 1px solid #E6DDD0; border-radius: 8px; padding: 10px 12px; }
  .box h4 { margin: 0 0 6px; font-size: 9.5pt; }
  .box h4 span { display: block; font-weight: 500; color: #5A4F45; }
  .sig { display: block; width: 100%; height: 90px; object-fit: contain; background: #fff; border-bottom: 1px solid #1E1914; margin: 4px 0 6px; }
  .sig.none { display: grid; place-items: center; color: #5A4F45; }
  .stamp { border: 2px solid #1E6B47; color: #1E6B47; border-radius: 8px; padding: 10px; text-align: center; font-weight: 700; margin: 4px 0 6px; min-height: 90px; display: flex; flex-direction: column; justify-content: center; gap: 2px; }
  .stamp.pending { border-color: #C9A86A; color: #80612F; font-weight: 600; }
  .small { font-size: 8.5pt; color: #5A4F45; }
  .hash { font-family: Consolas, "DejaVu Sans Mono", monospace; font-size: 7.6pt; word-break: break-all; color: #1E1914; }
  footer { margin-top: 14px; border-top: 1px solid #E6DDD0; padding-top: 6px; font-size: 8pt; color: #5A4F45; }
</style>
</head>
<body>
  <header>
    <div>
      <div class="brand">Cleany · كليني</div>
      <h1>${e(a.document.title.en)}<span dir="rtl" lang="ar">${e(a.document.title.ar)}</span></h1>
    </div>
    <div class="meta">${e(a.ref)}<br>Version ${e(a.version)}</div>
  </header>
  <div class="status ${s.tone}"><span>${e(s.en)}</span><span dir="rtl" lang="ar">${e(s.ar)}</span></div>

  <div class="label"><span>The parties</span><span dir="rtl" lang="ar">الطرفان</span></div>
  <table>
    ${row("Cleany", "كليني", a.document.cleany?.en ?? "Cleany Facility Services W.L.L.")}
    ${row("The partner company", "الشركة الشريكة", d.legalName)}
    ${row("Commercial registration (CR)", "السجل التجاري", d.crNumber, true)}
    ${row("Address", "العنوان", d.address)}
  </table>

  <div class="label"><span>Terms</span><span dir="rtl" lang="ar">الشروط</span></div>
  <table class="terms">
    ${row("Commission on each order", "العمولة على كل طلب", pct(a.terms.commissionPct), true)}
    ${row("Payout after an online payment", "التسوية بعد الدفع الإلكتروني", `${a.terms.settlementDays} days · ${a.terms.settlementDays} يومًا`)}
    ${row("Start date", "تاريخ البدء", `${day(a.terms.startDate, "en")} · ${day(a.terms.startDate, "ar")}`)}
    ${row("Term", "المدة", `${a.terms.termMonths} months · ${a.terms.termMonths} شهرًا`)}
    ${row("Notice to end it", "مدة الإشعار للإنهاء", `${a.terms.noticeDays} days · ${a.terms.noticeDays} يومًا`)}
  </table>

  <div class="label"><span>Bank account for payouts</span><span dir="rtl" lang="ar">الحساب البنكي للتسويات</span></div>
  <table>
    ${row("Bank", "البنك", d.bankName)}
    ${row("Account name", "اسم الحساب", d.accountName)}
    ${row("IBAN", "رقم الآيبان", iban(d.iban), true)}
    ${row("SWIFT", "رمز السويفت", d.swift ?? "", true)}
  </table>
  <p class="small">The English and Arabic texts follow on the next pages. · يلي النصّان الإنجليزي والعربي في الصفحات التالية.</p>

  ${text("en")}
  ${text("ar")}

  <section class="sign">
    <div class="label"><span>Signatures</span><span dir="rtl" lang="ar">التوقيعات</span></div>
    <div class="cols">
      <div class="box">
        <h4>For the partner company<span dir="rtl" lang="ar">عن الشركة الشريكة</span></h4>
        ${signature}
        <div><b dir="auto">${e(d.signatoryName)}</b> · <span dir="auto">${e(d.signatoryTitle)}</span></div>
        <div dir="auto">${e(d.legalName)}</div>
        <div class="small">${e(when(a.signedAt, "en"))} (Qatar)</div>
        <div class="small" dir="rtl" lang="ar">${e(when(a.signedAt, "ar"))} (بتوقيت قطر)</div>
      </div>
      <div class="box">
        <h4>For Cleany<span dir="rtl" lang="ar">عن كليني</span></h4>
        ${
          a.status === "verified" && a.verifiedAt
            ? `<div class="stamp"><span>Verified and countersigned</span><span dir="rtl" lang="ar">تم الاعتماد والتوقيع</span></div>
               <div><b>${e(a.document.cleany?.en?.split(",")[0] ?? "Cleany Facility Services W.L.L.")}</b></div>
               ${a.verifiedBy ? `<div dir="auto">${e(a.verifiedBy)}</div>` : ""}
               <div class="small">${e(when(a.verifiedAt, "en"))} (Qatar)</div>
               <div class="small" dir="rtl" lang="ar">${e(when(a.verifiedAt, "ar"))} (بتوقيت قطر)</div>`
            : `<div class="stamp pending"><span>Countersigned when Cleany verifies it</span><span dir="rtl" lang="ar">توقّع كليني عند اعتمادها</span></div>`
        }
      </div>
    </div>

    <div class="label"><span>Signing record</span><span dir="rtl" lang="ar">سجل التوقيع</span></div>
    <table>
      ${row("Signed online by", "وُقّعت إلكترونيًا بواسطة", [a.signedBy, d.signatoryName].filter(Boolean).filter((v, i, all) => all.indexOf(v) === i).join(" · "))}
      ${row("Signed on", "تاريخ التوقيع", `${when(a.signedAt, "en")} (Qatar)`)}
      ${row("From IP address", "من عنوان IP", a.signedIp ?? "", true)}
      ${a.hash ? `<tr><th><span>Fingerprint (SHA-256) of what was signed</span><span dir="rtl" lang="ar">البصمة الرقمية (SHA-256) لما تم توقيعه</span></th><td class="hash" dir="ltr">${e(a.hash)}</td></tr>` : ""}
    </table>
  </section>

  <footer>${e(a.document.cleany?.en ?? "")}<br><span dir="rtl" lang="ar">${e(a.document.cleany?.ar ?? "")}</span></footer>
</body>
</html>`;
}

// ---------------------------------------------------------------- printing

const CANDIDATES: Record<string, string[]> = {
  linux: ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/microsoft-edge"],
  win32: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    path.join(process.env.LOCALAPPDATA ?? "C:\\", "Google\\Chrome\\Application\\chrome.exe"),
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ],
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ],
};

/** The browser to print with: the configured one, else the first one found */
export function findBrowser(configured?: string) {
  if (configured) return existsSync(configured) ? configured : null;
  return (CANDIDATES[process.platform] ?? []).find((p) => existsSync(p)) ?? null;
}

export class PdfUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfUnavailableError";
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Prints the page to a PDF (one print at a time; up to a minute) */
export function htmlToPdf(html: string, browser: string | null): Promise<Buffer> {
  const job = queue.then(() => print(html, browser));
  queue = job.catch(() => undefined);
  return job;
}

async function print(html: string, browser: string | null) {
  if (!browser) throw new PdfUnavailableError("No browser to print PDFs: install Chromium (apt install chromium) or set PDF_BROWSER");
  // A snap (Ubuntu's Chromium) has its own /tmp and reads only the home folder's files that aren't hidden
  const base = browser.startsWith("/snap/") ? path.join(homedir(), "cleany-pdf") : tmpdir();
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(path.join(base, "print-"));
  try {
    const page = path.join(dir, "page.html");
    const out = path.join(dir, "out.pdf");
    await writeFile(page, html, "utf8");
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--no-pdf-header-footer",
      `--user-data-dir=${path.join(dir, "profile")}`,
      `--print-to-pdf=${out}`,
      pathToFileURL(page).href,
    ];
    // Chromium's sandbox can't run as root (a server's PM2 often is), nor on some CI machines (PDF_NO_SANDBOX=true)
    if (process.platform === "linux" && (process.getuid?.() === 0 || process.env.PDF_NO_SANDBOX === "true")) args.unshift("--no-sandbox");
    await new Promise<void>((resolve, reject) => {
      const child = spawn(browser, args, { stdio: "ignore", windowsHide: true });
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new PdfUnavailableError("Printing the PDF took too long"));
      }, 60_000);
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(new PdfUnavailableError(`The browser didn't start: ${error.message}`));
      });
      child.on("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    const pdf = await readFile(out).catch(() => null);
    if (!pdf || pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new PdfUnavailableError("The browser didn't print the PDF");
    return pdf;
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
  }
}

// ---------------------------------------------------------------- the agreement's PDF, kept

export interface PdfStorage {
  getPrivate: (key: string) => Promise<Buffer | null>;
  putPrivate: (key: string, body: Buffer) => Promise<void>;
}

interface Row {
  id: string;
  company_id: string;
  ref: string;
  status: AgreementPdfData["status"];
  version: number;
  commission_pct: string;
  settlement_days: number;
  notice_days: number;
  term_months: number;
  start_date: string;
  signatory_name: string | null;
  signatory_title: string | null;
  legal_name: string | null;
  cr_number: string | null;
  address: string | null;
  bank_name: string | null;
  account_name: string | null;
  iban: string | null;
  swift: string | null;
  document: AgreementPdfData["document"] | null;
  document_hash: string | null;
  signed_at: Date | null;
  signed_ip: string | null;
  signed_by_name: string | null;
  verified_at: Date | null;
  verified_by_name: string | null;
}

/** The PDF's name: Cleany-Partnership-Agreement-CP-2026-0001(-verified).pdf */
export const agreementPdfName = (ref: string, status: string) => `Cleany-Partnership-Agreement-${ref}${status === "verified" ? "-verified" : ""}.pdf`;

/** The agreement's text when it wasn't kept with the signature (agreements loaded as sample data) */
export type AgreementTextFallback = (a: {
  companyId: string;
  terms: AgreementPdfData["terms"];
  party: { legalName: string; crNumber: string; address: string };
  date: string;
}) => Promise<AgreementPdfData["document"]>;

/**
 * The signed agreement's PDF: the copy kept, or a new one when what it shows has changed. Null when the agreement
 * doesn't exist or isn't signed. Throws PdfUnavailableError when it can't be printed.
 */
export async function agreementPdf(q: Queryable, storage: PdfStorage, agreementId: string, browser: string | null, textFallback?: AgreementTextFallback) {
  const g = (
    await q.query<Row>(
      `SELECT g.id, g.company_id, c.ref, g.status, g.version, g.commission_pct, g.settlement_days, g.notice_days, g.term_months,
              to_char(g.start_date, 'YYYY-MM-DD') AS start_date, g.signatory_name, g.signatory_title, g.legal_name, g.cr_number, g.address,
              g.bank_name, g.account_name, g.iban, g.swift, g.document, g.document_hash, g.signed_at, g.signed_ip,
              cu.name AS signed_by_name, g.verified_at, v.name AS verified_by_name
         FROM company_agreements g
         JOIN companies c ON c.id = g.company_id
         LEFT JOIN company_users cu ON cu.id = g.signed_by
         LEFT JOIN users v ON v.id = g.verified_by
        WHERE g.id = $1`,
      [agreementId],
    )
  ).rows[0];
  if (!g?.signed_at) return null;
  const terms = {
    commissionPct: Number(g.commission_pct),
    settlementDays: g.settlement_days,
    noticeDays: g.notice_days,
    termMonths: g.term_months,
    startDate: g.start_date,
  };
  const document =
    g.document ??
    (textFallback
      ? await textFallback({
          companyId: g.company_id,
          terms,
          party: { legalName: g.legal_name ?? "", crNumber: g.cr_number ?? "", address: g.address ?? "" },
          date: g.signed_at.toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" }),
        })
      : null);
  if (!document) return null;
  const filename = agreementPdfName(g.ref, g.status);

  // What the copy shows: the signed text and details, the status and the verification
  const stamp = createHash("sha256")
    .update([g.document_hash, g.status, g.signed_at.toISOString(), g.verified_at?.toISOString() ?? "", g.verified_by_name ?? ""].join("|"))
    .digest("hex");
  const kept = (
    await q.query<{ id: string; storage_key: string; variants: { stamp?: string } }>(
      `SELECT id, storage_key, variants FROM attachments
        WHERE owner_type = 'company_agreement' AND owner_id = $1 AND purpose = 'agreement_pdf' AND status = 'active'
        ORDER BY created_at DESC LIMIT 1`,
      [g.id],
    )
  ).rows[0];
  if (kept?.variants?.stamp === stamp) {
    const body = await storage.getPrivate(kept.storage_key);
    if (body) return { body, filename, agreementId: g.id, companyId: g.company_id, status: g.status };
  }

  const sig = (
    await q.query<{ storage_key: string }>(
      `SELECT storage_key FROM attachments WHERE owner_type = 'company_agreement' AND owner_id = $1 AND purpose = 'signature' AND status = 'active'
        ORDER BY created_at DESC LIMIT 1`,
      [g.id],
    )
  ).rows[0];
  const body = await htmlToPdf(
    agreementHtml({
      ref: g.ref,
      status: g.status,
      version: g.version,
      document,
      terms,
      details: {
        signatoryName: g.signatory_name ?? "",
        signatoryTitle: g.signatory_title ?? "",
        legalName: g.legal_name ?? "",
        crNumber: g.cr_number ?? "",
        address: g.address ?? "",
        bankName: g.bank_name ?? "",
        accountName: g.account_name ?? "",
        iban: g.iban ?? "",
        swift: g.swift,
      },
      signedAt: g.signed_at,
      signedBy: g.signed_by_name,
      signedIp: g.signed_ip,
      hash: g.document_hash,
      verifiedAt: g.verified_at,
      verifiedBy: g.verified_by_name,
      signature: sig ? await storage.getPrivate(sig.storage_key) : null,
    }),
    browser,
  );

  const id = randomUUID();
  const key = `${datedKey(`companies/${g.company_id}/agreements`, id)}.pdf`;
  await storage.putPrivate(key, body);
  await q.query(
    `UPDATE attachments SET status = 'removed', removed_at = now()
      WHERE owner_type = 'company_agreement' AND owner_id = $1 AND purpose = 'agreement_pdf' AND status = 'active'`,
    [g.id],
  );
  await q.query(
    `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, storage, storage_key, variants)
     VALUES ($1, 'company_agreement', $2, 'agreement_pdf', $3, 'application/pdf', $4, 'private_local', $5, $6)`,
    [id, g.id, filename, body.length, key, JSON.stringify({ stamp })],
  );
  return { body, filename, agreementId: g.id, companyId: g.company_id, status: g.status };
}

/** Sending the PDF: downloaded with its name, never cached */
export function pdfHeaders(filename: string, size: number) {
  return {
    "Content-Type": "application/pdf",
    "Content-Length": String(size),
    "Content-Disposition": `attachment; filename="${filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_")}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
}
