import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { email, optionalQuery, queryWithDefault, strongPassword } from "@/utils/validation";

export const listUsersQuery = z.object({
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 10),
  search: optionalQuery(z.string().trim().max(100)),
  roleId: optionalQuery(z.string()),
  status: optionalQuery(z.enum(["active", "invited", "suspended"])),
});

export const createUserBody = z.object({
  name: z.string().trim().min(2, "Name is required").max(120),
  email,
  roleId: z.string().min(1, "Role is required"),
});

// "Add admin": active right away with the password the super admin chose (no invitation email)
export const addUserBody = createUserBody.extend({ password: strongPassword });

// Admins can be suspended or reactivated ("invited" is only set by the system), get another role,
// or have their name / email corrected.
export const updateUserBody = z
  .object({
    status: z.enum(["active", "suspended"]).optional(),
    roleId: z.string().min(1).optional(),
    name: z.string().trim().min(2, "Name is required").max(120).optional(),
    email: email.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to update");

export type ListUsersQuery = z.infer<typeof listUsersQuery>;
export type CreateUserBody = z.infer<typeof createUserBody>;
export type AddUserBody = z.infer<typeof addUserBody>;

// Super admin sets a new password for another admin
export const setUserPasswordBody = z.object({ password: strongPassword });
export type SetUserPasswordBody = z.infer<typeof setUserPasswordBody>;
export type UpdateUserBody = z.infer<typeof updateUserBody>;
