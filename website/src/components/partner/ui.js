import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

// The partner page's form parts, in the website's look (the same tokens as the rest of the site).

export const inputClass =
  "border-line bg-paper text-ink focus:border-brand aria-[invalid=true]:border-danger w-full rounded-[var(--radius-control)] border px-4 py-3 outline-none disabled:opacity-60";

/** A label, the control, an optional hint and the field's error */
export function Field({ label, htmlFor, hint, error, className, children }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-ink text-sm font-semibold">
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-muted text-[13px] leading-5">{hint}</p>}
      {error && (
        <p role="alert" className="text-danger text-[13px] leading-5">
          {error}
        </p>
      )}
    </div>
  );
}

const VARIANTS = {
  primary: "bg-brand hover:bg-brand-strong text-white",
  secondary: "border-line bg-surface text-ink hover:border-brand/50 border",
  ghost: "text-brand hover:bg-brand-soft",
};

export function Button({ variant = "primary", loading = false, disabled, className, children, type = "button", ...props }) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2.5 text-[15px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Spinner({ label }) {
  return (
    <p role="status" className="text-muted flex items-center justify-center gap-2 py-16 text-sm">
      <Loader2 className="text-brand size-5 animate-spin" aria-hidden />
      {label}
    </p>
  );
}

const TONES = {
  info: "bg-brand-soft text-ink",
  success: "bg-success/10 text-ink",
  warning: "bg-gold-soft text-ink border-gold/40 border",
  danger: "bg-danger/10 text-danger",
};

/** A message box (an answer from the API, a confirmation) */
export function Notice({ tone = "info", className, children }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("rounded-[var(--radius-control)] px-4 py-3 text-[14.5px] leading-6", TONES[tone], className)}>
      {children}
    </div>
  );
}

/** A label and its value (dt / dd), the value in its own direction (an English name on an Arabic page) */
export function Fact({ label, children, className }) {
  const empty = children === null || children === undefined || children === "";
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-muted text-[12px] font-semibold tracking-wide uppercase">{label}</dt>
      <dd className="text-ink mt-0.5 text-[15px] break-words">{empty ? <span className="text-muted">—</span> : <bdi>{children}</bdi>}</dd>
    </div>
  );
}
