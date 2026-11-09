import { audit } from "@/lib/audit";
import { csvResponse } from "@/lib/csv";
import { Errors } from "@/lib/errors";
import { ok } from "@/lib/response";
import { hasPermission } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { segmentCounts } from "./member-segments";
import { listMembersForExport } from "./members.repository";
import { changeMember, changeMemberStatus, disableMemberTwoFactor, getMember, getMembers } from "./members.service";
import { listMembersQuery, memberStatusBody, updateMemberBody } from "./members.validation";

// GET /api/v1/members?page&pageSize&search&status&source&segment&dateFrom&dateTo&sortBy&sortDir&format=csv
// Deactivated and deleted members only with status=… and members.manage.
export const list = route(
  async ({ req, user }) => {
    const q = parseQuery(req, listMembersQuery);
    if ((q.status === "deactivated" || q.status === "deleted") && !hasPermission(user, "members.manage")) throw Errors.permissionDenied();
    if (q.format === "csv") {
      const rows = await listMembersForExport(q);
      await audit(req, user.id, { action: "member.export", entityType: "member", summary: `${rows.length} rows` });
      return csvResponse(`members-${new Date().toISOString().slice(0, 10)}`, ["Name", "Email", "Phone", "Status", "Source", "Joined", "Last active", "Minutes in the app"], rows.map((r) => [
        r.name,
        r.email,
        r.phone,
        r.status,
        r.source,
        r.created_at,
        r.last_active_at,
        Math.round(Number(r.app_time_seconds) / 60),
      ]));
    }
    return ok(await getMembers(q));
  },
  { permission: "members.view" },
);

// GET /api/v1/members/segments -> { inactive, new }: how many members are in each group now
export const segments = route(async () => ok(await segmentCounts()), { permission: "members.view" });

// GET /api/v1/members/:id
export const get = route<{ id: string }>(async ({ params }) => ok(await getMember(params.id)), { permission: "members.view" });

// PUT /api/v1/members/:id  { name, email, phone }
export const update = route<{ id: string }>(
  async ({ req, params, user }) => ok(await changeMember(req, params.id, await parseBody(req, updateMemberBody, { email: "INVALID_EMAIL" }), user.id)),
  { permission: "members.manage" },
);

// PATCH /api/v1/members/:id  { status: active | suspended | deactivated }
export const changeStatus = route<{ id: string }>(
  async ({ req, params, user }) => ok(await changeMemberStatus(req, params.id, (await parseBody(req, memberStatusBody)).status, user.id)),
  { permission: "members.manage" },
);

// POST /api/v1/members/:id/two-factor/disable -> the member
export const disableTwoFactor = route<{ id: string }>(
  async ({ req, params, user }) => ok(await disableMemberTwoFactor(req, params.id, user.id)),
  { permission: "members.manage" },
);
