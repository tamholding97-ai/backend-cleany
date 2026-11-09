import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/config/env";

// Where uploaded files are kept. Today: the server's disk (STORAGE_DRIVER=local), in UPLOADS_DIR,
// served publicly at MEDIA_BASE_URL (by nginx in production, by GET /media/... here as well).
// Everything goes through these functions, so cloud storage (S3 / Cloudflare R2) can be added as
// another driver without touching the rest of the code; `attachments.storage` records where each file is.

const KEY = /^[a-z0-9][a-z0-9/_.-]{0,200}$/;

export function uploadsDir() {
  return path.resolve(env().UPLOADS_DIR || path.join(process.cwd(), "..", "uploads"));
}

/** The file's path on disk, or null for a key that isn't one of ours (e.g. "../"). */
function localPath(key: string) {
  if (!KEY.test(key) || key.includes("..")) return null;
  const root = uploadsDir();
  const full = path.resolve(root, key);
  return full.startsWith(root + path.sep) ? full : null;
}

export const storageDriver = () => env().STORAGE_DRIVER;

export async function putObject(key: string, body: Buffer) {
  const full = localPath(key);
  if (!full) throw new Error(`Invalid storage key: ${key}`);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, body);
}

/** The file, or null if it doesn't exist. */
export async function getObject(key: string) {
  const full = localPath(key);
  if (!full) return null;
  try {
    return await readFile(full);
  } catch {
    return null;
  }
}

/** The public address of a stored file. */
export function mediaUrl(key: string) {
  return `${env().MEDIA_BASE_URL.replace(/\/$/, "")}/${key}`;
}
