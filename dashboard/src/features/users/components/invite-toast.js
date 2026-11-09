import { toast } from "sonner";

/**
 * After inviting / re-inviting an admin: did the email with the "set your password" link go out?
 * `t` is the root translator; `user` carries inviteDelivery { sent, error } from the API.
 */
export function inviteToast(t, user) {
  const delivery = user.inviteDelivery;
  if (!delivery || delivery.sent) {
    toast.success(t("users.invite.sent", { email: user.email }));
    return;
  }
  toast.warning(t(delivery.error === "not_configured" ? "users.invite.notConfigured" : "users.invite.failed", { email: user.email }), {
    duration: 10_000,
  });
}
