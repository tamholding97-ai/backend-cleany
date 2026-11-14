import { z } from "zod";
import type { Locale } from "@/config/constants";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";

// A customer's saved addresses (the app's Profile → Addresses, and step 3 of the booking form: a saved address or
// a new one). One is the default (the first one saved, until another is chosen). Up to 20; a deleted one is kept
// for the bookings that used it, but no longer listed. Each has home / work / other (`kind`) beside its free-text label,
// and the property type and floor the booking form asks for.

const MAX_ADDRESSES = 20;

/** The booking kit's property types (the address and the booking form share them) */
export const PROPERTY_TYPES = ["apartment", "villa", "office", "commercial", "other"] as const;
export const ADDRESS_KINDS = ["home", "work", "other"] as const;

const fields = {
  label: z.string().trim().max(40).default(""),
  /** home · work · other (the app's icons); the label is free text beside it */
  kind: z.enum(ADDRESS_KINDS).default("other"),
  propertyType: z.enum(PROPERTY_TYPES).nullable().optional(),
  floor: z.string().trim().max(10).default(""),
  area: z.string().trim().min(1).max(60),
  zone: z.string().trim().max(10).default(""),
  street: z.string().trim().max(60).default(""),
  building: z.string().trim().max(20).default(""),
  buildingName: z.string().trim().max(100).default(""),
  unit: z.string().trim().max(40).default(""),
  mapUrl: z.string().trim().url().max(500).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  accessNotes: z.string().trim().max(500).default(""),
  isDefault: z.boolean().optional(),
};
/** Also the Swagger docs' schemas */
export const createBody = z.object(fields);
export const updateBody = z.object(fields).partial();

interface AddressRow {
  id: string;
  label: string;
  area_key: string | null;
  area_en: string | null;
  area_ar: string | null;
  zone: string;
  street: string;
  building: string;
  building_name: string;
  unit: string;
  floor: string;
  kind: string;
  property_type: string | null;
  map_url: string | null;
  lat: string | null;
  lng: string | null;
  access_notes: string;
  is_default: boolean;
  created_at: Date;
}

const SELECT = `SELECT a.id, a.label, a.area_key, ar.name_en AS area_en, ar.name_ar AS area_ar, a.zone, a.street, a.building, a.building_name,
                       a.unit, a.floor, a.kind, a.property_type, a.map_url, a.lat, a.lng, a.access_notes, a.is_default, a.created_at
                  FROM customer_addresses a LEFT JOIN service_areas ar ON ar.key = a.area_key`;

const present = (r: AddressRow, locale: Locale) => ({
  id: r.id,
  label: r.label,
  kind: r.kind,
  propertyType: r.property_type,
  area: r.area_key ? { key: r.area_key, name: locale === "ar" ? r.area_ar || r.area_en : r.area_en } : null,
  zone: r.zone,
  street: r.street,
  building: r.building,
  buildingName: r.building_name,
  unit: r.unit,
  floor: r.floor,
  mapUrl: r.map_url,
  lat: r.lat === null ? null : Number(r.lat),
  lng: r.lng === null ? null : Number(r.lng),
  accessNotes: r.access_notes,
  isDefault: r.is_default,
  createdAt: r.created_at.toISOString(),
});

async function areaKey(key: string) {
  const a = await queryOne<{ key: string }>(`SELECT key FROM service_areas WHERE key = $1 AND is_active`, [key]);
  if (!a) throw new AppError("AREA_NOT_SERVED", "We don't serve this area yet");
  return a.key;
}

async function one(memberId: string, id: string, locale: Locale) {
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<AddressRow>(`${SELECT} WHERE a.id = $1 AND a.member_id = $2 AND a.deleted_at IS NULL`, [id, memberId]) : null;
  if (!r) throw new AppError("ADDRESS_NOT_FOUND", "This address doesn't exist");
  return present(r, locale);
}

// GET /api/v1/addresses (signed in) -> { items } (the default first, then the newest)
export const listRoute = route(
  async ({ member, locale }) => {
    const rows = await queryRows<AddressRow>(`${SELECT} WHERE a.member_id = $1 AND a.deleted_at IS NULL ORDER BY a.is_default DESC, a.created_at DESC`, [member.id]);
    return ok({ items: rows.map((r) => present(r, locale)) });
  },
  { empty: { items: [] } },
);

// POST /api/v1/addresses (signed in) { label?, kind?, propertyType?, area, zone?, street?, building?, buildingName?, unit?, floor?, mapUrl?,
//   lat?, lng?, accessNotes?, isDefault? } -> 201 the address (all of it). isDefault: true makes it the default (the
//   earlier default stops being one); the first address is the default anyway.
export const createRoute = route(async ({ req, member, locale }) => {
  const b = await parseBody(req, createBody);
  const area = await areaKey(b.area);
  const id = await withTransaction(async (q) => {
    await q.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`addresses:${member.id}`]);
    const count = Number((await q.query<{ n: string }>(`SELECT count(*) AS n FROM customer_addresses WHERE member_id = $1 AND deleted_at IS NULL`, [member.id])).rows[0].n);
    if (count >= MAX_ADDRESSES) throw new AppError("TOO_MANY_ADDRESSES", `Up to ${MAX_ADDRESSES} saved addresses: delete one first`);
    const makeDefault = count === 0 || b.isDefault === true;
    if (makeDefault) await q.query(`UPDATE customer_addresses SET is_default = false WHERE member_id = $1 AND is_default`, [member.id]);
    const { rows } = await q.query<{ id: string }>(
      `INSERT INTO customer_addresses (member_id, label, area_key, zone, street, building, building_name, unit, map_url, lat, lng, access_notes, is_default,
                                       kind, property_type, floor)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
      [member.id, b.label, area, b.zone, b.street, b.building, b.buildingName, b.unit, b.mapUrl ?? null, b.lat ?? null, b.lng ?? null, b.accessNotes, makeDefault, b.kind, b.propertyType ?? null, b.floor],
    );
    return rows[0].id;
  });
  return created(await one(member.id, id, locale));
});

// PATCH /api/v1/addresses/:id (signed in) { any of the fields; isDefault: true makes it the default } -> the address
export const updateRoute = route<{ id: string }>(async ({ req, params, member, locale }) => {
  const b = await parseBody(req, updateBody);
  await one(member.id, params.id, locale);
  const area = b.area === undefined ? undefined : await areaKey(b.area);
  const cols: Array<[string, unknown]> = [
    ["label", b.label],
    ["kind", b.kind],
    ["property_type", b.propertyType],
    ["floor", b.floor],
    ["area_key", area],
    ["zone", b.zone],
    ["street", b.street],
    ["building", b.building],
    ["building_name", b.buildingName],
    ["unit", b.unit],
    ["map_url", b.mapUrl],
    ["lat", b.lat],
    ["lng", b.lng],
    ["access_notes", b.accessNotes],
  ];
  const set = cols.filter(([, v]) => v !== undefined);
  await withTransaction(async (q) => {
    if (set.length)
      await q.query(`UPDATE customer_addresses SET ${set.map(([c], i) => `${c} = $${i + 3}`).join(", ")} WHERE id = $1 AND member_id = $2`, [params.id, member.id, ...set.map(([, v]) => v)]);
    if (b.isDefault === true) {
      await q.query(`UPDATE customer_addresses SET is_default = false WHERE member_id = $1 AND is_default AND id <> $2`, [member.id, params.id]);
      await q.query(`UPDATE customer_addresses SET is_default = true WHERE id = $1`, [params.id]);
    }
  });
  return ok(await one(member.id, params.id, locale));
});

// DELETE /api/v1/addresses/:id (signed in) -> { ok } (the newest other address becomes the default)
export const removeRoute = route<{ id: string }>(async ({ params, member, locale }) => {
  const a = await one(member.id, params.id, locale);
  await withTransaction(async (q) => {
    await q.query(`UPDATE customer_addresses SET deleted_at = now(), is_default = false WHERE id = $1`, [a.id]);
    if (a.isDefault)
      await q.query(
        `UPDATE customer_addresses SET is_default = true
          WHERE id = (SELECT id FROM customer_addresses WHERE member_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1)`,
        [member.id],
      );
  });
  return ok({ ok: true });
});

/** A saved address of the member, as the booking form's address (POST /bookings with addressId) */
export async function savedAddress(memberId: string, id: string) {
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<AddressRow>(`${SELECT} WHERE a.id = $1 AND a.member_id = $2 AND a.deleted_at IS NULL`, [id, memberId], db) : null;
  if (!r) throw new AppError("ADDRESS_NOT_FOUND", "This address doesn't exist");
  return {
    area: r.area_key ?? "",
    zone: r.zone || undefined,
    street: r.street || undefined,
    building: r.building || undefined,
    buildingName: r.building_name || undefined,
    unit: r.unit || undefined,
    floor: r.floor || undefined,
    mapLink: r.map_url ?? undefined,
    lat: r.lat === null ? undefined : Number(r.lat),
    lng: r.lng === null ? undefined : Number(r.lng),
    propertyType: r.property_type ?? undefined,
    notes: r.access_notes || undefined,
  };
}
