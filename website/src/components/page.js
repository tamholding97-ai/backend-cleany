import { cn } from "@/lib/cn";

/** An inner page's top: title and intro. */
export function PageHero({ title, intro }) {
  return (
    <section className="bg-brand-soft/60 border-line border-b">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
        <h1 className="text-ink text-4xl font-extrabold tracking-tight sm:text-5xl">{title}</h1>
        {intro && <p className="text-muted mt-4 max-w-2xl text-lg">{intro}</p>}
      </div>
    </section>
  );
}

export function Section({ children, className }) {
  return <section className={cn("mx-auto max-w-6xl px-4 py-14 sm:px-6", className)}>{children}</section>;
}

/** Plain text with blank lines between paragraphs (texts from messages). */
export function Paragraphs({ text, className }) {
  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {text.split(/\n\s*\n/).map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </div>
  );
}

export const buttonClass = (variant = "primary") =>
  cn(
    "inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 font-bold transition-colors",
    variant === "primary" ? "bg-brand hover:bg-brand-strong text-white" : "border-line bg-surface text-ink hover:border-brand/50 border",
  );
