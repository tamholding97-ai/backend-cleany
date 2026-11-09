/**
 * What a notification is about, e.g. "admin_message" (sent from the dashboard), "password_changed".
 * A project adds its own kinds; each belongs to a notification type (KIND_TYPE), which decides whether
 * the member gets it (members switch types on / off in the app).
 */
export type NotificationKind = string;

/** The notification types (notification_types): "account", "announcements", and the project's own */
export type NotificationTypeKey = string;

/** Which type each kind belongs to; kinds not listed are "account" (admin messages: the type chosen when sending) */
export const KIND_TYPE: Record<string, NotificationTypeKey> = {
  admin_message: "announcements",
};
export const typeOfKind = (kind: NotificationKind): NotificationTypeKey => KIND_TYPE[kind] ?? "account";

export interface NotificationTypeRow {
  key: NotificationTypeKey;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  is_active: boolean;
  member_can_turn_off: boolean;
  default_on: boolean;
  sort_order: number;
  updated_at: Date;
  updated_by_name: string | null;
  /** Members who turned it off themselves */
  turned_off: number;
}

/** The text of a notification in both languages, plus data for the app (e.g. which screen to open). */
export interface NotificationContent {
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  data?: Record<string, string>;
}

export interface BroadcastRow {
  id: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  audience: "all" | "member" | "segment";
  audience_segment: string | null;
  audience_member_id: string | null;
  type_key: NotificationTypeKey;
  type_name_en: string;
  type_name_ar: string;
  skipped: number;
  member_name: string | null;
  member_email: string | null;
  recipients: number;
  status: "sending" | "done";
  pushed: number;
  push_failed: number;
  no_device: number;
  sent_by: string | null;
  sent_by_name: string | null;
  created_at: Date;
  finished_at: Date | null;
}

export interface Broadcast {
  id: string;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  audience: {
    type: "all" | "member" | "segment";
    /** The group of members it went to (member-segments) */
    segment: string | null;
    member: { id: string; name: string; email: string } | null;
  };
  /** The type it was sent as (members who switched it off don't get it) */
  type: { key: NotificationTypeKey; name: string };
  recipients: number;
  /** Members in the audience who had this type switched off */
  skipped: number;
  status: "sending" | "done";
  /** Members reached on at least one device / whose devices all failed / inbox only (no device, or push not set up) */
  delivery: { pushed: number; failed: number; noDevice: number };
  sentBy: { id: string; name: string } | null;
  createdAt: string | null;
  finishedAt: string | null;
}

export interface DeliverySummary {
  pushed: number;
  failed: number;
  noDevice: number;
}
