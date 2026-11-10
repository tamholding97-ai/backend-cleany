import { createStorage } from "@cleany/server/storage";
import { env } from "@/config/env";

// Where uploaded files are kept (shared with the Companies API: packages/server/src/storage.ts), with this
// API's settings: public pictures in UPLOADS_DIR, served at MEDIA_BASE_URL; companies' private files
// (documents, signatures, transfer slips) in PRIVATE_UPLOADS_DIR, read only through the APIs.
export const { uploadsDir, storageDriver, putObject, getObject, mediaUrl, putPrivate, getPrivate } = createStorage(() => {
  const { STORAGE_DRIVER, UPLOADS_DIR, PRIVATE_UPLOADS_DIR, MEDIA_BASE_URL } = env();
  return { driver: STORAGE_DRIVER, uploadsDir: UPLOADS_DIR, privateDir: PRIVATE_UPLOADS_DIR, mediaBaseUrl: MEDIA_BASE_URL };
});
export { datedKey } from "@cleany/server/storage";
