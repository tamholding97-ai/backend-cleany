import { cn } from "@/lib/cn";

// Used for empty and error states: say what happened and what to do next.
export function StateMessage({ icon: Icon, title, description, action, className }) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-14 text-center", className)}>
      {Icon && <Icon className="mb-3 size-6 text-muted" aria-hidden />}
      <p className="font-medium text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
