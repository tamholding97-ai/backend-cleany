import { z } from "zod";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { getNotificationSettings, setNotificationSetting } from "./notification-settings";
import { getInbox, readAll, readNotification } from "./notifications.service";
import { listInboxQuery } from "./notifications.validation";

// GET /api/v1/notifications?page&pageSize&unreadOnly  (signed in) - newest first, with unreadCount
export const list = route(async ({ req, member, locale }) => ok(await getInbox(member.id, parseQuery(req, listInboxQuery), locale)), {
  empty: { items: [], total: 0, unreadCount: 0, page: 1, pageSize: 20 },
});

// POST /api/v1/notifications/:id/read  (signed in)
export const read = route<{ id: string }>(async ({ params, member, locale }) => ok(await readNotification(member.id, params.id, locale)));

// POST /api/v1/notifications/read-all  (signed in)
export const readAllRoute = route(async ({ member }) => ok(await readAll(member.id)));

// GET /api/v1/notifications/settings  (signed in) -> { items: [{ key, title, description, enabled }] }
// The switches of the app's Notifications settings (the types the super admin has on).
export const settings = route(async ({ member, locale }) => ok(await getNotificationSettings(member.id, locale)), { empty: { items: [] } });

const settingBody = z.object({ key: z.string().trim().min(1).max(40), enabled: z.boolean() });

// PATCH /api/v1/notifications/settings  (signed in)  { key, enabled } -> the whole list
export const updateSetting = route(async ({ req, member, locale }) => {
  const { key, enabled } = await parseBody(req, settingBody);
  return ok(await setNotificationSetting(member.id, key, enabled, locale));
});
