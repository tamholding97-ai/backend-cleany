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
  /** What it's about: booking_confirmed, shop_out, support_request, admin_message... (@cleany/rules/notices) */
  kind: string;
  /** The bell's filter: bookings · offers · support · shop */
  group: string;
  title: string;
  body: string;
  /** The ids to open its screen (bookingId, shopOrderId, supportRequestId, updateId, ref) and `screen`, as in the push */
  data: Record<string, unknown>;
  read: boolean;
  createdAt: string | null;
}
