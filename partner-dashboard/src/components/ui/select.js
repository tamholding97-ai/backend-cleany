"use client";

import {
  Children,
  forwardRef,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { controlClass } from "./control-class";

// A list this long gets a search box (shorter ones are quicker to pick from as they are)
const SEARCH_FROM = 8;

/** The <option>s inside, flattened (arrays and fragments too): { value, label, disabled }. */
function readOptions(children) {
  const out = [];
  const text = (node) =>
    typeof node === "string" || typeof node === "number"
      ? String(node)
      : Array.isArray(node)
        ? node.map(text).join("")
        : isValidElement(node)
          ? text(node.props.children)
          : "";
  const walk = (nodes) =>
    Children.forEach(nodes, (child) => {
      if (!isValidElement(child)) return;
      if (child.type === "option") {
        const label = text(child.props.children).replace(/\s+/g, " ").trim();
        out.push({
          value: String(child.props.value ?? label),
          label,
          disabled: Boolean(child.props.disabled),
        });
      } else walk(child.props.children);
    });
  walk(children);
  return out;
}

/**
 * The dashboard's dropdown: used like a <select> with <option>s (value + onChange, or react-hook-form's
 * register), but it opens a list with a search box once there are 8 or more choices: type to narrow it,
 * arrows to move, Enter to choose, Escape to close. A hidden <select> underneath keeps forms working
 * (its value, name and change events). The list opens over everything (dialogs that scroll too).
 */
export const Select = forwardRef(function Select(
  {
    className,
    children,
    value,
    defaultValue,
    onChange,
    onBlur,
    name,
    id,
    disabled,
    "aria-invalid": invalid,
    "aria-label": ariaLabel,
    "aria-describedby": describedBy,
    ...rest
  },
  ref,
) {
  const t = useTranslations("common");
  const listId = useId();
  const nativeRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const searchRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState(null);
  // Uncontrolled (react-hook-form): the hidden select holds the value; this re-renders after a pick
  const [, setPicked] = useState(0);

  const options = readOptions(children);
  const controlled = value !== undefined;
  const current = controlled
    ? String(value ?? "")
    : (nativeRef.current?.value ?? String(defaultValue ?? options[0]?.value ?? ""));
  const selected = options.find((o) => o.value === current) ?? options[0];
  const searchable = options.length >= SEARCH_FROM;
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  // A form that sets the value in code (react-hook-form reset / setValue) updates the box too
  const setRefs = useCallback(
    (el) => {
      if (el && !el.__watched) {
        const own = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
        Object.defineProperty(el, "value", {
          configurable: true,
          get: () => own.get.call(el),
          set: (v) => {
            own.set.call(el, v);
            queueMicrotask(() => setPicked((n) => n + 1));
          },
        });
        el.__watched = true;
      }
      nativeRef.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    },
    [ref],
  );

  // Where the list goes: under the box, or above it when there's no room below
  const measure = useCallback(() => {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const up = below < 280 && r.top > below;
    setPlace({
      left: r.left,
      width: Math.max(r.width, 208),
      top: up ? undefined : r.bottom + 4,
      bottom: up ? window.innerHeight - r.top + 4 : undefined,
    });
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, measure]);

  // Once mounted, show what the form put in the hidden select
  useEffect(() => setPicked((n) => n + 1), []);

  // A click anywhere else closes it
  useEffect(() => {
    if (!open) return;
    const away = (e) =>
      !buttonRef.current?.contains(e.target) &&
      !listRef.current?.contains(e.target) &&
      setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  // The active row stays in view
  useEffect(() => {
    if (open)
      listRef.current
        ?.querySelector(`[data-index="${active}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const show = () => {
    if (disabled) return;
    setQuery("");
    setActive(Math.max(0, options.indexOf(selected)));
    setOpen(true);
    if (searchable) requestAnimationFrame(() => searchRef.current?.focus());
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };
  const choose = (option) => {
    if (!option || option.disabled) return;
    const el = nativeRef.current;
    if (el && option.value !== current) {
      el.value = option.value;
      onChange?.({
        target: el,
        currentTarget: el,
        type: "change",
        preventDefault() {},
        stopPropagation() {},
      });
      setPicked((n) => n + 1);
    }
    close();
  };
  const move = (step) =>
    setActive((i) => {
      for (let n = i + step; n >= 0 && n < shown.length; n += step)
        if (!shown[n].disabled) return n;
      return i;
    });
  const onKeyDown = (e) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "Escape") {
      // Only the list closes, not a dialog it's in
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(shown[active]);
    } else if (e.key === "Tab") {
      close(false);
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          if (!listRef.current?.contains(e.relatedTarget))
            onBlur?.({ target: nativeRef.current, type: "blur" });
        }}
        className={cn(
          controlClass,
          "flex cursor-pointer items-center gap-2 pe-2 text-start",
          className,
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", !selected?.value && "text-muted")}>
          {selected?.label ?? ""}
        </span>
        <ChevronDown
          className={cn("text-muted size-4 shrink-0 transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {/* For forms: the value, name and change events (react-hook-form registers this one) */}
      <select
        ref={setRefs}
        name={name}
        value={controlled ? current : undefined}
        defaultValue={controlled ? undefined : defaultValue}
        onChange={() => {}}
        onFocus={() => buttonRef.current?.focus()}
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        disabled={disabled}
        {...rest}
      >
        {children}
      </select>
      {open &&
        place &&
        createPortal(
          <div
            ref={listRef}
            className="border-line bg-surface fixed z-[70] flex max-h-80 flex-col overflow-hidden rounded-lg border shadow-[0_16px_40px_-12px_rgb(19_35_43/0.35)]"
            style={{ left: place.left, top: place.top, bottom: place.bottom, width: place.width }}
            onKeyDown={onKeyDown}
          >
            {searchable && (
              <div className="border-line relative border-b p-2">
                <Search
                  className="text-muted pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2"
                  aria-hidden
                />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                  }}
                  placeholder={t("searchList")}
                  aria-label={t("searchList")}
                  aria-controls={listId}
                  className="border-line bg-paper/50 focus:border-brand h-9 w-full rounded-md border ps-8 pe-2 text-sm outline-none"
                />
              </div>
            )}
            <ul id={listId} role="listbox" className="flex-1 overflow-y-auto py-1">
              {shown.length === 0 ? (
                <li className="text-muted px-3 py-2 text-sm">{t("noMatches")}</li>
              ) : (
                shown.map((o, i) => {
                  const isSelected = o.value === selected?.value;
                  return (
                    <li
                      key={`${o.value}-${i}`}
                      data-index={i}
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={o.disabled || undefined}
                      onMouseEnter={() => setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(o)}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 px-3 py-2 text-sm",
                        !o.value && "text-muted",
                        o.disabled && "cursor-default opacity-50",
                        active === i && !o.disabled && "bg-brand-soft/70",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate" title={o.label}>
                        {o.label}
                      </span>
                      {isSelected && <Check className="text-brand size-4 shrink-0" aria-hidden />}
                    </li>
                  );
                })
              )}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
});
