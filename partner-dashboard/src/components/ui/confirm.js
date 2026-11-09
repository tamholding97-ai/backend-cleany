"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "./button";
import { Dialog } from "./dialog";

/**
 * "Are you sure?" before an important change. `const [confirm, confirmDialog] = useConfirm();` then
 * `if (!(await confirm({ title, description, confirmLabel }))) return;` and render `{confirmDialog}`.
 * The promise is true when confirmed, false when cancelled or closed.
 */
export function useConfirm() {
  const t = useTranslations("common");
  const [asked, setAsked] = useState(null);
  const confirm = useCallback((question) => new Promise((resolve) => setAsked({ ...question, resolve })), []);
  const answer = (ok) => {
    asked?.resolve(ok);
    setAsked(null);
  };
  const dialog = asked && (
    <Dialog open onClose={() => answer(false)} title={asked.title} description={asked.description} closeLabel={t("cancel")}>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => answer(false)}>
          {t("cancel")}
        </Button>
        <Button onClick={() => answer(true)}>{asked.confirmLabel ?? t("confirm")}</Button>
      </div>
    </Dialog>
  );
  return [confirm, dialog];
}
