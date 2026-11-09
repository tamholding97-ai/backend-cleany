export type RoleStatus = "active" | "inactive" | "deleted";

export interface RoleRow {
  id: string;
  key: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  status: RoleStatus;
}

export interface Role {
  id: string;
  key: string;
  name: string;
  description: string;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  status: RoleStatus;
  isActive: boolean;
  /** The Super Admin role: always has every permission; can't be edited, deactivated or deleted */
  isSystem: boolean;
}

export interface RoleWithCounts extends Role {
  userCount: number;
  permissionCount: number;
}
