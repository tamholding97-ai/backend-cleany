// The customer's notifications (the app's bell, and the same `data` in the push): the bell's group of each kind (the
// filters: bookings · offers · support · shop), the screen it opens (`data.screen`) and every kind there is, for the
// apps' docs. A kind not listed belongs to bookings (the account's own notices too).

import { RETURN_CUSTOMER_KINDS } from "./returns";

export const NOTICE_GROUPS = ["bookings", "offers", "support", "shop"] as const;
export type NoticeGroup = (typeof NOTICE_GROUPS)[number];

/** The bell's group of a notification kind */
export function noticeGroup(kind: string): NoticeGroup {
  if (kind.startsWith("shop_")) return "shop";
  if (kind.startsWith("support")) return "support";
  if (kind === "admin_message" || kind.startsWith("update_")) return "offers";
  return "bookings";
}

/** SQL for a group's kinds (the column `kind`), the same rule as noticeGroup */
export const NOTICE_GROUP_SQL: Record<NoticeGroup, string> = {
  shop: "kind LIKE 'shop\\_%'",
  support: "kind LIKE 'support%'",
  offers: "(kind = 'admin_message' OR kind LIKE 'update\\_%')",
  bookings: "NOT (kind LIKE 'shop\\_%' OR kind LIKE 'support%' OR kind = 'admin_message' OR kind LIKE 'update\\_%')",
};

/** The screen a notification opens, from its data: a booking, a shop order, a support request, an offer or news item */
export function noticeScreen(kind: string, data: Record<string, unknown>): "booking" | "shop_order" | "support_request" | "update" | "none" {
  if (data.shopOrderId) return "shop_order";
  if (data.supportRequestId || data.requestId) return "support_request";
  if (data.updateId) return "update";
  if (data.bookingId) return "booking";
  return "none";
}

/** The customer's booking notices (customerNotice in ./orders) */
export const BOOKING_NOTICE_KINDS = [
  "booking_received",
  "booking_confirmed",
  "team_assigned",
  "team_on_the_way",
  "visit_started",
  "visit_completed",
  "visit_reminder",
  "visit_scheduled",
  "inspection_done",
  "final_quote",
  "quote_expired",
  "booking_rescheduled",
  "booking_unable",
  "cancel_accepted",
  "cancel_declined",
] as const;

/**
 * The notification type (the app's Notifications settings, notification_types) a kind belongs to. Cleany's own types
 * (bookings, shop, support) and account are always on; an admin message is sent as the type the admin chose
 * (announcements unless another).
 */
export function noticeType(kind: string): string {
  if (kind.startsWith("shop_")) return "shop";
  if (kind.startsWith("support")) return "support";
  if (kind === "admin_message") return "announcements";
  if ((BOOKING_NOTICE_KINDS as readonly string[]).includes(kind)) return "bookings";
  return "account";
}

/** The same rule in SQL, for the notifications row `n` (an admin message: its broadcast's type) */
export const NOTICE_TYPE_SQL = (n: string) =>
  `COALESCE((SELECT b.type_key FROM notification_broadcasts b WHERE b.id = ${n}.broadcast_id),
     CASE WHEN ${n}.kind LIKE 'shop\\_%' THEN 'shop' WHEN ${n}.kind LIKE 'support%' THEN 'support' WHEN ${n}.kind = 'admin_message' THEN 'announcements'
          WHEN ${n}.kind IN (${BOOKING_NOTICE_KINDS.map((k) => `'${k}'`).join(", ")}) THEN 'bookings' ELSE 'account' END)`;

/** Cleany's own types: always on and sent by Cleany only (an admin can't switch them off or send a message as them) */
export const ALWAYS_ON_TYPES = ["bookings", "shop", "support"] as const;

/** The types also sent by email (a copy of the notice); the others are in the bell and pushed only */
export const EMAILED_TYPES = ["account", "shop", "support"] as const;

/** Every customer notification kind, by group, with the `data` keys it carries (the apps' docs) */
export const CUSTOMER_NOTICE_KINDS: Record<NoticeGroup, Array<{ kind: string; data: string[] }>> = {
  bookings: BOOKING_NOTICE_KINDS.map((kind) => ({ kind, data: ["bookingId", "ref"] })),
  offers: [{ kind: "admin_message", data: ["updateId (when it's about an offer or news item)"] }],
  support: [{ kind: "support_request", data: ["supportRequestId", "ref"] }],
  shop: [
    ...["shop_placed", "shop_accepted", "shop_packed", "shop_out", "shop_delivered", "shop_cancelled", "shop_moved", "shop_failed", "shop_late"].map((kind) => ({ kind, data: ["shopOrderId", "ref"] })),
    // Mart delivery 7: a return's steps (`ref`: the return's RT-…, `order`: its order's CS-…)
    ...RETURN_CUSTOMER_KINDS.map((kind) => ({ kind, data: ["shopReturnId", "shopOrderId", "ref", "order"] })),
  ],
};
