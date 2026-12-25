import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const alertVariants = cva(
  "relative flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-sm [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-border bg-card text-foreground [&>svg]:text-muted-foreground",
        info: "border-cyan-400/20 bg-cyan-400/[0.06] text-cyan-50 [&>svg]:text-cyan-300",
        warning: "border-amber-400/25 bg-amber-400/[0.07] text-amber-50 [&>svg]:text-amber-300",
        success: "border-emerald-400/25 bg-emerald-400/[0.07] text-emerald-50 [&>svg]:text-emerald-300",
        destructive: "border-red-400/25 bg-red-500/[0.08] text-red-50 [&>svg]:text-red-300",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Alert({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      role="alert"
      data-slot="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn("mb-0.5 text-sm font-semibold tracking-tight", className)}
      {...props}
    />
  );
}

function AlertDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn("text-xs leading-relaxed opacity-80", className)}
      {...props}
    />
  );
}

export { Alert, AlertDescription, AlertTitle };
