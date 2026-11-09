import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import { OWNERS } from "./owners";

/** A key of OWNERS (./owners) */
export type OwnerType = string;
/** One of the owner's purposes (cover, logo, photo, gallery…) */
export type Purpose = string;

export interface AttachmentRow {
  id: string;
  owner_type: OwnerType;
  owner_id: string;
  purpose: Purpose;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  storage: string;
  storage_key: string;
  variants: Record<string, { key: string; width: number; height: number }>;
  sort_order: number;
  created_at: Date;
}

const COLUMNS = `id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants, sort_order, created_at`;

/** The active attachments of some owners (e.g. every offer on a page), in their order. */
export function listActiveFor(ownerType: OwnerType, ownerIds: string[], q: Queryable = db) {
  if (ownerIds.length === 0) return Promise.resolve([] as AttachmentRow[]);
  return queryRows<AttachmentRow>(
    `SELECT ${COLUMNS} FROM attachments
     WHERE owner_type = $1 AND owner_id = ANY($2::uuid[]) AND status = 'active'
     ORDER BY sort_order, created_at`,
    [ownerType, ownerIds],
    q,
  );
}

export function findActive(id: string, q: Queryable = db) {
  return queryOne<AttachmentRow>(`SELECT ${COLUMNS} FROM attachments WHERE id = $1 AND status = 'active'`, [id], q);
}

export async function countActive(ownerType: OwnerType, ownerId: string, purpose: Purpose, q: Queryable = db) {
  const row = await queryOne<{ n: number }>(
    `SELECT count(*)::int AS n FROM attachments WHERE owner_type = $1 AND owner_id = $2 AND purpose = $3 AND status = 'active'`,
    [ownerType, ownerId, purpose],
    q,
  );
  return row?.n ?? 0;
}

/** Whether the owner exists (any status: pictures can be set on inactive ones too). */
export async function ownerExists(ownerType: OwnerType, ownerId: string, q: Queryable = db) {
  const table = OWNERS[ownerType]?.table;
  if (!table || !/^[a-z_][a-z0-9_]*$/.test(table)) return false;
  const row = await queryOne<{ found: boolean }>(`SELECT EXISTS (SELECT 1 FROM ${table} WHERE id = $1) AS found`, [ownerId], q);
  return Boolean(row?.found);
}

/** A cover / logo is replaced: the current one is marked removed (kept, never deleted). */
export async function removeCurrentSingle(ownerType: OwnerType, ownerId: string, purpose: Purpose, userId: string, q: Queryable) {
  await q.query(
    `UPDATE attachments SET status = 'removed', removed_at = now(), removed_by = $4
     WHERE owner_type = $1 AND owner_id = $2 AND purpose = $3 AND status = 'active'`,
    [ownerType, ownerId, purpose, userId],
  );
}

export async function markRemoved(id: string, userId: string, q: Queryable = db) {
  await q.query(`UPDATE attachments SET status = 'removed', removed_at = now(), removed_by = $2 WHERE id = $1 AND status = 'active'`, [id, userId]);
}

export function insertAttachment(
  values: {
    id: string;
    ownerType: OwnerType;
    ownerId: string;
    purpose: Purpose;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    width: number | null;
    height: number | null;
    storage: string;
    storageKey: string;
    variants: AttachmentRow["variants"];
  },
  userId: string,
  q: Queryable,
) {
  return queryOne<AttachmentRow>(
    `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants,
                              created_by, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
             (SELECT COALESCE(max(sort_order), 0) + 10 FROM attachments WHERE owner_type = $2 AND owner_id = $3 AND purpose = $4 AND status = 'active'))
     RETURNING ${COLUMNS}`,
    [
      values.id,
      values.ownerType,
      values.ownerId,
      values.purpose,
      values.originalName,
      values.mimeType,
      values.sizeBytes,
      values.width,
      values.height,
      values.storage,
      values.storageKey,
      JSON.stringify(values.variants),
      userId,
    ],
    q,
  );
}
