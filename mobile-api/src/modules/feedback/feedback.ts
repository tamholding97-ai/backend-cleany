import { z } from "zod";
import { queryOne } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { hitRateLimit } from "@/lib/rate-limit";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";

// One-way feedback (Help & Support -> Send feedback in the app): report an issue, suggest an improvement
// or general feedback. No reply and no conversation: the team reads it in the dashboard and marks it
// reviewed. (A problem that needs an answer is a support ticket: /support/tickets.) The platform, app
// version, device and language come from the app's usual headers.

export const TYPES = ["issue", "improvement", "general"] as const;

const body = z.object({
  type: z.enum(TYPES, { errorMap: () => ({ message: "Choose issue, improvement or general" }) }),
  message: z.string().trim().min(10, "Write at least 10 characters").max(1000, "Keep it under 1000 characters"),
});

// POST /api/v1/feedback  (signed in) { type: issue | improvement | general, message (10–1000) } -> 200 { id, received: true }
export const send = route(async ({ req, member, locale, client }) => {
  // Checked first: only feedback that would be saved counts towards the 5 an hour
  const b = await parseBody(req, body);
  if (hitRateLimit(`feedback:${member.id}`, 5, 60 * 60_000)) {
    throw new AppError("TOO_MANY_ATTEMPTS", "You've sent a lot of feedback this hour. Please try again later.");
  }
  const row = await queryOne<{ id: string }>(
    `INSERT INTO app_feedback (member_id, type, message, platform, app_version, device_id, locale, device_model)
     VALUES ($1, $2, $3, $4, $5, $6, $7,
             (SELECT s.device_model FROM member_sign_ins s WHERE s.member_id = $1 AND s.success ORDER BY s.created_at DESC LIMIT 1))
     RETURNING id`,
    [member.id, b.type, b.message, client.platform, client.appVersion, client.deviceId, client.locale ?? locale],
  );
  return ok({ id: row!.id, received: true });
});
