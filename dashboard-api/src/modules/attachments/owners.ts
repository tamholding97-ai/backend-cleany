// What can have pictures (or files), and which kinds. A project adds a line per owner, e.g.
//   product: { table: "products", folder: "products", permission: "products.manage",
//              purposes: { cover: { single: true }, gallery: { max: 10 }, brochure: { single: true, pdf: true } } },
// single: a new file replaces the current one · max: how many at once · pdf: a PDF is accepted besides pictures.
// Files go to storage under `folder`; one row per file in `attachments` (owner_type = the key here).

export interface PurposeRule {
  single?: boolean;
  max?: number;
  pdf?: boolean;
}
export interface OwnerRule {
  /** The table the owner's id is in (checked before upload) */
  table: string;
  folder: string;
  /** Needed to upload or remove its files */
  permission: string;
  purposes: Record<string, PurposeRule>;
}

export const OWNERS: Record<string, OwnerRule> = {
  // An app user's profile photo, set or removed by an admin
  member: { table: "members", folder: "members", permission: "members.manage", purposes: { photo: { single: true } } },
};
