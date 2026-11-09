import { z } from "zod";
import { MEMBER_SOURCES, MEMBER_STATUSES, PAGE_SIZE_MAX } from "@/config/constants";
import { email, isoDate, optionalQuery, personName, phone, queryWithDefault } from "@/utils/validation";
import { MEMBER_SEGMENTS } from "./member-segments";

const text = optionalQuery(z.string().trim().max(100));
export const MEMBER_SORTS = ["name", "status", "source", "lastActive", "timeOnApp", "createdAt"] as const;

export const listMembersQuery = z.object({
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
  // Name, email or phone in one box
  search: text,
  status: optionalQuery(z.enum(MEMBER_STATUSES)),
  source: optionalQuery(z.enum(MEMBER_SOURCES)),
  // A group to act on (member-segments)
  segment: optionalQuery(z.enum(MEMBER_SEGMENTS)),
  // Joined between (both days included)
  dateFrom: optionalQuery(isoDate),
  dateTo: optionalQuery(isoDate),
  sortBy: queryWithDefault(z.enum(MEMBER_SORTS), "createdAt"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "desc"),
  // csv: the whole filtered list as a download (up to CSV_MAX_ROWS)
  format: optionalQuery(z.enum(["json", "csv"])),
});

const blankToNull = (v: unknown) => (v === "" || v === undefined ? null : v);
// Members who signed up with a mobile number may have no email: at least one of the two
export const updateMemberBody = z.object({
  name: personName,
  email: z.preprocess(blankToNull, email.nullable()),
  phone: z.preprocess(blankToNull, phone.nullable()),
});
export const memberStatusBody = z.object({ status: z.enum(["active", "suspended", "deactivated"]) });

export type ListMembersQuery = z.infer<typeof listMembersQuery>;
export type UpdateMemberBody = z.infer<typeof updateMemberBody>;
export type MemberStatusChange = z.infer<typeof memberStatusBody>["status"];
