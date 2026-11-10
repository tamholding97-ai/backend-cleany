"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useUploadDocument } from "../hooks/use-company-partner";

export const DOCUMENT_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

/**
 * Adds a document of one kind (the CR certificate, a licence…): choose files, each is sent at once (PDF, JPG,
 * PNG or WebP, 10 MB each). `onUploaded(doc)` gets each saved document.
 */
export function DocumentUpload({ kind, multiple = false, label, variant = "secondary", size = "sm", onUploaded, disabled }) {
  const t = useTranslations("company.documents");
  const errorMessage = useCompanyErrorMessage();
  const upload = useUploadDocument();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);

  const choose = async (files) => {
    const list = [...files];
    if (!list.length) return;
    setBusy(true);
    for (const file of list) {
      if (file.size > MAX_DOCUMENT_BYTES) {
        toast.error(t("tooLarge", { name: file.name }));
        continue;
      }
      try {
        const doc = await upload.mutateAsync({ kind, file });
        onUploaded?.(doc);
        toast.success(t("uploaded", { name: file.name }));
      } catch (err) {
        toast.error(`${file.name}: ${errorMessage(err)}`);
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  };

  return (
    <>
      <input ref={input} type="file" className="sr-only" accept={DOCUMENT_ACCEPT} multiple={multiple} tabIndex={-1} aria-hidden onChange={(e) => choose(e.target.files ?? [])} />
      <Button variant={variant} size={size} loading={busy} disabled={disabled} onClick={() => input.current?.click()}>
        {!busy && <Upload className="size-4" aria-hidden />}
        {label ?? t("add")}
      </Button>
    </>
  );
}
