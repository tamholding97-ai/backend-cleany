"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useDisableMemberTwoFactor } from "../hooks/use-members";

/**
 * Super admin turns off a member's two-factor authentication, for a member who lost their phone
 * and backup codes (after checking who they are). `member` null = closed.
 */
export function TwoFactorOffDialog({ member, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const mutation = useDisableMemberTwoFactor();
  if (!member) return null;

  const close = () => {
    mutation.reset();
    onClose();
  };
  const confirm = () =>
    mutation.mutate(member.id, {
      onSuccess: () => {
        toast.success(t("members.twoFactor.done", { name: member.name }));
        close();
      },
      onError: (error) => toast.error(errorMessage(error)),
    });

  return (
    <Dialog
      open
      onClose={close}
      title={t("members.twoFactor.title", { name: member.name })}
      description={t("members.twoFactor.body", { name: member.name })}
      closeLabel={t("common.close")}
    >
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={close} disabled={mutation.isPending}>
          {t("common.cancel")}
        </Button>
        <Button variant="danger" onClick={confirm} loading={mutation.isPending}>
          {t("members.twoFactor.submit")}
        </Button>
      </div>
    </Dialog>
  );
}
