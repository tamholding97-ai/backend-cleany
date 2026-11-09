"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";

const DELAY_MS = 300;

/**
 * Hover / keyboard-focus tooltip. Spread `triggerProps` on the element and render `bubble` next to
 * it. The bubble is portalled to <body> with fixed positioning, so table scroll areas and panels
 * can't clip it. `content` falsy = no tooltip.
 */
export function useTooltip(content, { wide = false, onlyIfTruncated = false } = {}) {
  const id = useId();
  const [anchor, setAnchor] = useState(null); // DOMRect of the trigger while shown
  const timer = useRef(null);

  useEffect(() => {
    if (!anchor) return;
    const hide = () => setAnchor(null);
    // Positions are fixed to the viewport: hide rather than drift when the page moves
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [anchor]);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!content) return { triggerProps: {}, bubble: null };

  const show = (event) => {
    const el = event.currentTarget;
    // For text cut with "…": no tooltip when it all fits
    if (onlyIfTruncated && el.scrollWidth <= el.clientWidth) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setAnchor(el.getBoundingClientRect()), DELAY_MS);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setAnchor(null);
  };

  const below = anchor && anchor.top < 44; // no room above: show underneath
  const bubble =
    anchor &&
    createPortal(
      <span
        role="tooltip"
        id={id}
        style={{
          position: "fixed",
          left: anchor.left + anchor.width / 2,
          top: below ? anchor.bottom + 6 : anchor.top - 6,
          transform: below ? "translateX(-50%)" : "translate(-50%, -100%)",
        }}
        className={cn(
          "pointer-events-none z-[100] rounded-md bg-ink px-2 py-1 text-xs font-medium leading-snug text-white shadow-lg",
          wide ? "max-w-md whitespace-pre-line text-start" : "max-w-64 text-center",
        )}
      >
        {content}
      </span>,
      document.body,
    );

  return {
    triggerProps: { onMouseEnter: show, onMouseLeave: hide, onFocus: show, onBlur: hide, onMouseDown: hide, "aria-describedby": anchor ? id : undefined },
    bubble,
  };
}

/**
 * Wraps any element (links, tabs, custom controls) with a tooltip. `wide` for long text;
 * `onlyIfTruncated` shows it only when the element's text is cut off (truncate / "…").
 */
export function Tooltip({ content, wide = false, onlyIfTruncated = false, children }) {
  const { triggerProps, bubble } = useTooltip(content, { wide, onlyIfTruncated });
  const child = children;
  // Keep the child's own handlers working
  const merged = Object.fromEntries(
    Object.entries(triggerProps).map(([key, handler]) => [
      key,
      typeof handler === "function"
        ? (event) => {
            child.props[key]?.(event);
            handler(event);
          }
        : handler,
    ]),
  );
  return (
    <>
      <child.type {...child.props} {...merged} />
      {bubble}
    </>
  );
}
