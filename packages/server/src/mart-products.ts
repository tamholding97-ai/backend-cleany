import { inflateRawSync } from "node:zlib";
import { z } from "zod";
import { buyGetText, OFFER_MAX, offerOn, PRODUCT_UNIT_NAMES, PRODUCT_UNITS, type ProductUnit } from "@cleany/rules/shop";
import { qatarDay } from "@cleany/rules/team";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { createCategory } from "./mart";
import { adjustStock, moveStock } from "./shop";

// Cleany Mart, step 2 (docs/mart/README.md): a product's details (brand, unit, SKU, barcode, warnings, its safety data
// sheet, a limit per order), its sizes and packs (products of one group, each with its own price, SKU and stock), and
// adding or changing many products at once from an Excel (.xlsx) or CSV file, checked first (a preview) and then
// applied. Shared by the Companies API (a partner's own shops) and the Dashboard API (any shop).

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (v: string) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

// ---------------------------------------------------------------- the details

/** The details' columns, for a SELECT over shop_products `p` */
export const MART_PRODUCT_COLUMNS = `p.group_id, p.sku, p.barcode, p.brand_en, p.brand_ar, p.unit, p.warning_en, p.warning_ar, p.sds_url, p.max_per_order,
       p.review_status, p.review_note, p.cleany_hidden, p.hidden_note,
       p.offer_buy, p.offer_get, to_char(p.offer_from, 'YYYY-MM-DD') AS offer_from, to_char(p.offer_to, 'YYYY-MM-DD') AS offer_to`;
export interface MartProductRow {
  group_id: string | null;
  sku: string;
  barcode: string;
  brand_en: string;
  brand_ar: string;
  unit: ProductUnit;
  warning_en: string;
  warning_ar: string;
  sds_url: string;
  max_per_order: number | null;
  review_status: "pending" | "approved" | "rejected";
  review_note: string;
  cleany_hidden: boolean;
  hidden_note: string;
  offer_buy: number | null;
  offer_get: number | null;
  offer_from: string | null;
  offer_to: string | null;
}

/** A product's Buy X get Y (delivery 7 part 5) as the dashboards read it: `on` today, its words; null: none */
export function presentOffer(r: Pick<MartProductRow, "offer_buy" | "offer_get" | "offer_from" | "offer_to">, today = qatarDay(new Date())) {
  if (!r.offer_buy || !r.offer_get) return null;
  const o = { buy: r.offer_buy, get: r.offer_get, from: r.offer_from, to: r.offer_to };
  return { ...o, on: offerOn(o, today), text: buyGetText(o) };
}

export const presentMartProduct = (r: MartProductRow) => ({
  /** Its sizes and packs share this (null: it has none) */
  group: r.group_id,
  sku: r.sku,
  barcode: r.barcode,
  brandEn: r.brand_en,
  brandAr: r.brand_ar,
  unit: r.unit,
  warningEn: r.warning_en,
  warningAr: r.warning_ar,
  /** A link to its safety data sheet (chemicals) */
  sdsUrl: r.sds_url || null,
  /** At most this many in one order (null: the shop's own limit) */
  maxPerOrder: r.max_per_order,
  /** Cleany's review: pending (not in the app yet) · approved · rejected (`note`: why) */
  review: { status: r.review_status, note: r.review_note || null },
  /** Hidden from the app by Cleany (`note`: why) */
  cleanyHidden: { hidden: r.cleany_hidden, note: r.hidden_note || null },
  /** Buy X, get Y free (delivery 7 part 5): { buy, get, from, to, on (today), text }; null: none */
  offer: presentOffer(r),
});

const https = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^https:\/\/[^\s]+$/i.test(v), "A link starting with https://");
export const martProductFields = {
  sku: z.string().trim().max(60).default(""),
  barcode: z
    .string()
    .trim()
    .max(40)
    .regex(/^[0-9A-Za-z-]*$/, "Digits and letters only")
    .default(""),
  brandEn: z.string().trim().max(60).default(""),
  brandAr: z.string().trim().max(60).default(""),
  unit: z.enum(PRODUCT_UNITS).default("piece"),
  warningEn: z.string().trim().max(1000).default(""),
  warningAr: z.string().trim().max(1000).default(""),
  sdsUrl: https.default(""),
  maxPerOrder: z.number().int().min(1).max(999).nullable().default(null),
  /** Buy X, get Y free (delivery 7 part 5), from and to a day (Qatar; none: from now, until it's taken off); null: none */
  offer: z
    .object({
      buy: z.number().int().min(1).max(OFFER_MAX),
      get: z.number().int().min(1).max(OFFER_MAX),
      from: z.string().regex(DAY, "A day: YYYY-MM-DD").refine(realDay, "A day: YYYY-MM-DD").nullable().default(null),
      to: z.string().regex(DAY, "A day: YYYY-MM-DD").refine(realDay, "A day: YYYY-MM-DD").nullable().default(null),
    })
    .refine((o) => !o.from || !o.to || o.from <= o.to, { message: "On or after the first day", path: ["to"] })
    .nullable()
    .default(null),
};
export type OfferInput = { buy: number; get: number; from: string | null; to: string | null } | null;

/**
 * One offer at a time (delivery 7 part 5): Buy X get Y ends a price before the offer, and a price before the offer
 * ends Buy X get Y; both at once: VALIDATION_ERROR. The columns to clear (left out when given already).
 */
export function oneOffer(b: { wasPrice?: number | null; offer?: OfferInput }): Array<[string, unknown]> {
  if (b.offer && b.wasPrice) throw new AppError("VALIDATION_ERROR", "One offer at a time: a price before the offer, or Buy X get Y free", 400, { field: "offer" });
  if (b.offer && b.wasPrice === undefined) return [["was_price", null]];
  if (b.wasPrice && b.offer === undefined) return OFFER_COLUMNS.map((c) => [c, null]);
  return [];
}
const OFFER_COLUMNS = ["offer_buy", "offer_get", "offer_from", "offer_to"];

/** The details' columns and values to write (left out when not given) */
export const martProductColumns = (b: Partial<{ sku: string; barcode: string; brandEn: string; brandAr: string; unit: string; warningEn: string; warningAr: string; sdsUrl: string; maxPerOrder: number | null; offer: OfferInput }>): Array<[string, unknown]> => [
  ["sku", b.sku],
  ["barcode", b.barcode],
  ["brand_en", b.brandEn],
  ["brand_ar", b.brandAr],
  ["unit", b.unit],
  ["warning_en", b.warningEn],
  ["warning_ar", b.warningAr],
  ["sds_url", b.sdsUrl],
  ["max_per_order", b.maxPerOrder],
  ["offer_buy", b.offer === undefined ? undefined : (b.offer?.buy ?? null)],
  ["offer_get", b.offer === undefined ? undefined : (b.offer?.get ?? null)],
  ["offer_from", b.offer === undefined ? undefined : (b.offer?.from ?? null)],
  ["offer_to", b.offer === undefined ? undefined : (b.offer?.to ?? null)],
];

/** An SKU is the shop's own: SKU_TAKEN when another of its products has it */
export async function checkSku(q: Queryable, storeKey: string, sku: string | undefined, exceptId: string | null = null) {
  if (!sku) return;
  const { rows } = await q.query(`SELECT 1 FROM shop_products WHERE store_key = $1 AND lower(sku) = lower($2) AND deleted_at IS NULL AND ($3::uuid IS NULL OR id <> $3)`, [storeKey, sku, exceptId]);
  if (rows.length) throw new AppError("SKU_TAKEN", "Another product of this shop has this SKU");
}

// ---------------------------------------------------------------- sizes and packs

/**
 * The group a new size or pack of `variantOf` joins (the product's own group, or a new one with its id), so both are
 * one product in the app with a choice of sizes. VARIANT_NOT_FOUND: not a product of the same shop.
 */
export async function joinGroup(tx: Queryable, storeKey: string, variantOf: string) {
  const { rows } = UUID.test(variantOf)
    ? await tx.query<{ id: string; group_id: string | null; store_key: string }>(`SELECT id, group_id, store_key FROM shop_products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [variantOf])
    : { rows: [] as Array<{ id: string; group_id: string | null; store_key: string }> };
  const parent = rows[0];
  if (!parent || parent.store_key !== storeKey) throw new AppError("VARIANT_NOT_FOUND", "Choose one of this shop's products");
  const group = parent.group_id ?? parent.id;
  if (!parent.group_id) await tx.query(`UPDATE shop_products SET group_id = $2 WHERE id = $1`, [parent.id, group]);
  return group;
}

/** A product leaves its group (one left alone isn't a group any more) */
export async function leaveGroup(tx: Queryable, id: string) {
  const { rows } = await tx.query<{ group_id: string | null }>(`UPDATE shop_products p SET group_id = NULL FROM (SELECT group_id FROM shop_products WHERE id = $1) g WHERE p.id = $1 RETURNING g.group_id`, [id]);
  const group = rows[0]?.group_id;
  if (group) await tx.query(`UPDATE shop_products SET group_id = NULL WHERE group_id = $1 AND (SELECT count(*) FROM shop_products x WHERE x.group_id = $1 AND x.deleted_at IS NULL) < 2`, [group]);
}

/** Each product's other sizes and packs (removed ones left out), cheapest first */
export async function siblingsOf(q: Queryable, ids: string[]) {
  const out = new Map<string, Array<{ id: string; nameEn: string; sizeEn: string; sizeAr: string; price: number; stock: number; active: boolean }>>();
  if (!ids.length) return out;
  const { rows } = await q.query<{ of: string; id: string; name_en: string; size_en: string; size_ar: string; price: string; stock: number; is_active: boolean }>(
    `SELECT o.id AS of, s.id, s.name_en, s.size_en, s.size_ar, s.price, s.stock, s.is_active
       FROM shop_products o JOIN shop_products s ON s.group_id = o.group_id AND s.id <> o.id AND s.deleted_at IS NULL
      WHERE o.id = ANY($1::uuid[]) AND o.group_id IS NOT NULL ORDER BY s.price, s.size_en`,
    [ids],
  );
  for (const r of rows) {
    const list = out.get(r.of) ?? [];
    list.push({ id: r.id, nameEn: r.name_en, sizeEn: r.size_en, sizeAr: r.size_ar || r.size_en, price: Number(r.price), stock: r.stock, active: r.is_active });
    out.set(r.of, list);
  }
  return out;
}

// ---------------------------------------------------------------- reading a spreadsheet

const xmlText = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** The files in a .zip (an .xlsx is one) */
function unzip(buf: Buffer) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new AppError("IMPORT_FILE_INVALID", "The file can't be read: save it as .xlsx or .csv");
  const files = new Map<string, Buffer>();
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0 && buf.readUInt32LE(at) === 0x02014b50; n--) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLength);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    if (name.startsWith("xl/") && (method === 0 || method === 8)) files.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return files;
}

/** The first sheet of an .xlsx, as rows of texts with their row numbers */
function readXlsx(buf: Buffer): Array<{ line: number; cells: string[] }> {
  const files = unzip(buf);
  const book = files.get("xl/workbook.xml")?.toString("utf8") ?? "";
  const rels = files.get("xl/_rels/workbook.xml.rels")?.toString("utf8") ?? "";
  const rid = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(book)?.[1];
  const target = rid ? new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels)?.[1] ?? new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels)?.[1] : undefined;
  const path = target ? (target.startsWith("/") ? target.slice(1) : `xl/${target}`) : "xl/worksheets/sheet1.xml";
  const sheet = files.get(path)?.toString("utf8");
  if (!sheet) throw new AppError("IMPORT_FILE_INVALID", "The file has no sheet to read");
  const shared = [...(files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
  const rows: Array<{ line: number; cells: string[] }> = [];
  // A row can be empty (<row r="5"/>)
  for (const row of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells: string[] = [];
    const line = Number(/\br="(\d+)"/.exec(row[1])?.[1] ?? rows.length + 1);
    for (const c of (row[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1] ?? "";
      const col = ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : cells.length;
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
      const inner = c[2] ?? "";
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      const value =
        type === "s"
          ? (shared[Number(v)] ?? "")
          : type === "inlineStr"
            ? xmlText([...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""))
            : type === "b"
              ? v === "1"
                ? "yes"
                : "no"
              : xmlText(v ?? "");
      while (cells.length < col) cells.push("");
      cells[col] = value;
    }
    rows.push({ line, cells });
  }
  return rows;
}

/** A CSV (comma, semicolon or tab), as rows of texts */
function readCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) row.push(cell), (cell = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) row.push(cell), rows.push(row);
  return rows;
}

/** A spreadsheet's rows (.xlsx, or a CSV saved from Excel) with their row numbers (as Excel shows them), the empty ones left out */
export function readSheet(buf: Buffer) {
  const rows = buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
    ? readXlsx(buf)
    : readCsv(buf.toString("utf8").replace(/^\uFEFF/, "")).map((cells, i) => ({ line: i + 1, cells }));
  return rows.map((r) => ({ line: r.line, cells: r.cells.map((c) => c.trim()) })).filter((r) => r.cells.some((c) => c !== ""));
}

// ---------------------------------------------------------------- importing products

/** The template's columns, with the other names each is known by */
export const IMPORT_COLUMNS = {
  sku: ["sku", "code", "item_code"],
  group: ["group", "sizes_of", "variant_group"],
  name_en: ["name_en", "name", "name_english", "product", "product_name"],
  name_ar: ["name_ar", "name_arabic", "arabic_name"],
  category: ["category"],
  subcategory: ["subcategory", "sub_category"],
  size_en: ["size_en", "size", "pack"],
  size_ar: ["size_ar"],
  unit: ["unit"],
  brand_en: ["brand_en", "brand"],
  brand_ar: ["brand_ar"],
  price: ["price", "price_qar"],
  was_price: ["was_price", "price_before_offer", "old_price"],
  stock: ["stock", "quantity", "qty"],
  branch: ["branch"],
  low_stock: ["low_stock", "running_low_at"],
  max_per_order: ["max_per_order", "limit"],
  barcode: ["barcode", "ean"],
  description_en: ["description_en", "description"],
  description_ar: ["description_ar"],
  how_to_use_en: ["how_to_use_en", "how_to_use"],
  how_to_use_ar: ["how_to_use_ar"],
  warning_en: ["warning_en", "warning", "warnings"],
  warning_ar: ["warning_ar"],
  sds_url: ["sds_url", "sds", "safety_data_sheet"],
  search_words: ["search_words", "keywords"],
  active: ["active", "on", "published"],
} as const;
type Column = keyof typeof IMPORT_COLUMNS;

/** The template (CSV, with two example rows: a product in two sizes) */
export function importTemplate() {
  const head = Object.keys(IMPORT_COLUMNS);
  const rows = [
    { sku: "FC-1L", group: "floor-cleaner", name_en: "Floor Cleaner, Pine", name_ar: "منظف الأرضيات، صنوبر", category: "Floor Care", size_en: "1 L", size_ar: "1 لتر", unit: "bottle", brand_en: "Sparkle", price: "12", stock: "40", low_stock: "5", active: "yes" },
    { sku: "FC-5L", group: "floor-cleaner", name_en: "Floor Cleaner, Pine", name_ar: "منظف الأرضيات، صنوبر", category: "Floor Care", size_en: "5 L", size_ar: "5 لتر", unit: "bottle", brand_en: "Sparkle", price: "45", was_price: "50", stock: "10", low_stock: "2", active: "yes" },
  ] as Array<Partial<Record<Column, string>>>;
  const cell = (v: string | undefined) => (v && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : (v ?? ""));
  return `\uFEFF${[head.join(","), ...rows.map((r) => head.map((h) => cell(r[h as Column])).join(","))].join("\r\n")}\r\n`;
}

export const IMPORT_MAX_ROWS = 1000;
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;

interface ImportContext {
  storeKey: string;
  /** A shop that reviews new products: the ones created wait for Cleany */
  reviewNew: boolean;
  by: { userId?: string | null; companyUserId?: string | null };
  /** Applied: each product made or changed (the change log), with the stock counted for it */
  touched?: Array<{ id: string; created: boolean; stock: number | null }>;
}
export interface ImportRow {
  line: number;
  sku: string;
  nameEn: string;
  sizeEn: string;
  action: "create" | "update" | "error";
  /** Why it can't be imported */
  errors: string[];
  /** What happens with it besides (a new subcategory, the stock counted…) */
  notes: string[];
}

const num = (v: string) => {
  const n = Number(v.replace(/[^0-9.\-]/g, ""));
  return v.trim() === "" || !Number.isFinite(n) ? null : n;
};
const yes = (v: string) => (v === "" ? null : /^(yes|y|true|1|on|نعم)$/i.test(v) ? true : /^(no|n|false|0|off|لا)$/i.test(v) ? false : undefined);

/**
 * Checks (and with `apply`, imports) a spreadsheet of products for one shop. Rows with an SKU the shop already has
 * change that product; the others are new products (each needs an English name, a category and a price). Rows sharing
 * a `group` become sizes of one product. Rows with problems are left out (and listed); the rest go in one transaction.
 */
export async function importProducts(tx: Queryable, file: Buffer, ctx: ImportContext, apply: boolean) {
  if (file.length > IMPORT_MAX_BYTES) throw new AppError("IMPORT_TOO_LARGE", "The file is over 5 MB");
  const sheet = readSheet(file);
  if (sheet.length < 2) throw new AppError("IMPORT_EMPTY", "The file has no products under its header row");
  if (sheet.length - 1 > IMPORT_MAX_ROWS) throw new AppError("IMPORT_TOO_MANY", `Up to ${IMPORT_MAX_ROWS} products at once`);
  const norm = (h: string) => h.toLowerCase().replace(/\(.*?\)/g, "").trim().replace(/[\s\-/]+/g, "_");
  const header = sheet[0].cells.map(norm);
  const index = Object.fromEntries(
    (Object.keys(IMPORT_COLUMNS) as Column[]).map((k) => [k, header.findIndex((h) => (IMPORT_COLUMNS[k] as readonly string[]).includes(h))]),
  ) as Record<Column, number>;
  if (index.name_en < 0 && index.sku < 0) throw new AppError("IMPORT_NO_HEADER", "The first row must name the columns: sku, name_en, category, price… (download the template)");

  const [cats, subs, branches, existing] = await Promise.all([
    tx.query<{ key: string; name_en: string; name_ar: string }>(`SELECT key, name_en, name_ar FROM shop_categories WHERE store_key = $1 AND deleted_at IS NULL ORDER BY sort_order`, [ctx.storeKey]),
    tx.query<{ id: string; category_key: string; name_en: string; name_ar: string }>(`SELECT id, category_key, name_en, name_ar FROM shop_subcategories WHERE store_key = $1 AND deleted_at IS NULL`, [ctx.storeKey]),
    tx.query<{ id: string; name_en: string; name_ar: string; is_main: boolean }>(`SELECT id, name_en, name_ar, is_main FROM shop_branches WHERE store_key = $1 AND deleted_at IS NULL ORDER BY is_main DESC, sort_order`, [ctx.storeKey]),
    tx.query<{ id: string; sku: string; group_id: string | null; category_key: string }>(`SELECT id, sku, group_id, category_key FROM shop_products WHERE store_key = $1 AND sku <> '' AND deleted_at IS NULL`, [ctx.storeKey]),
  ]);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const categoryOf = (v: string) => cats.rows.find((c) => same(c.key, v) || same(c.name_en, v) || (c.name_ar && same(c.name_ar, v)));
  const unitOf = (v: string) => (v === "" ? "piece" : PRODUCT_UNITS.find((u) => same(u, v) || same(PRODUCT_UNIT_NAMES[u].en, v) || same(PRODUCT_UNIT_NAMES[u].ar, v)));
  const branchOf = (v: string) => (v === "" ? branches.rows[0] : branches.rows.find((b) => same(b.name_en, v) || (b.name_ar && same(b.name_ar, v))));

  const seen = new Set<string>();
  const report: ImportRow[] = [];
  const valid: Array<{ row: ImportRow; values: Record<string, unknown>; existingId: string | null; group: string; stock: number | null; branchId: string | null; subName: string; category: string; newCategory: string }> = [];
  for (const { line, cells } of sheet.slice(1)) {
    const get = (k: Column) => (index[k] >= 0 ? (cells[index[k]] ?? "").trim() : "");
    const has = (k: Column) => index[k] >= 0 && get(k) !== "";
    const row: ImportRow = { line, sku: get("sku"), nameEn: get("name_en"), sizeEn: get("size_en"), action: "create", errors: [], notes: [] };
    report.push(row);
    const err = (m: string) => row.errors.push(m);
    if (row.sku) {
      if (seen.has(row.sku.toLowerCase())) err(`SKU ${row.sku} is in the file twice`);
      seen.add(row.sku.toLowerCase());
    }
    const current = row.sku ? existing.rows.find((p) => same(p.sku, row.sku)) : undefined;
    row.action = current ? "update" : "create";
    const values: Record<string, unknown> = {};
    const text = (k: Column, col: string, max: number) => {
      if (!has(k)) return;
      const v = get(k);
      if (v.length > max) err(`${k}: up to ${max} characters`);
      else values[col] = v;
    };
    text("name_en", "name_en", 100);
    text("name_ar", "name_ar", 100);
    text("size_en", "size_en", 40);
    text("size_ar", "size_ar", 40);
    text("brand_en", "brand_en", 60);
    text("brand_ar", "brand_ar", 60);
    text("description_en", "desc_en", 2000);
    text("description_ar", "desc_ar", 2000);
    text("how_to_use_en", "how_en", 2000);
    text("how_to_use_ar", "how_ar", 2000);
    text("warning_en", "warning_en", 1000);
    text("warning_ar", "warning_ar", 1000);
    text("search_words", "search_words", 300);
    text("barcode", "barcode", 40);
    if (has("sku")) {
      if (row.sku.length > 60) err("sku: up to 60 characters");
      else values.sku = row.sku;
    }
    if (has("sds_url")) {
      if (!/^https:\/\/\S+$/i.test(get("sds_url"))) err("sds_url: a link starting with https://");
      else values.sds_url = get("sds_url");
    }
    if (has("unit")) {
      const u = unitOf(get("unit"));
      if (!u) err(`unit: one of ${PRODUCT_UNITS.join(", ")}`);
      else values.unit = u;
    }
    // The shop's category by its key or name; another name: a new category of the shop's
    let category = current?.category_key ?? "";
    let newCategory = "";
    if (has("category")) {
      const name = get("category");
      const c = categoryOf(name);
      if (c) (values.category_key = c.key), (category = c.key);
      else if (name.length > 60) err("category: up to 60 characters");
      else (newCategory = name), row.notes.push(`New category "${name}"`);
    }
    const money = (k: Column, col: string) => {
      if (!has(k)) return undefined;
      const n = num(get(k));
      if (n === null || n <= 0 || n > 100_000) return err(`${k}: a price above 0`);
      values[col] = Math.round(n * 100) / 100;
      return values[col] as number;
    };
    const price = money("price", "price");
    const was = money("was_price", "was_price");
    if (was !== undefined && price !== undefined && was <= price) err("was_price: higher than the price");
    // One offer at a time (delivery 7 part 5): a price before the offer ends a Buy X get Y
    if (was !== undefined) for (const c of OFFER_COLUMNS) values[c] = null;
    const whole = (k: Column, col: string, min: number, max: number) => {
      if (!has(k)) return undefined;
      const n = num(get(k));
      if (n === null || !Number.isInteger(n) || n < min || n > max) return err(`${k}: a whole number from ${min} to ${max}`);
      values[col] = n;
      return n;
    };
    whole("low_stock", "low_stock", 0, 10_000);
    whole("max_per_order", "max_per_order", 1, 999);
    let stock: number | null = null;
    if (has("stock")) {
      const n = num(get("stock"));
      if (n === null || !Number.isInteger(n) || n < 0 || n > 100_000) err("stock: a whole number from 0");
      else stock = n;
    }
    if (has("active")) {
      const a = yes(get("active"));
      if (a === undefined) err("active: yes or no");
      else if (a !== null) values.is_active = a;
    }
    let branchId: string | null = null;
    if (branches.rows.length) {
      const b = branchOf(get("branch"));
      if (!b) err(`branch: "${get("branch")}" isn't one of the shop's branches`);
      else branchId = b.id;
    } else if (has("branch")) row.notes.push("The shop has no branches: the stock is the shop's");
    // A new product needs these (a value given but refused has its own error already)
    if (row.action === "create") {
      if (!has("name_en")) err("name_en: needed for a new product");
      if (!has("category")) err("category: needed for a new product");
      if (!has("price")) err("price: needed for a new product");
    }
    const subName = get("subcategory");
    // Another category without a subcategory: the old one doesn't fit any more
    if (current && (newCategory || (values.category_key && values.category_key !== current.category_key)) && !subName) values.subcategory_id = null;
    if (subName && (category || newCategory)) {
      const sub = newCategory ? undefined : subs.rows.find((s) => s.category_key === category && (same(s.name_en, subName) || (s.name_ar && same(s.name_ar, subName))));
      if (sub) values.subcategory_id = sub.id;
      else row.notes.push(`New subcategory "${subName}"`);
    }
    if (stock !== null) row.notes.push(row.action === "create" ? `Opening stock ${stock}` : `Stock counted: ${stock}`);
    if (!row.errors.length) valid.push({ row, values, existingId: current?.id ?? null, group: get("group"), stock, branchId, subName, category, newCategory });
  }
  // A group named in the file: the rows sharing it become sizes of one product (with the group an existing one already has)
  const groups = new Map<string, string | null>();
  for (const v of valid) if (v.group && !groups.has(v.group)) groups.set(v.group, v.existingId ? (existing.rows.find((p) => p.id === v.existingId)?.group_id ?? null) : null);

  const summary = { rows: report.length, create: valid.filter((v) => !v.existingId).length, update: valid.filter((v) => v.existingId).length, errors: report.filter((r) => r.errors.length).length };
  if (!apply) return { applied: false, summary, rows: report };

  for (const v of valid) {
    if (v.newCategory) {
      // A new category, once (an earlier row of the file may have added it); an Arabic name is its Arabic name too
      let made = cats.rows.find((c) => same(c.name_en, v.newCategory) || (c.name_ar && same(c.name_ar, v.newCategory)));
      if (!made) {
        const arabic = /[\u0600-\u06FF]/.test(v.newCategory);
        const id = await createCategory(tx, ctx.storeKey, { nameEn: v.newCategory, nameAr: arabic ? v.newCategory : "", descEn: "", descAr: "", icon: "bag", tint: "#80612f", active: true });
        const { rows: k } = await tx.query<{ key: string }>(`SELECT key FROM shop_categories WHERE id = $1`, [id]);
        made = { key: k[0].key, name_en: v.newCategory, name_ar: arabic ? v.newCategory : "" };
        cats.rows.push(made);
      }
      v.values.category_key = made.key;
      v.category = made.key;
    }
    if (v.subName && v.category && !v.values.subcategory_id) {
      // A new subcategory, once (an earlier row of the file may have added it)
      const known = subs.rows.find((x) => x.category_key === v.category && (same(x.name_en, v.subName) || (x.name_ar && same(x.name_ar, v.subName))));
      if (known) v.values.subcategory_id = known.id;
      else {
        const { rows: made } = await tx.query<{ id: string }>(
          `INSERT INTO shop_subcategories (store_key, category_key, name_en) VALUES ($1, $2, $3) RETURNING id`,
          [ctx.storeKey, v.category, v.subName.slice(0, 60)],
        );
        subs.rows.push({ id: made[0].id, category_key: v.category, name_en: v.subName.slice(0, 60), name_ar: "" });
        v.values.subcategory_id = made[0].id;
      }
    }
    let id = v.existingId;
    const cols = Object.entries(v.values);
    if (id) {
      if (cols.length) await tx.query(`UPDATE shop_products SET ${cols.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [id, ...cols.map(([, x]) => x)]);
      if (v.stock !== null) {
        try {
          await adjustStock(tx, id, "count", v.stock, { ...ctx.by, branchId: v.branchId, note: "Import" });
        } catch (e) {
          if (!(e instanceof AppError && e.code === "NO_CHANGE")) throw e;
        }
      }
    } else {
      const all: Array<[string, unknown]> = [["store_key", ctx.storeKey], ["review_status", ctx.reviewNew ? "pending" : "approved"], ...cols];
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO shop_products (${all.map(([c]) => c).join(", ")}) VALUES (${all.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
        all.map(([, x]) => x),
      );
      id = rows[0].id;
      if (v.stock) await moveStock(tx, id, v.stock, "import", { ...ctx.by, branchId: v.branchId, note: "Opening stock (import)" });
    }
    if (v.group) {
      const g = groups.get(v.group) ?? id;
      groups.set(v.group, g);
      await tx.query(`UPDATE shop_products SET group_id = $2 WHERE id = ANY($1::uuid[])`, [[id, g], g]);
    }
    ctx.touched?.push({ id, created: !v.existingId, stock: v.stock });
  }
  return { applied: true, summary, rows: report };
}
