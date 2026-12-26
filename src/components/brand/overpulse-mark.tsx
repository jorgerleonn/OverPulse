import { cn } from "@/lib/utils";

/**
 * Marca de OverPulse: squircle naranja con trazo de pulso oscuro y nodo cian
 * (mismo dibujo que `public/brand/overpulse-mark.svg` y el favicon).
 * Es vector puro sin hooks: sirve en Server y Client Components.
 */
export function OverPulseMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-flex aspect-square shrink-0 items-center justify-center overflow-hidden rounded-[26%] bg-[linear-gradient(140deg,#ff9d52_0%,#fc5a0a_46%,#d63a00_100%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.32),inset_0_0_0_1px_rgba(255,255,255,0.12),0_10px_24px_-10px_rgba(252,82,0,0.85)]",
        className,
      )}
    >
      <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_18%,rgba(255,224,194,0.55),transparent_58%)]" />
      <svg viewBox="0 0 512 512" className="relative block h-full w-full" aria-hidden="true">
        <path
          d="M88 294H154L191 238L228 334L270 126L312 356L346 244L375 294H398"
          fill="none"
          stroke="#1b0901"
          strokeWidth="46"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="428" cy="294" r="27" fill="#5ce1f0" stroke="#1b0901" strokeWidth="11" />
      </svg>
    </span>
  );
}
