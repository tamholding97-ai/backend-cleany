"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Drag and drop to reorder table rows (the up / down buttons stay for keyboard use). A row is
 * dragged by its grip handle; while dragging, a line shows where it will land.
 * `ids`: the rows in their current order. `onMove(newIds)`: called with the new order.
 */
export function useRowDrag(ids, onMove, { disabled = false } = {}) {
  const [armed, setArmed] = useState(null); // pressed on this row's handle
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null); // { id, after }

  const reset = () => {
    setArmed(null);
    setDragging(null);
    setOver(null);
  };

  const handleProps = (id) => ({
    onPointerDown: () => !disabled && setArmed(id),
    onPointerUp: () => setArmed(null),
  });

  const rowProps = (id) => ({
    draggable: !disabled && armed === id,
    onDragStart: (e) => {
      setDragging(id);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", id);
    },
    onDragOver: (e) => {
      if (!dragging || !ids.includes(id)) return;
      e.preventDefault();
      const box = e.currentTarget.getBoundingClientRect();
      const after = e.clientY > box.top + box.height / 2;
      if (over?.id !== id || over?.after !== after) setOver({ id, after });
    },
    onDrop: (e) => {
      e.preventDefault();
      if (dragging && over && dragging !== over.id) {
        const rest = ids.filter((x) => x !== dragging);
        const at = rest.indexOf(over.id) + (over.after ? 1 : 0);
        const next = [...rest.slice(0, at), dragging, ...rest.slice(at)];
        if (next.join() !== ids.join()) onMove(next);
      }
      reset();
    },
    onDragEnd: reset,
    className: cn(
      dragging === id && "opacity-40",
      over?.id === id && dragging !== id && (over.after ? "shadow-[inset_0_-2px_0_var(--color-brand)]" : "shadow-[inset_0_2px_0_var(--color-brand)]"),
    ),
  });

  return { handleProps, rowProps, isDragging: Boolean(dragging) };
}

/** The grip a row is dragged by. */
export function DragHandle({ label, disabled, ...props }) {
  const t = useTranslations("common");
  return (
    <span
      {...props}
      role="img"
      aria-label={label ?? t("dragToReorder")}
      title={label ?? t("dragToReorder")}
      className={cn(
        "text-muted grid size-7 shrink-0 place-items-center rounded",
        disabled ? "cursor-not-allowed opacity-40" : "hover:bg-ink/5 hover:text-ink cursor-grab active:cursor-grabbing",
      )}
    >
      <GripVertical className="size-4" aria-hidden />
    </span>
  );
}
