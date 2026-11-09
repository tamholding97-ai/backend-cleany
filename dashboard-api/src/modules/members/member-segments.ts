import { queryOne } from "@/lib/db";

// Groups of members to act on (Members -> quick filters, Notifications -> send to a segment). Each is
// a condition on `members m`, worked out when asked (never stored), so it's always current. A project
// adds its own (e.g. "never booked") here.
export const MEMBER_SEGMENTS = ["inactive", "new"] as const;
export type MemberSegment = (typeof MEMBER_SEGMENTS)[number];

export const SEGMENT_SQL: Record<MemberSegment, string> = {
  // Active, but no app use for 30 days (or never)
  inactive: `m.status = 'active' AND (m.last_active_at IS NULL OR m.last_active_at < now() - interval '30 days')`,
  // Joined in the last 7 days
  new: `m.status = 'active' AND m.created_at > now() - interval '7 days'`,
};

/** How many members are in each segment now. */
export async function segmentCounts() {
  const row = await queryOne<Record<MemberSegment, number>>(
    `SELECT ${MEMBER_SEGMENTS.map((s) => `count(*) FILTER (WHERE ${SEGMENT_SQL[s]})::int AS "${s}"`).join(", ")} FROM members m`,
  );
  return Object.fromEntries(MEMBER_SEGMENTS.map((s) => [s, row?.[s] ?? 0])) as Record<MemberSegment, number>;
}
