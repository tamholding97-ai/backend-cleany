import { forwardRef } from "react";
import { cn } from "@/lib/cn";
import { controlClass } from "./control-class";

export { controlClass };

export const Input = forwardRef(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(controlClass, className)} {...props} />;
});

// Dropdowns open a list with a search box (see ./select)
export { Select } from "./select";
