// CSV downloads for lists (e.g. GET /members?format=csv). Opens correctly in Excel, Arabic included
// (UTF-8 with a byte-order mark). Cells starting with = + - @ are prefixed so Excel doesn't run them.

type Cell = string | number | boolean | Date | null | undefined;

const cell = (value: Cell) => {
  if (value === null || value === undefined) return "";
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function toCsv(header: string[], rows: Cell[][]) {
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** The download: `name` without extension, e.g. "members-2026-10-17". */
export function csvResponse(name: string, header: string[], rows: Cell[][]) {
  return new Response(toCsv(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name.replace(/[^a-zA-Z0-9._-]/g, "_")}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

/** Lists exported at once at most (filters narrow it) */
export const CSV_MAX_ROWS = 50_000;
