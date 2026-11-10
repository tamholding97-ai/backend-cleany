"use client";

import { useState } from "react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { Check, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { partnersService } from "@/services/partners.service";
import { useConfirmTransfer, useRejectTransfer } from "../hooks/use-partners";
import { FilePreviewDialog, pickName, TRANSFER_TONE } from "../partners-ui";

/**
 * Bank transfers companies sent to add funds: who, how much, the bank's reference and the slip, and Confirm (the
 * money reached Cleany's account) or Reject (with the reason the company reads). `showCompany`: on Wallets.
 */
export function TransfersTable({ transfers, showCompany = true }) {
  const t = useTranslations("partners.transfers");
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canDecide = can("wallets.manage");
  const confirmTransfer = useConfirmTransfer();
  const [confirm, confirmDialog] = useConfirm();
  const [slip, setSlip] = useState(null);
  const [rejecting, setRejecting] = useState(null);

  const onConfirm = async (x) => {
    const company = pickName(locale, x.company.nameEn, x.company.nameAr);
    if (!(await confirm({ title: t("confirmTitle", { amount: formatMoney(x.amount, locale) }), description: t("confirmText", { company, ref: x.reference || x.ref }), confirmLabel: t("confirm") }))) return;
    // (the last one confirmed, this table may give way to "nothing to check": wait for the answer here)
    try {
      await confirmTransfer.mutateAsync(x.id);
      toast.success(t("confirmed"));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <>
      <Table>
        <thead>
          <tr>
            <Th>{t("transfer")}</Th>
            {showCompany && <Th>{t("company")}</Th>}
            <Th className="text-end">{t("amount")}</Th>
            <Th className="max-md:hidden">{t("reference")}</Th>
            <Th>{t("status")}</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {transfers.map((x) => (
            <tr key={x.id} className="align-top">
              <Td className="whitespace-nowrap">
                <span className="text-ink block font-medium">
                  <bdi>{x.ref}</bdi>
                </span>
                <span className="text-muted block text-[12.5px]">{format.relativeTime(new Date(x.createdAt), now)}</span>
                {x.sentBy && <span className="text-muted block text-[12.5px]">{x.sentBy}</span>}
              </Td>
              {showCompany && (
                <Td>
                  <Link href={`/companies/${x.company.id}`} className="text-ink hover:text-brand font-medium hover:underline">
                    {pickName(locale, x.company.nameEn, x.company.nameAr)}
                  </Link>
                  <span className="text-muted block text-[12.5px]">
                    <bdi>{x.company.ref}</bdi>
                  </span>
                </Td>
              )}
              <Td className="text-end font-semibold whitespace-nowrap tabular-nums">{formatMoney(x.amount, locale)}</Td>
              <Td className="max-md:hidden">
                <span className="text-ink block" dir="ltr">
                  {x.reference || "—"}
                </span>
                {x.note && (
                  <span className="text-muted block max-w-56 truncate text-[12.5px]" title={x.note} dir="auto">
                    {x.note}
                  </span>
                )}
                {x.slip && (
                  <button type="button" onClick={() => setSlip(x.slip)} className="text-brand mt-0.5 inline-flex items-center gap-1 text-[12.5px] font-medium hover:underline">
                    <Paperclip className="size-3.5" aria-hidden />
                    {t("slip")}
                  </button>
                )}
              </Td>
              <Td>
                <Badge tone={TRANSFER_TONE[x.status]} dot>
                  {t(`statuses.${x.status}`)}
                </Badge>
                {x.decidedAt && (
                  <span className="text-muted mt-1 block text-[12px]">
                    {[x.decidedBy, format.dateTime(new Date(x.decidedAt), { dateStyle: "medium" })].filter(Boolean).join(" · ")}
                  </span>
                )}
                {x.reason && (
                  <span className="text-danger mt-0.5 block max-w-64 text-[12.5px]" dir="auto">
                    {x.reason}
                  </span>
                )}
              </Td>
              <Td className="text-end whitespace-nowrap">
                {x.slip && (
                  <Button variant="ghost" size="sm" className="md:hidden" onClick={() => setSlip(x.slip)} aria-label={t("slip")}>
                    <Paperclip className="size-4" aria-hidden />
                  </Button>
                )}
                {canDecide && x.status === "pending" && (
                  <span className="inline-flex gap-1.5">
                    <Button size="sm" onClick={() => onConfirm(x)} disabled={confirmTransfer.isPending}>
                      <Check className="size-4" aria-hidden />
                      {t("confirm")}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setRejecting(x)}>
                      <X className="size-4" aria-hidden />
                      {t("reject")}
                    </Button>
                  </span>
                )}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {confirmDialog}
      {slip && <FilePreviewDialog file={{ ...slip, kindLabel: t("slip") }} load={partnersService.file} onClose={() => setSlip(null)} />}
      {rejecting && <RejectDialog transfer={rejecting} onClose={() => setRejecting(null)} />}
    </>
  );
}

function RejectDialog({ transfer, onClose }) {
  const t = useTranslations("partners.transfers");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const reject = useRejectTransfer();
  const [reason, setReason] = useState("");
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (!reason.trim()) return setError(t("reasonRequired"));
    try {
      await reject.mutateAsync({ id: transfer.id, reason: reason.trim() });
    } catch (err) {
      return setError(errorMessage(err));
    }
    toast.success(t("rejected"));
    onClose();
  };
  return (
    <Dialog open onClose={onClose} title={t("rejectTitle", { amount: formatMoney(transfer.amount, locale) })} description={t("rejectText", { company: pickName(locale, transfer.company.nameEn, transfer.company.nameAr) })} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("reason")} htmlFor="tr-reason" hint={t("reasonHint")} error={error}>
          <textarea id="tr-reason" rows={3} maxLength={500} className={cn(controlClass, "h-auto min-h-20 py-2 leading-relaxed")} value={reason} onChange={(e) => setReason(e.target.value)} dir="auto" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" variant="danger" loading={reject.isPending}>
            {t("reject")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
