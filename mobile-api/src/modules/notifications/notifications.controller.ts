import { z } from "zod";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { getNotificationSettings, setNotificationSetting } from "./notification-settings";
import { getInbox, readAll, readNotification } from "./notifications.service";
import { listInboxQuery } from "./notifications.validation";

// GET /api/v1/notifications?group&page&pageSize&unreadOnly  (signed in) - newest first, with unreadCount and unreadByGroup
export const list = route(async ({ req, member, locale }) => ok(await getInbox(member.id, parseQuery(req, listInboxQuery), locale)), {
  empty: { items: [], total: 0, unreadCount: 0, unreadByGroup: { bookings: 0, offers: 0, support: 0, shop: 0 }, page: 1, pageSize: 20, pages: 1 },
});

// POST /api/v1/notifications/:id/read  (signed in)
export const read = route<{ id: string }>(async ({ params, member, locale }) => ok(await readNotification(member.id, params.id, locale)));

// POST /api/v1/notifications/read-all  (signed in)
export const readAllRoute = route(async ({ member }) => ok(await readAll(member.id)));

// GET /api/v1/notifications/settings  (signed in) -> { items: [{ key, group, icon, title, description, enabled, locked, channels }], channels }
// The app's Notifications settings: the types the super admin has on, the always-on ones `locked`.
export const settings = route(async ({ member, locale }) => ok(await getNotificationSettings(member.id, locale)), { empty: { items: [], channels: ["push", "email"] } });

const settingBody = z
  .object({
    key: z.string().trim().min(1).max(40),
    enabled: z.boolean().optional(),
    channels: z.object({ push: z.boolean().optional(), email: z.boolean().optional() }).optional(),
  })
  .refine((b) => b.enabled !== undefined || b.channels?.push !== undefined || b.channels?.email !== undefined, "Send enabled or channels");

// PATCH /api/v1/notifications/settings  (signed in)  { key, enabled?, channels?: { push?, email? } } -> the whole list
export const updateSetting = route(async ({ req, member, locale }) => ok(await setNotificationSetting(member.id, await parseBody(req, settingBody), locale)));
