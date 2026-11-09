import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

export function Spinner({ className, label }) {
  return (
    <span role="status" className={cn("inline-flex items-center gap-2 text-sm text-muted", className)}>
      <Loader2 className="size-4 animate-spin" aria-hidden />
      {label && <span>{label}</span>}
    </span>
  );
}

export function FullScreenSpinner({ label }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-paper">
      <Spinner label={label} />
    </div>
  );
}
