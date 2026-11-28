#!/usr/bin/env node
// Makes the starting photos of the service families and of the services that have a fitting picture in the app
// prototype (prototype/app/index.html, the same pictures as make-category-photos.mjs), sized like an upload (WebP,
// 400 / 900 / 1600 px wide, never larger than the picture), into database/seed-media/catalogue/seed/, and writes
// database/seeds/010_service_photos.sql, which registers each one as the family's or service's photo when it has none.
// The other services have no picture here: the app shows their category's photo or none (28 November 2026, C37 / C108).
//
//   node database/scripts/make-service-photos.mjs      (needs sharp: run npm install first)
//
// The files are committed; db:seed copies them into the uploads folder. Each owner has its own files, so removing
// or replacing one photo in the dashboard never touches another's.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const sharp = require("sharp");
const databaseDir = dirname(dirname(fileURLToPath(import.meta.url)));
const bundle = readFileSync(join(databaseDir, "../prototype/app/index.html"), "utf8");
const outDir = join(databaseDir, "seed-media/catalogue/seed");
mkdirSync(outDir, { recursive: true });

// owner type -> key -> prototype picture
const PHOTOS = {
  service_family: {
    cleaning: "svc-regular", maintenance: "mt-ac", repair: "mt-carpentry", facility: "co-cleany", other: "mt-pool",
  },
  service_type: {
    res_regular: "svc-regular", res_move: "svc-move", res_postfinish: "svc-postfinish",
    deep_home: "svc-deep", deep_upholstery: "home-sofa", off_regular: "svc-office", off_deep: "svc-office",
    ac_service: "mt-ac", ac_repair: "mt-ac", ac_gas: "mt-ac", ac_install: "mt-ac", ac_duct: "mt-ac",
    el_power: "mt-electrical", el_lights: "mt-electrical", el_sockets: "mt-electrical", el_wiring: "mt-electrical",
    pl_leak: "mt-plumbing", pl_block: "mt-plumbing", pl_heater: "mt-plumbing", pl_fixtures: "mt-plumbing", pl_pump: "mt-plumbing",
    gr_carpentry: "mt-carpentry", gr_painting: "mt-painting", gr_aluminium: "mt-aluminium", gr_floors: "mt-parquet",
    gr_ceilings: "mt-ceiling", fm_pools: "mt-pool",
  },
};
const TABLE = { service_family: "service_families", service_type: "service_types" };
const PREFIX = { service_family: "family", service_type: "service" };
const WIDTHS = { small: 400, medium: 900, large: 1600 };

// The bundle keeps its pictures as data URIs in variables, and a map "img/<name>.webp" -> variable
const end = bundle.indexOf('"img/svc-regular.webp":');
const block = bundle.slice(bundle.lastIndexOf("<script>", end), end + 60);
const vars = Object.fromEntries([...block.matchAll(/\b(a\d+)\s*=\s*"data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)"/g)].map((m) => [m[1], m[2]]));
const names = Object.fromEntries([...block.matchAll(/"img\/([\w.-]+)\.webp":(a\d+)/g)].map((m) => [m[1], m[2]]));

const rows = { service_family: [], service_type: [] };
for (const [ownerType, map] of Object.entries(PHOTOS)) {
  for (const [ownerKey, picture] of Object.entries(map)) {
    const data = vars[names[picture]];
    if (!data) throw new Error(`No picture ${picture} in the prototype`);
    const input = Buffer.from(data, "base64");
    const meta = await sharp(input).metadata();
    const base = `catalogue/seed/${PREFIX[ownerType]}-${ownerKey}`;
    const variants = {};
    for (const [name, width] of Object.entries(WIDTHS)) {
      const key = `${base}-${name}.webp`;
      const { data: body, info } = await sharp(input).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: name === "small" ? 75 : 80 }).toBuffer({ resolveWithObject: true });
      writeFileSync(join(databaseDir, "seed-media", key), body);
      variants[name] = { key, width: info.width, height: info.height };
    }
    const size = readFileSync(join(databaseDir, "seed-media", variants.large.key)).length;
    rows[ownerType].push({ ownerKey, picture, width: meta.width, height: meta.height, size, base, variants });
  }
}

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const insert = (ownerType) => [
  "INSERT INTO attachments (owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants)",
  `SELECT '${ownerType}', o.id, 'photo', v.original_name, 'image/webp', v.size_bytes, v.width, v.height, 'local', v.storage_key, v.variants::jsonb`,
  "FROM (VALUES",
  rows[ownerType]
    .map((r) => `  (${[q(r.ownerKey), q(`${r.picture}.webp`), r.size, r.width, r.height, q(r.base), q(JSON.stringify(r.variants))].join(", ")})`)
    .join(",\n"),
  ") AS v (owner_key, original_name, size_bytes, width, height, storage_key, variants)",
  `JOIN ${TABLE[ownerType]} o ON o.key = v.owner_key`,
  `WHERE NOT EXISTS (SELECT 1 FROM attachments a WHERE a.owner_type = '${ownerType}' AND a.owner_id = o.id AND a.purpose = 'photo' AND a.status = 'active');`,
].join("\n");

const sql = [
  "-- Generated by database/scripts/make-service-photos.mjs: the service families' and some services' starting photos,",
  "-- from the app prototype's pictures (the files are in database/seed-media; db:seed copies them into the uploads",
  "-- folder). Only where there's no photo yet, so photos set in the dashboard are kept.",
  "",
  "-- The service families (C108)",
  insert("service_family"),
  "",
  "-- The services with a fitting picture (C37); the others get theirs in the dashboard",
  insert("service_type"),
  "",
].join("\n");
writeFileSync(join(databaseDir, "seeds/010_service_photos.sql"), sql);
console.log(`Wrote ${rows.service_family.length} family and ${rows.service_type.length} service photos and seeds/010_service_photos.sql`);
