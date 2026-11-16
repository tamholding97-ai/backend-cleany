import { APP_NAME, SUPPORT_EMAIL } from "@/config/brand";
import type { Locale } from "@/config/constants";
import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isPushConfigured, sendPush } from "@/lib/fcm";
import { isMailConfigured, sendMail } from "@/lib/mailer";
import { hitRateLimit } from "@/lib/rate-limit";
import { toIso } from "@/utils/validation";
import {
  findEmailTarget,
  findMemberPushDevices,
  findPushRetries,
  findNewPushes,
  findType,
  listTypes,
  memberWants,
  updateType,
  countAudience,
  findBroadcast,
  findDeliveryTargets,
  findMemberForAudience,
  finishBroadcast,
  insertBroadcast,
  insertBroadcastNotifications,
  insertNotification,
  listBroadcasts,
  markDeviceTokenInvalid,
  setEmailResult,
  setPushResult,
  type DeliveryTarget,
} from "./notifications.repository";
import { notificationEmail } from "./notifications.emails";
import { ALWAYS_ON_TYPES, noticeGroup, noticeScreen } from "@cleany/rules/notices";
import { typeOfKind, type Broadcast, type BroadcastRow, type DeliverySummary, type NotificationContent, type NotificationKind, type NotificationTypeRow } from "./notifications.types";
import type { AudienceQuery, ListBroadcastsQuery, SendBroadcastBody, UpdateTypeBody } from "./notifications.validation";

const CONCURRENCY = 10;

async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

/**
 * Pushes the notifications to their members' active devices, each in the device's language, and
 * records the result per notification. Dead tokens switch their device off. Never throws.
 */
export async function deliver(notificationIds: string[]): Promise<DeliverySummary> {
  const summary: DeliverySummary = { pushed: 0, failed: 0, noDevice: 0 };
  if (notificationIds.length === 0) return summary;

  const byNotification = new Map<string, DeliveryTarget[]>();
  const pushOff = new Set<string>();
  for (const target of await findDeliveryTargets(notificationIds)) {
    const list = byNotification.get(target.notification_id) ?? [];
    if (target.fcm_token) list.push(target);
    if (!target.push_on) pushOff.add(target.notification_id);
    byNotification.set(target.notification_id, list);
  }
  const configured = isPushConfigured();

  await inBatches([...byNotification.entries()], CONCURRENCY, async ([id, devices]) => {
    if (pushOff.has(id)) {
      // The member turned push off for this type: it's in the bell only
      summary.noDevice++;
      await setPushResult(id, { status: "off", sent: 0, failed: 0 });
      return;
    }
    if (devices.length === 0) {
      summary.noDevice++;
      await setPushResult(id, { status: "no_device", sent: 0, failed: 0 });
      return;
    }
    if (!configured) {
      // Not a failure: push isn't set up yet, so it's in the inbox only (the row keeps the reason)
      summary.noDevice++;
      await setPushResult(id, { status: "not_configured", sent: 0, failed: 0 });
      return;
    }
    let sent = 0;
    let failed = 0;
    await Promise.all(
      devices.map(async (d) => {
        const ar = d.locale === "ar";
        const result = await sendPush(d.fcm_token!, {
          title: ar ? d.title_ar : d.title_en,
          body: ar ? d.body_ar : d.body_en,
          // The bell's group and the screen to open, as in the App API's GET /notifications
          data: pushData(id, d.kind, d.data),
          badge: d.unread,
        });
        if (result.outcome === "sent") return void sent++;
        failed++;
        if (result.outcome === "invalid_token" && d.device_row_id) await markDeviceTokenInvalid(d.device_row_id);
        else console.warn(`[push] ${id} to device ${d.device_row_id}: ${result.error}`);
      }),
    );
    if (sent > 0) summary.pushed++;
    else summary.failed++;
    await setPushResult(id, { status: sent === 0 ? "failed" : failed > 0 ? "partial" : "sent", sent, failed });
  });
  return summary;
}

const isAlwaysOn = (key: string) => (ALWAYS_ON_TYPES as readonly string[]).includes(key);

/** A push's data (strings only): the notification's own keys, its id, kind, group and the screen it opens */
function pushData(id: string, kind: string, data: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(data ?? {})) if (v !== null && v !== undefined) out[k] = String(v);
  if (out.requestId && !out.supportRequestId) out.supportRequestId = out.requestId;
  return { ...out, notificationId: id, kind, group: noticeGroup(kind), screen: noticeScreen(kind, out) };
}

/** Runs after the request has answered, so admins and approvals aren't slowed down by Firebase. */
function inBackground(label: string, work: () => Promise<unknown>) {
  void work().catch((error) => console.error(`[push] ${label} failed:`, error));
}

/**
 * The email copy of a notification, to the member's email (members who signed up with a phone only
 * have none). Not for deleted / deactivated accounts. The result is kept on the notification. Never throws.
 */
async function emailCopy(id: string, kind: NotificationKind, content: NotificationContent) {
  const target = await findEmailTarget(id, typeOfKind(kind));
  if (!target?.email || target.status !== "active") return setEmailResult(id, "no_email");
  if (!target.email_on) return setEmailResult(id, "off");
  if (!isMailConfigured()) return setEmailResult(id, "not_configured");
  const result = await sendMail(
    notificationEmail({
      to: target.email,
      name: target.name ?? "",
      content,
      supportEmail: target.support_email || SUPPORT_EMAIL,
      canTurnOff: target.can_turn_off,
    }),
  );
  await setEmailResult(id, result.sent ? "sent" : "failed");
}

/**
 * Saves a notification in the member's inbox, then in the background pushes it to their devices and
 * emails a copy. With a dedupe key the same notification is created (pushed, emailed) only once.
 * Nothing is created when its type is switched off (by the super admin, or by the member when they
 * may): that switch covers the email too. `email: false` when that moment already sends its own
 * email (e.g. the welcome email with the temporary password, the renewal reminder emails).
 */
export async function notifyMember(
  memberId: string,
  kind: NotificationKind,
  content: NotificationContent,
  dedupeKey?: string,
  options: { email?: boolean } = {},
) {
  if (!(await memberWants(memberId, typeOfKind(kind)))) return null;
  const id = await insertNotification({ memberId, kind, content, dedupeKey });
  if (id) {
    inBackground(`notification ${id}`, () => deliver([id]));
    if (options.email === false) inBackground(`notification ${id} email`, () => setEmailResult(id, "skipped"));
    else inBackground(`notification ${id} email`, () => emailCopy(id, kind, content));
  }
  return id;
}

// ---------------------------------------------------------------- admin messages (dashboard)

const presentBroadcast = (row: BroadcastRow, locale: Locale): Broadcast => ({
  id: row.id,
  titleEn: row.title_en,
  titleAr: row.title_ar,
  bodyEn: row.body_en,
  bodyAr: row.body_ar,
  audience: {
    type: row.audience,
    member: row.audience_member_id ? { id: row.audience_member_id, name: row.member_name ?? "", email: row.member_email ?? "" } : null,
    segment: row.audience_segment,
  },
  type: { key: row.type_key, name: locale === "ar" ? row.type_name_ar : row.type_name_en },
  recipients: row.recipients,
  skipped: row.skipped,
  status: row.status,
  delivery: { pushed: row.pushed, failed: row.push_failed, noDevice: row.no_device },
  sentBy: row.sent_by ? { id: row.sent_by, name: row.sent_by_name ?? "" } : null,
  createdAt: toIso(row.created_at),
  finishedAt: toIso(row.finished_at),
});

/** The type must be switched on to send a message as it. */
async function checkType(key: string) {
  const type = await findType(key);
  if (!type) throw new AppError("NOTIFICATION_TYPE_NOT_FOUND", "Notification type not found");
  if (key === "account" || isAlwaysOn(key)) throw new AppError("NOTIFICATION_TYPE_NOT_SENDABLE", "Messages can't be sent as this type");
  if (!type.is_active) throw new AppError("NOTIFICATION_TYPE_INACTIVE", "This notification type is switched off. Turn it on first.");
}

async function checkAudience(a: AudienceQuery) {
  await checkType(a.type);
  if (a.audience === "member") {
    const member = await findMemberForAudience(a.memberId!);
    if (!member) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
    if (member.status === "suspended" || member.status === "deactivated" || member.status === "deleted") {
      throw new AppError("MEMBER_CANNOT_RECEIVE", "Suspended and deactivated members don't receive notifications");
    }
  }
}

/** How many members a message would reach (shown before sending). */
export async function audienceSize(a: AudienceQuery) {
  await checkAudience(a);
  const { all, wanting } = await countAudience(a);
  /** recipients: members who'll get it; skipped: in the audience but this type is switched off for them */
  return { recipients: wanting, skipped: all - wanting, pushConfigured: isPushConfigured() };
}

/** An admin sends a message: saved to each member's inbox, then pushed in the background. */
export async function sendBroadcast(input: SendBroadcastBody, sentBy: string, locale: Locale) {
  if (hitRateLimit(`broadcast:${sentBy}`, 20, 60 * 60_000)) {
    throw new AppError("TOO_MANY_ATTEMPTS", "Too many messages sent in the last hour. Please wait.");
  }
  await checkAudience(input);
  const { broadcastId, ids } = await withTransaction(async (tx) => {
    const id = await insertBroadcast(input, sentBy, tx);
    return { broadcastId: id, ids: await insertBroadcastNotifications(id, input, tx) };
  });
  if (ids.length === 0) {
    await finishBroadcast(broadcastId, { pushed: 0, failed: 0, noDevice: 0 });
  } else {
    inBackground(`broadcast ${broadcastId}`, async () => finishBroadcast(broadcastId, await deliver(ids)));
  }
  return presentBroadcast((await findBroadcast(broadcastId))!, locale);
}

/** One message sent from the dashboard. */
export async function getBroadcast(id: string, locale: Locale) {
  const row = /^[0-9a-f-]{36}$/i.test(id) ? await findBroadcast(id) : null;
  if (!row) throw new AppError("NOTIFICATION_NOT_FOUND", "Message not found");
  return presentBroadcast(row, locale);
}

export async function getBroadcasts(query: ListBroadcastsQuery, locale: Locale) {
  const { rows, total } = await listBroadcasts(query.page, query.pageSize);
  return {
    items: rows.map((row) => presentBroadcast(row, locale)),
    total,
    page: query.page,
    pageSize: query.pageSize,
    pushConfigured: isPushConfigured(),
  };
}

// ---------------------------------------------------------------- notification types (super admin)

const presentType = (row: NotificationTypeRow, locale: Locale) => ({
  key: row.key,
  name: locale === "ar" ? row.name_ar : row.name_en,
  nameEn: row.name_en,
  nameAr: row.name_ar,
  description: locale === "ar" ? row.description_ar : row.description_en,
  descriptionEn: row.description_en,
  descriptionAr: row.description_ar,
  /** Sent at all (the super admin's switch) */
  isActive: row.is_active,
  /** Shown as a switch in the app: members may turn it off */
  memberCanTurnOff: row.member_can_turn_off,
  /** On for members who haven't chosen */
  defaultOn: row.default_on,
  /** Members who turned it off themselves */
  turnedOff: row.turned_off,
  /** Cleany's own (bookings, shop orders, support): always sent, can't be switched off */
  alwaysOn: isAlwaysOn(row.key),
  updatedAt: row.updated_at.toISOString(),
  updatedBy: row.updated_by_name,
});

export async function getNotificationTypes(locale: Locale) {
  return { items: (await listTypes()).map((row) => presentType(row, locale)) };
}

export async function editNotificationType(key: string, changes: UpdateTypeBody, userId: string, locale: Locale) {
  if (!(await findType(key))) throw new AppError("NOTIFICATION_TYPE_NOT_FOUND", "Notification type not found");
  if (isAlwaysOn(key) && changes.isActive === false) throw new AppError("NOTIFICATION_TYPE_ALWAYS_ON", "Booking, shop and support notifications are always sent");
  await updateType(key, changes, userId);
  return presentType((await findType(key))!, locale);
}

// ---------------------------------------------------------------- retries and the test push

/** Every minute: the customer notices the other APIs wrote (bookings, the Shop, support) go to the member's phones */
export async function pushNewNotices() {
  if (!isPushConfigured()) return { new: 0, pushed: 0 };
  const ids = await findNewPushes();
  const summary = await deliver(ids);
  return { new: ids.length, pushed: summary.pushed };
}

/** Hourly: pushes that failed or got stuck are tried again (see findPushRetries). */
export async function retryFailedPushes() {
  if (!isPushConfigured()) return { retried: 0, pushed: 0 };
  const ids = await findPushRetries();
  const summary = await deliver(ids);
  return { retried: ids.length, pushed: summary.pushed };
}

/**
 * A test push to one member's phones, straight away and not saved in their inbox: shows per device
 * whether Firebase took it, and its error if not (a wrong key, the app on another Firebase project...).
 */
export async function sendTestPush(memberId: string, sentBy: string) {
  if (hitRateLimit(`test-push:${sentBy}`, 20, 60 * 60_000)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many test notifications. Please wait.");
  const member = await findMemberForAudience(memberId);
  if (!member) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  const configured = isPushConfigured();
  const devices = await findMemberPushDevices(memberId);
  const results = await Promise.all(
    devices.map(async (d) => {
      const ar = d.locale === "ar";
      const result = configured
        ? await sendPush(d.fcm_token, {
            title: ar ? `إشعار تجريبي من ${APP_NAME.ar}` : `${APP_NAME.en} test notification`,
            body: ar ? "الإشعارات تعمل على هذا الجهاز." : "Notifications work on this phone.",
            data: { kind: "test", screen: "notifications" },
          })
        : ({ outcome: "failed", error: "not_configured" } as const);
      if (result.outcome === "invalid_token") await markDeviceTokenInvalid(d.id);
      return {
        deviceId: d.id,
        platform: d.platform,
        osVersion: d.os_version,
        appVersion: d.app_version,
        lastSeenAt: d.last_seen_at.toISOString(),
        /** sent | invalid_token (app uninstalled: the device is switched off) | failed */
        outcome: result.outcome,
        error: result.outcome === "sent" ? null : result.error,
      };
    }),
  );
  return { pushConfigured: configured, devices: results };
}
