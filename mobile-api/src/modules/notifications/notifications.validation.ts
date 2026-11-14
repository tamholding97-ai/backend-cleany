import { z } from "zod";

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

export const listInboxQuery = z.object({
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(50).default(20)),
  unreadOnly: z.preprocess(blankToUndefined, z.enum(["true", "false"]).default("false")).transform((v) => v === "true"),
  /** The bell's filter: bookings · offers (Cleany's messages; `messages` works too) · support · shop */
  group: z.preprocess(
    (v) => (v === "messages" ? "offers" : blankToUndefined(v)),
    z.enum(["bookings", "offers", "support", "shop"]).optional(),
  ),
});

export type ListInboxQuery = z.infer<typeof listInboxQuery>;
