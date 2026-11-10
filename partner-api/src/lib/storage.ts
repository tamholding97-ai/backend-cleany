import { createStorage } from "@cleany/server/storage";
import { env } from "@/config/env";

// Where uploaded files are kept (shared with the Dashboard API: packages/server/src/storage.ts), with this API's
// settings: public pictures in UPLOADS_DIR (served at MEDIA_BASE_URL), private files in PRIVATE_UPLOADS_DIR.
export const { storageDriver, putObject, mediaUrl, putPrivate, getPrivate } = createStorage(() => {
  const { STORAGE_DRIVER, UPLOADS_DIR, PRIVATE_UPLOADS_DIR, MEDIA_BASE_URL } = env();
  return { driver: STORAGE_DRIVER, uploadsDir: UPLOADS_DIR, privateDir: PRIVATE_UPLOADS_DIR, mediaBaseUrl: MEDIA_BASE_URL };
});
export { datedKey } from "@cleany/server/storage";
