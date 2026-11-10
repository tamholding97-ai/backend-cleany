"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "./button";

// The dialogs open now, the last on top: only the top one answers Escape, and the page behind
// scrolls again only when the last one closes (a confirmation can open over a form)
const openDialogs = [];

/** `wide`: true for a wider form, "xl" for a document or a file shown inside */
export function Dialog({ open, onClose, title, description, children, closeLabel = "Close", wide = false }) {
  const titleId = useId();
  const panelRef = useRef(null);
  // Latest onClose without re-running the effect: callers often pass a new function each render,
  // and re-running would move the focus back to the first field on every keystroke
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Once per opening: Escape closes, focus goes to the first field, the page behind stops scrolling
  useEffect(() => {
    if (!open) return;
    openDialogs.push(titleId);
    // An Escape already used inside (e.g. to close a dropdown list) doesn't close the dialog
    const onKey = (e) => e.key === "Escape" && !e.defaultPrevented && openDialogs.at(-1) === titleId && onCloseRef.current?.();
    document.addEventListener("keydown", onKey);
    const previous = document.activeElement;
    panelRef.current?.querySelector("input, select, textarea, button")?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      openDialogs.splice(openDialogs.indexOf(titleId), 1);
      if (openDialogs.length === 0) document.body.style.overflow = "";
      previous?.focus?.();
    };
  }, [open, titleId]);

  if (!open) return null;

  // A dialog taller than the screen scrolls (the whole dialog, so lists opening inside it aren't cut off)
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="fixed inset-0 bg-ink/40" onClick={onClose} aria-hidden />
      <div className="pointer-events-none relative flex min-h-full items-center justify-center p-4">
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className={`pointer-events-auto relative w-full ${wide === "xl" ? "max-w-4xl" : wide ? "max-w-2xl" : "max-w-md"} rounded-[var(--radius-panel)] border border-line bg-surface shadow-[0_24px_60px_-20px_rgb(19_35_43/0.45)]`}
        >
          <div className="flex items-start justify-between gap-4 px-5 pt-5">
            <div>
              <h2 id={titleId} className="text-base font-semibold">
                {title}
              </h2>
              {description && <p className="mt-1 text-sm text-muted">{description}</p>}
            </div>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label={closeLabel} className="-me-2 -mt-1">
              <X className="size-4" />
            </Button>
          </div>
          <div className="px-5 pb-5 pt-4">{children}</div>
        </div>
      </div>
    </div>
  );
}
