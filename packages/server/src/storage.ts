import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Where uploaded files are kept, for the APIs that save or read them (the Dashboard API and the Companies API).
// Today: the server's disk (STORAGE_DRIVER=local).
//  - Public files (pictures: categories, services, companies' logos and covers) in UPLOADS_DIR, served at
//    MEDIA_BASE_URL (by nginx in production, by the Dashboard API's GET /media/... as well).
//  - Private files (companies' documents, signatures, transfer slips) in PRIVATE_UPLOADS_DIR, which nothing
//    serves: they are read only through the APIs, by the company they belong to and Cleany's team.
// Everything goes through these functions, so cloud storage (S3 / Cloudflare R2) can be added as another driver
// without touching the rest of the code; `attachments.storage` records where each file is.

const KEY = /^[a-z0-9][a-z0-9/_.-]{0,200}$/;

export interface StorageSettings {
  driver: "local";
  /** Public files; empty = uploads/ at the repo root */
  uploadsDir?: string;
  /** Private files; empty = uploads-private/ at the repo root */
  privateDir?: string;
  mediaBaseUrl: string;
}

export function createStorage(settings: () => StorageSettings) {
  // The APIs run from their own folder (dashboard-api/, partner-api/): the repo root is one up
  const root = (dir: string | undefined, fallback: string) => path.resolve(dir || path.join(process.cwd(), "..", fallback));
  const uploadsDir = () => root(settings().uploadsDir, "uploads");
  const privateDir = () => root(settings().privateDir, "uploads-private");

  /** The file's path on disk, or null for a key that isn't one of ours (e.g. "../") */
  const localPath = (base: string, key: string) => {
    if (!KEY.test(key) || key.includes("..")) return null;
    const full = path.resolve(base, key);
    return full.startsWith(base + path.sep) ? full : null;
  };

  async function put(base: string, key: string, body: Buffer) {
    const full = localPath(base, key);
    if (!full) throw new Error(`Invalid storage key: ${key}`);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
  }

  async function get(base: string, key: string) {
    const full = localPath(base, key);
    if (!full) return null;
    try {
      return await readFile(full);
    } catch {
      return null;
    }
  }

  return {
    uploadsDir,
    storageDriver: () => settings().driver,
    putObject: (key: string, body: Buffer) => put(uploadsDir(), key, body),
    /** The file, or null if it doesn't exist */
    getObject: (key: string) => get(uploadsDir(), key),
    /** The public address of a stored file */
    mediaUrl: (key: string) => `${settings().mediaBaseUrl.replace(/\/$/, "")}/${key}`,
    putPrivate: (key: string, body: Buffer) => put(privateDir(), key, body),
    getPrivate: (key: string) => get(privateDir(), key),
  };
}

/** A new key for a file: <folder>/<yyyy>/<mm>/<id> (the caller adds the ending) */
export function datedKey(folder: string, id: string, now = new Date()) {
  return `${folder}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}`;
}
