import * as React from "react";
import { cn } from "@/lib/utils";

interface ProgressProps extends React.ComponentProps<"div"> {
  value?: number | null;
  indicatorClassName?: string;
}

function Progress({ className, value, indicatorClassName, ...props }: ProgressProps) {
  const safe = value === null || value === undefined ? null : Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={safe ?? undefined}
      data-slot="progress"
      className={cn("relative h-2 w-full overflow-hidden rounded-full bg-white/8", className)}
      {...props}
    >
      <div
        data-slot="progress-indicator"
        className={cn(
          "h-full rounded-full bg-gradient-to-r from-[#ff8a4c] via-primary to-[#ffb27a] transition-[width] duration-300 ease-out",
          indicatorClassName,
        )}
        style={{ width: safe === null ? "35%" : `${safe}%` }}
      />
    </div>
  );
}

export { Progress };
