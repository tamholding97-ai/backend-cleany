import { noticeGroup, noticeScreen } from "@cleany/rules/notices";
import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { toIso } from "@/utils/validation";
import { listInbox, markAllRead, markRead } from "./notifications.repository";
import type { InboxItem, NotificationRow } from "./notifications.types";
import type { ListInboxQuery } from "./notifications.validation";

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** The item as the app shows it: its group (the bell's filter) and, in `data`, the screen it opens (as in the push) */
const present = (row: NotificationRow, locale: Locale): InboxItem => {
  const data = { ...(row.data ?? {}) } as Record<string, unknown>;
  // Older support notices called the request `requestId`
  if (data.requestId && !data.supportRequestId) data.supportRequestId = data.requestId;
  return {
    id: row.id,
    kind: row.kind,
    group: noticeGroup(row.kind),
    title: locale === "ar" ? row.title_ar : row.title_en,
    body: locale === "ar" ? row.body_ar : row.body_en,
    data: { ...data, screen: noticeScreen(row.kind, data) },
    read: row.read_at !== null,
    createdAt: toIso(row.created_at),
  };
};

export async function getInbox(memberId: string, query: ListInboxQuery, locale: Locale) {
  const { rows, total, unread, unreadByGroup } = await listInbox(memberId, query.page, query.pageSize, query.unreadOnly, query.group);
  return {
    items: rows.map((row) => present(row, locale)),
    total,
    unreadCount: unread,
    unreadByGroup,
    page: query.page,
    pageSize: query.pageSize,
    pages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function readNotification(memberId: string, id: string, locale: Locale) {
  const row = isUuid(id) ? await markRead(memberId, id) : null;
  if (!row) throw new AppError("NOTIFICATION_NOT_FOUND", "Notification not found");
  return present(row, locale);
}

export async function readAll(memberId: string) {
  return { markedRead: await markAllRead(memberId) };
}
