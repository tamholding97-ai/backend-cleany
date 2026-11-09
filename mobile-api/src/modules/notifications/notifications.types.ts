export interface NotificationRow {
  id: string;
  kind: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  data: Record<string, string>;
  read_at: Date | null;
  created_at: Date;
}

/** One inbox item, in the request's language (Accept-Language). */
export interface InboxItem {
  id: string;
  /** card_approved | membership_renewed | renewal_reminder | membership_expired | admin_message */
  kind: string;
  title: string;
  body: string;
  /** For the app, e.g. { "screen": "membership" } */
  data: Record<string, string>;
  read: boolean;
  createdAt: string | null;
}
