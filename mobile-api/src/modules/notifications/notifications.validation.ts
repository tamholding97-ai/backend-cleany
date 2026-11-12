import { z } from "zod";

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

export const listInboxQuery = z.object({
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(50).default(20)),
  unreadOnly: z.preprocess(blankToUndefined, z.enum(["true", "false"]).default("false")).transform((v) => v === "true"),
  /** The bell's filter: bookings · shop · support · messages (from Cleany) */
  group: z.preprocess(blankToUndefined, z.enum(["bookings", "shop", "support", "messages"]).optional()),
});

export type ListInboxQuery = z.infer<typeof listInboxQuery>;
