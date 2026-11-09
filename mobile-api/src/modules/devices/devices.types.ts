export interface DeviceRow {
  id: string;
  member_id: string;
  device_id: string;
  platform: "android" | "ios";
  locale: "en" | "ar" | null;
  app_version: string | null;
  has_fcm_token: boolean;
  last_seen_at: Date;
  created_at: Date;
  inserted?: boolean;
}

/** A member's device as the app sees it. The FCM token itself is never sent back. */
export interface Device {
  id: string;
  deviceId: string;
  platform: "android" | "ios";
  /** The app's language (Accept-Language); push notifications use it */
  locale: "en" | "ar" | null;
  appVersion: string | null;
  /** An FCM token is registered, so push notifications can reach this device */
  pushEnabled: boolean;
  /** The device making this request (same X-Device-Id) */
  current: boolean;
  lastSeenAt: string | null;
  registeredAt: string | null;
}
