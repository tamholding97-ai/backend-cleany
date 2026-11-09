import { z } from "zod";

// Device id, platform and versions come from the X-* headers (see src/lib/client-info.ts);
// the body carries only what can't be a header.
export const registerDeviceBody = z.object({
  fcmToken: z.string().trim().min(20, "fcmToken is required").max(4096),
});

export type RegisterDeviceBody = z.infer<typeof registerDeviceBody>;
