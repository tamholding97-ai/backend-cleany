import { z } from "zod";

const name = z.string().trim().min(2, "Name is required").max(60);
const description = z.string().trim().max(300);

export const createRoleBody = z.object({
  nameEn: name,
  nameAr: name,
  descriptionEn: description.default(""),
  descriptionAr: description.default(""),
  isActive: z.boolean().default(true),
  // Start with the same permissions as this role (optional)
  copyPermissionsFrom: z.string().uuid().optional(),
});

export const updateRoleBody = z
  .object({ nameEn: name, nameAr: name, descriptionEn: description, descriptionAr: description, isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const listRolesQuery = z.object({
  status: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["active", "inactive"]).optional()),
});

export type CreateRoleBody = z.infer<typeof createRoleBody>;
export type UpdateRoleBody = z.infer<typeof updateRoleBody>;
