import * as React from "react";
import { cn } from "@/lib/utils";

/** macOS WebKit capitalizes and autocorrects by default ("root" → "Root"). */
export const NO_AUTOCORRECT = {
  autoCapitalize: "off",
  autoCorrect: "off",
  spellCheck: false,
} as const;

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type, ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    {...NO_AUTOCORRECT}
    className={cn(
      "flex h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-[13px] shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground disabled:opacity-50 dark:bg-input/30",
      "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 aria-invalid:border-destructive",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    {...NO_AUTOCORRECT}
    className={cn(
      "flex min-h-16 w-full rounded-md border border-input bg-background px-2.5 py-2 text-[13px] shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30",
      className,
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";
