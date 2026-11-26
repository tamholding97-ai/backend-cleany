import { env } from "@/config/env";
import { queryRows } from "@/lib/db";

// Pictures uploaded in the dashboard (the `attachments` table). Members' private card photos are in modules/card-design. The files are served at
// MEDIA_BASE_URL; each picture comes in three WebP widths. A partner's menu is a PDF or a picture.

export interface Picture {
  /** WebP, about 400 / 900 / 1600 pixels wide (never larger than the upload): lists use small or medium */
  small: string | null;
  medium: string | null;
  large: string | null;
  width: number | null;
  height: number | null;
}

export interface MenuFile {
  /** "pdf": open `url` in a PDF viewer / the browser; "image": show `url` (zoomable) */
  type: "pdf" | "image";
  url: string;
}

type OwnerType = "shop_product" | "app_update" | "category" | "offer" | "partner" | "branch" | "member" | "card_type" | "promotion" | "location" | "service_category" | "service_family" | "service_type" | "company_service" | "company" | "shop_category" | "shop_store";

const mediaUrl = (key: string) => `${env().MEDIA_BASE_URL.replace(/\/$/, "")}/${key}`;

/** ownerId -> { cover, logo, photo, menu, gallery } for the active files of these owners. */
export async function picturesFor(ownerType: OwnerType, ownerIds: string[]) {
  const out = new Map<string, { cover: Picture | null; logo: Picture | null; photo: Picture | null; menu: MenuFile | null; gallery: Picture[]; card_front: Picture | null; card_back: Picture | null; card_front_overlay: Picture | null; card_back_overlay: Picture | null }>();
  for (const id of ownerIds) out.set(id, { cover: null, logo: null, photo: null, menu: null, gallery: [], card_front: null, card_back: null, card_front_overlay: null, card_back_overlay: null });
  if (ownerIds.length === 0) return out;
  const rows = await queryRows<{
    owner_id: string;
    purpose: "cover" | "logo" | "photo" | "gallery" | "menu" | "card_front" | "card_back" | "card_front_overlay" | "card_back_overlay";
    mime_type: string;
    storage_key: string;
    width: number | null;
    height: number | null;
    variants: Record<string, { key: string }>;
  }>(
    `SELECT owner_id, purpose, mime_type, storage_key, width, height, variants FROM attachments
     WHERE owner_type = $1 AND owner_id = ANY($2::uuid[]) AND status = 'active' AND storage <> 'private_local'
     ORDER BY sort_order, created_at`,
    [ownerType, ownerIds],
  );
  for (const row of rows) {
    const url = (name: string) => (row.variants[name] ? mediaUrl(row.variants[name].key) : null);
    const picture = { small: url("small"), medium: url("medium"), large: url("large"), width: row.width, height: row.height };
    const entry = out.get(row.owner_id)!;
    if (row.purpose === "menu") {
      const file = row.mime_type === "application/pdf" ? mediaUrl(row.storage_key) : (picture.large ?? picture.medium ?? picture.small);
      entry.menu = file ? { type: row.mime_type === "application/pdf" ? "pdf" : "image", url: file } : null;
    } else if (row.purpose === "gallery") entry.gallery.push(picture);
    else entry[row.purpose] = picture;
  }
  return out;
}
