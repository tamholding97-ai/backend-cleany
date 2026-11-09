import { parseBody, route } from "@/middleware/route";
import { audit } from "@/lib/audit";
import { ok } from "@/lib/response";
import { getPermissions, saveMatrix } from "./permissions.service";
import { saveMatrixBody } from "./permissions.validation";

// GET /api/v1/permissions  -> { permissions, roles, matrix }
export const get = route(async ({ locale }) => ok(await getPermissions(locale)), { permission: "roles.view" });

// PUT /api/v1/permissions  { matrix: { [roleId]: permissionKey[] } }
export const save = route(
  async ({ req, user }) => {
    const { matrix } = await parseBody(req, saveMatrixBody);
    const result = await saveMatrix(matrix);
    await audit(req, user.id, { action: "permissions.update", entityType: "permissions", summary: `${Object.keys(matrix).length} roles`, changes: Object.fromEntries(Object.entries(matrix).map(([role, keys]) => [role, [null, keys]])) });
    return ok(result);
  },
  { permission: "roles.manage" },
);
