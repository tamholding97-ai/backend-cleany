import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { toIso } from "@/utils/validation";
import { listInbox, markAllRead, markRead } from "./notifications.repository";
import type { InboxItem, NotificationRow } from "./notifications.types";
import type { ListInboxQuery } from "./notifications.validation";

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

const present = (row: NotificationRow, locale: Locale): InboxItem => ({
  id: row.id,
  kind: row.kind,
  title: locale === "ar" ? row.title_ar : row.title_en,
  body: locale === "ar" ? row.body_ar : row.body_en,
  data: row.data ?? {},
  read: row.read_at !== null,
  createdAt: toIso(row.created_at),
});

export async function getInbox(memberId: string, query: ListInboxQuery, locale: Locale) {
  const { rows, total, unread } = await listInbox(memberId, query.page, query.pageSize, query.unreadOnly, query.group);
  return { items: rows.map((row) => present(row, locale)), total, unreadCount: unread, page: query.page, pageSize: query.pageSize };
}

export async function readNotification(memberId: string, id: string, locale: Locale) {
  const row = isUuid(id) ? await markRead(memberId, id) : null;
  if (!row) throw new AppError("NOTIFICATION_NOT_FOUND", "Notification not found");
  return present(row, locale);
}

export async function readAll(memberId: string) {
  return { markedRead: await markAllRead(memberId) };
}
