import { cn } from "@/lib/cn";

/** `dense`: tighter cell padding for wide tables (the first column keeps its inset). */
export function Table({ className, dense = false, children }) {
  return (
    // relative: hidden labels (sr-only) and other positioned bits stay inside the scroll, not past the page edge
    <div className="relative overflow-x-auto">
      <table
        className={cn(
          "w-full border-collapse text-sm",
          dense && "[&_td]:px-3 [&_th]:px-3 [&_td:first-child]:ps-5 [&_th:first-child]:ps-5",
          className,
        )}
      >
        {children}
      </table>
    </div>
  );
}

export function Th({ className, children, ...props }) {
  return (
    <th
      scope="col"
      className={cn("whitespace-nowrap border-b border-line bg-paper/60 px-5 py-2.5 text-start text-[13px] font-medium text-muted", className)}
      {...props}
    >
      {children}
    </th>
  );
}

export function Td({ className, children, ...props }) {
  return (
    <td className={cn("border-b border-line px-5 py-3 align-middle", className)} {...props}>
      {children}
    </td>
  );
}
