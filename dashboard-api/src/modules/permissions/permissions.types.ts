export interface PermissionRow {
  key: string;
  group_key: string;
  name_en: string;
  name_ar: string;
}

export interface Permission {
  key: string;
  group: string;
  name: string;
}

/** role id -> permission keys */
export type PermissionMatrix = Record<string, string[]>;
