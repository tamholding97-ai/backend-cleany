import { createStorage } from "@cleany/server/storage";
import { env } from "@/config/env";

// Where uploaded files are kept (shared with the other APIs: packages/server/src/storage.ts), with this API's
// settings. Here: private files only (support requests' photos), in PRIVATE_UPLOADS_DIR.
export const { putPrivate, getPrivate } = createStorage(() => {
  const { UPLOADS_DIR, PRIVATE_UPLOADS_DIR, MEDIA_BASE_URL } = env();
  return { driver: "local", uploadsDir: UPLOADS_DIR, privateDir: PRIVATE_UPLOADS_DIR, mediaBaseUrl: MEDIA_BASE_URL };
});
export { datedKey } from "@cleany/server/storage";
