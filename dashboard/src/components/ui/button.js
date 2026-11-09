"use client";

import { cva } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { useTooltip } from "./tooltip";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-control)] font-medium transition-colors disabled:pointer-events-none disabled:opacity-55",
  {
    variants: {
      variant: {
        primary: "btn-champ text-[#1e1914] font-semibold shadow-[0_6px_18px_-10px_rgb(148_113_62/0.9)]",
        secondary: "border border-line bg-surface text-ink hover:bg-paper",
        ghost: "text-ink hover:bg-ink/5",
        danger: "bg-danger text-white hover:bg-danger/90",
      },
      size: {
        sm: "h-8 px-3 text-sm",
        md: "h-10 px-4 text-sm",
        icon: "size-9",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

/**
 * `tooltip` shows on hover and keyboard focus. Icon-only buttons use their aria-label by default,
 * so every button that has no visible text still explains itself.
 */
export function Button({ className, variant, size, loading = false, disabled, children, type = "button", tooltip, ...props }) {
  const { triggerProps, bubble } = useTooltip(tooltip ?? (size === "icon" ? props["aria-label"] : undefined));
  const handlers = Object.fromEntries(
    Object.entries(triggerProps).map(([key, handler]) => [
      key,
      typeof handler === "function"
        ? (event) => {
            props[key]?.(event);
            handler(event);
          }
        : handler,
    ]),
  );
  return (
    <>
      <button
        type={type}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
        {...handlers}
      >
        {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {children}
      </button>
      {bubble}
    </>
  );
}
