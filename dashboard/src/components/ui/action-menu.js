"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * A row's actions: an icon button that opens a small menu with a title and the actions, each with its icon
 * (`danger` ones in red). The menu is placed on the page next to the button (above it near the bottom of the
 * screen), so a table's scrolling never cuts it; it closes on a choice, a click outside, Escape or scrolling.
 *   items: [{ key, label, icon, onClick, danger?, disabled? }]
 */
export function ActionMenu({ items, title, label, className }) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState(null);
  const button = useRef(null);
  const menu = useRef(null);

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const b = button.current.getBoundingClientRect();
    const height = menu.current?.offsetHeight ?? 260;
    const width = 240;
    const rtl = document.documentElement.dir === "rtl";
    const below = b.bottom + 6 + height <= window.innerHeight - 8;
    setPlace({
      top: below ? b.bottom + 6 : Math.max(8, b.top - 6 - height),
      left: Math.min(Math.max(8, rtl ? b.left : b.right - width), window.innerWidth - width - 8),
      width,
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e) => e.key === "Escape" && (setOpen(false), button.current?.focus());
    const onDown = (e) => !menu.current?.contains(e.target) && !button.current?.contains(e.target) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    // The first action takes the focus
    menu.current?.querySelector("[role=menuitem]:not([disabled])")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className={cn("text-ink/70 hover:bg-ink/5 hover:text-ink inline-grid size-9 place-items-center rounded-lg transition-colors", open && "bg-ink/5 text-ink", className)}
      >
        <SlidersHorizontal className="size-[18px]" aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            aria-label={title}
            onClick={(e) => e.stopPropagation()}
            style={place ? { top: place.top, left: place.left, width: place.width } : { visibility: "hidden", top: 0, left: 0 }}
            className="border-line bg-surface fixed z-50 rounded-2xl border p-2 shadow-[0_18px_44px_-18px_rgb(19_35_43/0.45)]"
          >
            {title && (
              <p className="text-ink border-line mx-2 mb-1 border-b border-dashed px-1 pt-1.5 pb-2.5 text-[15px] font-semibold">{title}</p>
            )}
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-[14px] outline-none disabled:opacity-50",
                    item.danger ? "text-danger hover:bg-danger-soft focus-visible:bg-danger-soft" : "text-ink hover:bg-paper focus-visible:bg-paper",
                  )}
                >
                  {Icon && <Icon className="size-[18px] shrink-0" aria-hidden />}
                  {item.label}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
