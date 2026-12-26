"use client";

import * as React from "react";
import type { ChartGuide } from "@/lib/chart-guides";
import { cn } from "@/lib/utils";

/**
 * Botón «?» que explica una gráfica en tres puntos cortos (Qué mide · Cómo
 * leerla · Por qué importa). Se abre al pasar el ratón o enfocar y se fija con
 * clic; Escape o clic fuera lo cierran.
 */
export function ChartInfo({
  guide,
  className,
}: {
  guide: ChartGuide;
  className?: string;
}) {
  const [pinned, setPinned] = React.useState(false);
  const [hovered, setHovered] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const panelId = React.useId();
  const open = pinned || hovered || focused;

  React.useEffect(() => {
    if (!pinned) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setPinned(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPinned(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [pinned]);

  return (
    <div
      ref={rootRef}
      className={cn("relative inline-flex shrink-0", className)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        aria-label="Cómo leer esta gráfica"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setPinned((value) => !value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className={cn(
          "inline-flex size-5 items-center justify-center rounded-full border text-[10px] font-semibold leading-none transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          open
            ? "border-primary/50 bg-primary/10 text-primary"
            : "border-border bg-background text-muted-foreground hover:border-border-strong hover:text-foreground",
        )}
      >
        ?
      </button>

      {open && (
        <div
          id={panelId}
          role="tooltip"
          className="absolute top-full right-0 z-50 mt-2 w-[min(19rem,calc(100vw-2rem))] rounded-xl border border-border bg-popover p-3.5 text-left text-popover-foreground shadow-[var(--shadow-popover)]"
        >
          <dl className="space-y-2.5">
            <div>
              <dt className="text-[9.5px] font-semibold tracking-[0.14em] text-faint uppercase">
                Qué mide
              </dt>
              <dd className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                {guide.what}
              </dd>
            </div>
            <div>
              <dt className="text-[9.5px] font-semibold tracking-[0.14em] text-faint uppercase">
                Cómo leerla
              </dt>
              <dd className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                {guide.how}
              </dd>
            </div>
            <div>
              <dt className="text-[9.5px] font-semibold tracking-[0.14em] text-faint uppercase">
                Por qué importa
              </dt>
              <dd className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                {guide.why}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}
