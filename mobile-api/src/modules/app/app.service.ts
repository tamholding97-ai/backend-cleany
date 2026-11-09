import { withTransaction } from "@/lib/db";
import type { ClientInfo } from "@/lib/client-info";
import type { AuthMember } from "@/modules/auth/auth.types";
import { insertUsageEvent, saveUsageSession } from "./app.repository";
import type { ReportActivityBody, ReportUsageBody } from "./app.validation";
import { Errors } from "@/lib/errors";
import { hitRateLimit } from "@/lib/rate-limit";

/**
 * Time on app. Only the server's clock is used: a session starts (server time) at the first report
 * minus the seconds it reports, and later reports can't claim more time than has really passed
 * since then on the server. The app's own date and time (`startedAt`) are ignored.
 */
export async function reportUsage(member: AuthMember, input: ReportUsageBody, client: ClientInfo) {
  const saved = await withTransaction((tx) =>
    saveUsageSession(tx, {
      memberId: member.id,
      sessionId: input.sessionId,
      durationSeconds: input.durationSeconds,
      deviceId: client.deviceId,
      platform: client.platform,
      appVersion: client.appVersion,
    }),
  );
  return { sessionId: input.sessionId, durationSeconds: saved.durationSeconds, totalSeconds: saved.totalSeconds };
}

/**
 * Records that the member opened a screen, or did something the project tracks (an event), at the
 * server's time. The same one again within 10 seconds isn't counted twice. Returns whether it was recorded.
 */
export async function reportActivity(member: AuthMember, input: ReportActivityBody, client: ClientInfo) {
  if (hitRateLimit(`activity:${member.id}`, 120, 60_000)) throw Errors.tooManyAttempts();
  const recorded = await insertUsageEvent({
    memberId: member.id,
    kind: input.type === "screen" ? "screen" : input.name,
    screen: input.type === "screen" ? input.screen : null,
    targetId: input.type === "event" ? (input.targetId ?? null) : null,
    detail: input.type === "event" ? (input.detail ?? null) : null,
    platform: client.platform,
    appVersion: client.appVersion,
  });
  return { recorded };
}
