import { cn } from "@/lib/cn";

export function Panel({ className, children, ...props }) {
  return (
    <section className={cn("rounded-[var(--radius-panel)] border border-line bg-surface", className)} {...props}>
      {children}
    </section>
  );
}

export function PanelHeader({ title, description, actions, className }) {
  return (
    <header className={cn("flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4", className)}>
      <div>
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {actions}
    </header>
  );
}
