import { cn } from "@/lib/cn";
import { initials } from "@/lib/initials";

const VARIANTS = {
  soft: "bg-brand-soft text-brand-strong",
  solid: "bg-brand text-on-brand",
};

export function Avatar({ name, className, variant = "soft" }) {
  return (
    <span
      aria-hidden
      className={cn("grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold", VARIANTS[variant], className)}
    >
      {initials(name)}
    </span>
  );
}
