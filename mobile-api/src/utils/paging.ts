import { z } from "zod";

// Lists in the App API: page by page (`page` from 1, `pageSize` up to 50), the same answer everywhere:
// { items, total, page, pageSize, pages }

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

export const pageQuery = {
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(50).default(20)),
};

/** A list's answer from one page of rows and the total */
export const paged = <T>(items: T[], total: number, page: number, pageSize: number) => ({ items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });

/** One page of a list kept in memory (small lists: the companies) */
export const pageOf = <T>(all: T[], page: number, pageSize: number) => paged(all.slice((page - 1) * pageSize, page * pageSize), all.length, page, pageSize);

export const optionalText = (max: number) => z.preprocess(blankToUndefined, z.string().trim().min(1).max(max).optional());
